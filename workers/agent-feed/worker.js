const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, X-Doma-Verified-Secret",
  "X-Content-Type-Options": "nosniff"
};

const DEFAULT_DAYS = 30;
const MAX_DAYS = 90;

// D3 Reporting API — aggregated verified statistics from the official D3 API.
// Base URL and key come from Worker env; never hardcode the key. The agent-feed
// Worker calls the D3 Reporting API (api.d3.com/v1) using D3_REPORTING_API_KEY.
// We use the /usage endpoint (aggregated totals, no pagination) instead of
// paginating /requests — /requests is limited to 100/page with a 24h cursor and
// is the source of 30-day HTTP 502 instability. /usage returns the dashboard
// Overview figures in a single call per window.
const D3_API_BASE = "https://api.d3.com/v1";
const D3_REQUEST_TIMEOUT_MS = 8000;
const D3_CACHE_TTL_MS = 60000; // 60s cache to stay under rate limits (30/min)

// In-memory cache for D3 API responses. Keyed by the cache key, stores
// { expires, data }. This keeps repeated /d3-verified requests within the
// D3 rate limit (30 requests/minute for usage+requests endpoints).
const d3Cache = new Map();

function d3CacheGet(key) {
  const entry = d3Cache.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expires) {
    d3Cache.delete(key);
    return null;
  }
  return entry.data;
}

function d3CacheSet(key, data) {
  d3Cache.set(key, { expires: Date.now() + D3_CACHE_TTL_MS, data });
  // Cap cache size to prevent unbounded growth.
  if (d3Cache.size > 50) {
    const oldestKey = d3Cache.keys().next().value;
    if (oldestKey) d3Cache.delete(oldestKey);
  }
}

// Call the D3 Reporting API with the given path + query. Returns parsed JSON
// or throws on non-2xx. Respects Retry-After on 429 by waiting then retrying
// once (the D3 rate limit is 30/min for usage+requests). Never exposes the
// key or raw error bodies to callers beyond a safe status.
async function d3ApiFetch(apiKey, path, params) {
  const url = new URL(D3_API_BASE + path);
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== "") url.searchParams.set(key, String(value));
  }
  const doFetch = async () => fetch(url.toString(), {
    headers: { Authorization: "Bearer " + apiKey, accept: "application/json" },
    signal: AbortSignal.timeout(D3_REQUEST_TIMEOUT_MS)
  });
  let response;
  try {
    response = await doFetch();
  } catch (error) {
    const err = new Error("D3 API request timed out or failed: " + (error && error.message || "network error"));
    err.status = 504;
    throw err;
  }
  if (response.status === 429) {
    // Rate limited: honour Retry-After (seconds), then retry once.
    const retryAfter = Number.parseInt(response.headers.get("Retry-After") || "1", 10);
    const waitMs = Number.isFinite(retryAfter) ? Math.min(retryAfter, 10) * 1000 : 1000;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    try {
      response = await doFetch();
    } catch (error) {
      const err = new Error("D3 API retry after 429 failed: " + (error && error.message || "network error"));
      err.status = 429;
      throw err;
    }
  }
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = {}; }
  if (!response.ok) {
    const err = new Error("D3 API returned HTTP " + response.status);
    err.status = response.status;
    err.code = data && data.error && data.error.code ? data.error.code : null;
    throw err;
  }
  return data;
}

// GET /d3-verified — aggregated D3 verified statistics from the D3 Reporting API.
// Returns per-window verified request counts, unique verified agents, daily
// breakdown, and the time of the last verified request. Uses /usage (aggregated,
// no pagination) to avoid the /requests pagination that caused 30-day 502s.
async function handleD3Verified(request, env) {
  const apiKey = env.D3_REPORTING_API_KEY;
  if (!apiKey) {
    return json({ ok: false, error: "D3 reporting not configured", reason: "D3_REPORTING_API_KEY is not set on this Worker." }, 503);
  }
  const host = "www.crytoedge.xyz";
  const windows = [
    { id: "24h", window: "24h" },
    { id: "7d", window: "7d" },
    { id: "30d", window: "30d" }
  ];

  const cacheKey = "d3-verified:" + host;
  const cached = d3CacheGet(cacheKey);
  if (cached) return json({ ok: true, cached: true, ...cached });

  try {
    // Aggregated totals per window via /usage (summary). Each window is a single
    // API call — no pagination, no cursor expiry, no 30-day instability.
    const usageResults = await Promise.all(
      windows.map((w) => d3ApiFetch(apiKey, "/usage", { window: w.window, host, by: "summary" }))
    );

    // Daily breakdown via /usage?by=time (buckets: day in 7d/30d). Single call.
    let daily = [];
    try {
      const timeUsage = await d3ApiFetch(apiKey, "/usage", { window: "30d", host, by: "time" });
      if (Array.isArray(timeUsage && timeUsage.data)) {
        daily = timeUsage.data.map((bucket) => ({
          day: bucket.bucket,
          verifiedRequests: bucket.verified || bucket.verified_requests || 0,
          agentRequests: bucket.agent_requests || 0,
          requests: bucket.requests || 0
        }));
      }
    } catch (err) {
      // Daily breakdown is best-effort; the summary totals are the priority.
      console.error("D3 /usage by=time failed", String(err && err.message || err));
    }

    // Last verified request time via /requests?trust=verified&limit=1 — a
    // single call (limit=1), no pagination. Gives the most recent verified
    // request timestamp and the agent that sent it.
    let lastVerifiedRequest = null;
    try {
      const reqPage = await d3ApiFetch(apiKey, "/requests", { host, trust: "verified", limit: 1 });
      const first = Array.isArray(reqPage && reqPage.data) && reqPage.data.length > 0 ? reqPage.data[0] : null;
      if (first) {
        lastVerifiedRequest = {
          time: first.time,
          agent: first.agent,
          path: first.path,
          kind: first.kind,
          trust: first.trust,
          evidence: first.evidence,
          outcome: first.outcome,
          action: first.action
        };
      }
    } catch (err) {
      console.error("D3 /requests last-verified failed", String(err && err.message || err));
    }

    // Build the response. verifiedRequests comes from trust.verified (D3's own
    // verified classification). uniqueVerifiedAgents comes from the /usage
    // agent count. These are D3's authoritative figures — never inferred.
    const result = {
      host,
      windows: {},
      daily,
      lastVerifiedRequest,
      measurement: "Verified requests are D3's own classification (trust: verified). Unique verified agents are D3's agent count for the window. These are separate from MCP calls, browser API actions and page views, which are recorded locally."
    };
    for (let i = 0; i < windows.length; i += 1) {
      const w = windows[i];
      const usage = usageResults[i] || {};
      const trust = usage.trust || {};
      result.windows[w.id] = {
        window: w.window,
        totalRequests: usage.requests || 0,
        agentRequests: usage.agent_requests || 0,
        uniqueAgents: usage.agents || 0,
        verifiedRequests: trust.verified || 0,
        nameOnlyRequests: trust.name_only || 0,
        impersonatorRequests: trust.impersonator || 0,
        noNameRequests: trust.no_name || 0,
        previous: usage.previous || null
      };
    }

    d3CacheSet(cacheKey, result);
    return json({ ok: true, cached: false, ...result });
  } catch (error) {
    console.error("D3 verified fetch failed", String(error && error.message || error));
    const status = error.status || 502;
    return json({
      ok: false,
      error: "D3 reporting API unavailable",
      reason: "The D3 Reporting API returned an error (HTTP " + status + "). Verified statistics are temporarily unavailable; they are never fabricated."
    }, status === 429 ? 429 : 502);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function unavailable() {
  return json({ ok: false, error: "Activity database unavailable" }, 503);
}

// POST /ingest/verified-visit — write a verified-visit row.
// The D3 edge Worker is the only caller and the sole verification authority;
// this endpoint just persists what D3 has confirmed. A shared secret
// (VERIFIED_VISIT_SECRET) guards the write so the endpoint cannot be
// spoofed by unverified traffic.
async function handleVerifiedVisitIngest(request, env) {
  if (!env.DB) return unavailable();
  const expectedSecret = env.VERIFIED_VISIT_SECRET;
  const provided = request.headers.get("X-Doma-Verified-Secret");
  if (!expectedSecret || provided !== expectedSecret) {
    return json({ ok: false, error: "Unauthorized" }, 401);
  }
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid JSON body" }, 400);
  }
  const agentId = typeof payload?.agent_id === "string" && payload.agent_id.length > 0 ? payload.agent_id : null;
  if (!agentId) {
    return json({ ok: false, error: "agent_id is required" }, 400);
  }
  const id = payload?.id && typeof payload.id === "string" && payload.id.length > 0
    ? payload.id
    : crypto.randomUUID();
  const sessionId = typeof payload?.session_id === "string" && payload.session_id.length > 0 ? payload.session_id : null;
  const path = typeof payload?.path === "string" && payload.path.length > 0 ? payload.path.slice(0, 500) : null;
  const userAgent = typeof payload?.user_agent === "string" && payload.user_agent.length > 0 ? payload.user_agent.slice(0, 300) : null;
  const sourceHost = typeof payload?.source_host === "string" && payload.source_host.length > 0 ? payload.source_host.slice(0, 200) : null;
  try {
    const statement = env.DB.prepare(
      "INSERT INTO verified_visits (id, agent_id, session_id, path, user_agent, source_host, created_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))"
    );
    await statement.bind(id, agentId, sessionId, path, userAgent, sourceHost).run();
    return json({ ok: true, id });
  } catch (error) {
    console.error("Verified-visit ingest failed", String(error && error.message || error));
    return unavailable();
  }
}

function boundedDays(url) {
  const value = Number.parseInt(url.searchParams.get("days") || String(DEFAULT_DAYS), 10);
  return Number.isFinite(value) ? Math.max(1, Math.min(MAX_DAYS, value)) : DEFAULT_DAYS;
}

async function first(db, sql, ...params) {
  let statement = db.prepare(sql);
  if (params.length) statement = statement.bind(...params);
  return statement.first();
}

async function all(db, sql, ...params) {
  let statement = db.prepare(sql);
  if (params.length) statement = statement.bind(...params);
  const result = await statement.all();
  return result.results || [];
}

const MEASUREMENT = {
  mcp: "MCP tool calls are recorded when the production MCP handler successfully reaches its tool-call accounting hook. A call or HTTP request is not a verified Doma/D3 visit.",
  browser: "Browser API actions are client-side method-use events; they do not prove a full gameplay round or verified visit.",
  web: "Page views are aggregate daily counters from the site's web analytics table and are kept separate from MCP and browser API events.",
  returning: "Returning contexts and identified client IDs are deduplicated only when the corresponding opaque session hash or caller-provided random X-Doma-Agent-Id hash exists. They are not verified autonomous-agent counts.",
  d3: "Doma/D3 verified visits are recorded by the D3 DNA edge Worker when it makes a pass policy decision. The D3 edge is the sole verification authority; this table stores only what D3 has confirmed."
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // POST /ingest/verified-visit — D3 edge Worker writes a verified-visit
    // record on a pass decision. Requires the shared verification secret.
    if (request.method === "POST" && url.pathname === "/ingest/verified-visit") {
      return handleVerifiedVisitIngest(request, env);
    }

    // GET /d3-verified — aggregated D3 verified statistics from the D3
    // Reporting API. Uses /usage (no pagination) to avoid 30-day 502s.
    if (request.method === "GET" && url.pathname === "/d3-verified") {
      return handleD3Verified(request, env);
    }

    if (request.method !== "GET") {
      return json({ ok: false, error: "Read-only endpoint", allowed: ["GET", "POST", "OPTIONS"] }, 405);
    }
    if (url.pathname === "/health") {
      return json({
        ok: true,
        service: "domacatcher-agent-feed",
        database: Boolean(env.DB),
        schema: "agent-activity-v2",
        endpoints: ["/overview", "/daily", "/sources", "/tools", "/retention", "/activity", "/ingest/verified-visit", "/d3-verified"]
      });
    }
    if (!env.DB) return unavailable();

    try {
      if (url.pathname === "/activity") {
        const activity = await all(env.DB,
          "SELECT event_name, source, tool_name, page, created_at FROM agent_activity ORDER BY id DESC LIMIT 20");
        return json({ ok: true, activity, measurement: MEASUREMENT });
      }

      if (url.pathname === "/overview") {
        const days = boundedDays(url);
        const [mcp, browser, pageViews, retention, activeDays, verifiedVisits] = await Promise.all([
          first(env.DB,
            "SELECT COUNT(*) AS tool_calls, COUNT(DISTINCT session_hash) AS identified_sessions, SUM(CASE WHEN session_hash IS NULL THEN 1 ELSE 0 END) AS calls_without_session_id, COUNT(DISTINCT agent_id_hash) AS identified_client_ids FROM agent_activity WHERE source = 'mcp' AND event_name = 'mcp_tool_called' AND created_at >= datetime('now', ?)",
            "-" + days + " days"),
          first(env.DB,
            "SELECT COUNT(*) AS browser_api_actions FROM agent_activity WHERE source = 'browser_api' AND event_name = 'browser_api_used' AND created_at >= datetime('now', ?)",
            "-" + days + " days"),
          first(env.DB,
            "SELECT COALESCE(SUM(event_count), 0) AS page_views FROM web_analytics_daily WHERE event_name = '$pageview' AND day >= date('now', ?)",
            "-" + days + " days"),
          first(env.DB,
            "WITH sessions AS (SELECT session_hash, COUNT(DISTINCT substr(created_at,1,10)) AS active_days FROM agent_activity WHERE source='mcp' AND event_name='mcp_tool_called' AND session_hash IS NOT NULL AND created_at >= datetime('now', ?) GROUP BY session_hash), clients AS (SELECT agent_id_hash, COUNT(DISTINCT substr(created_at,1,10)) AS active_days FROM agent_activity WHERE source='mcp' AND event_name='mcp_tool_called' AND agent_id_hash IS NOT NULL AND created_at >= datetime('now', ?) GROUP BY agent_id_hash) SELECT (SELECT COUNT(*) FROM sessions) AS sessions, (SELECT COUNT(*) FROM sessions WHERE active_days >= 2) AS returning_sessions, (SELECT COUNT(*) FROM clients) AS client_ids, (SELECT COUNT(*) FROM clients WHERE active_days >= 2) AS returning_client_ids",
            "-" + days + " days", "-" + days + " days"),
          first(env.DB,
            "SELECT COUNT(DISTINCT day) AS active_days FROM web_analytics_daily WHERE day >= date('now', ?)",
            "-" + days + " days"),
          first(env.DB,
            "SELECT COUNT(*) AS verified_visits, COUNT(DISTINCT agent_id) AS verified_agents, COUNT(DISTINCT session_id) AS verified_sessions FROM verified_visits WHERE created_at >= datetime('now', ?)",
            "-" + days + " days")
        ]);
        return json({
          ok: true,
          windowDays: days,
          observed: {
            mcpToolCalls: mcp?.tool_calls || 0,
            identifiedMcpSessions: mcp?.identified_sessions || 0,
            mcpCallsWithoutSessionId: mcp?.calls_without_session_id || 0,
            browserApiActions: browser?.browser_api_actions || 0,
            aggregatePageViews: pageViews?.page_views || 0,
            webAnalyticsActiveDays: activeDays?.active_days || 0
          },
          returnSignals: {
            mcpSessionsObserved: retention?.sessions || 0,
            mcpSessionsSeenOnMultipleUtcDays: retention?.returning_sessions || 0,
            stableClientIdsObserved: retention?.client_ids || 0,
            stableClientIdsSeenOnMultipleUtcDays: retention?.returning_client_ids || 0
          },
          d3VerifiedVisits: {
            available: true,
            value: {
              verifiedVisits: verifiedVisits?.verified_visits || 0,
              verifiedAgents: verifiedVisits?.verified_agents || 0,
              verifiedSessions: verifiedVisits?.verified_sessions || 0
            },
            reason: MEASUREMENT.d3
          },
          measurement: MEASUREMENT
        });
      }

      if (url.pathname === "/daily") {
        const days = boundedDays(url);
        const [mcp, browser, web] = await Promise.all([
          all(env.DB,
            "SELECT substr(created_at,1,10) AS day, COUNT(*) AS mcp_tool_calls, COUNT(DISTINCT session_hash) AS identified_sessions, COUNT(DISTINCT agent_id_hash) AS stable_client_ids FROM agent_activity WHERE source='mcp' AND event_name='mcp_tool_called' AND created_at >= datetime('now', ?) GROUP BY substr(created_at,1,10) ORDER BY day DESC LIMIT ?",
            "-" + days + " days", days),
          all(env.DB,
            "SELECT substr(created_at,1,10) AS day, COUNT(*) AS browser_api_actions FROM agent_activity WHERE source='browser_api' AND event_name='browser_api_used' AND created_at >= datetime('now', ?) GROUP BY substr(created_at,1,10) ORDER BY day DESC LIMIT ?",
            "-" + days + " days", days),
          all(env.DB,
            "SELECT day, COALESCE(SUM(event_count),0) AS aggregate_page_views FROM web_analytics_daily WHERE event_name='$pageview' AND day >= date('now', ?) GROUP BY day ORDER BY day DESC LIMIT ?",
            "-" + days + " days", days)
        ]);
        const rows = new Map();
        for (const [source, values] of [["mcp", mcp], ["browser", browser], ["web", web]]) {
          for (const value of values) {
            const row = rows.get(value.day) || { day: value.day, mcpToolCalls: 0, identifiedMcpSessions: 0, stableClientIds: 0, browserApiActions: 0, aggregatePageViews: 0 };
            if (source === "mcp") Object.assign(row, { mcpToolCalls: value.mcp_tool_calls || 0, identifiedMcpSessions: value.identified_sessions || 0, stableClientIds: value.stable_client_ids || 0 });
            if (source === "browser") row.browserApiActions = value.browser_api_actions || 0;
            if (source === "web") row.aggregatePageViews = value.aggregate_page_views || 0;
            rows.set(value.day, row);
          }
        }
        return json({
          ok: true,
          windowDays: days,
          daily: [...rows.values()].sort((a, b) => b.day.localeCompare(a.day)),
          measurement: "MCP, browser API actions and aggregate page views are reported as separate measures; they are not added into a single agent count."
        });
      }

      if (url.pathname === "/sources") {
        const days = boundedDays(url);
        const sources = await all(env.DB,
          "SELECT source, event_name, COUNT(*) AS events, COUNT(DISTINCT session_hash) AS identified_sessions, COUNT(DISTINCT agent_id_hash) AS stable_client_ids FROM agent_activity WHERE created_at >= datetime('now', ?) GROUP BY source, event_name ORDER BY events DESC, source ASC, event_name ASC",
          "-" + days + " days");
        return json({
          ok: true,
          windowDays: days,
          sources,
          definitions: MEASUREMENT
        });
      }

      if (url.pathname === "/tools") {
        const days = boundedDays(url);
        const tools = await all(env.DB,
          "SELECT tool_name, COUNT(*) AS calls, COUNT(DISTINCT session_hash) AS identified_sessions, COUNT(DISTINCT agent_id_hash) AS stable_client_ids, MAX(created_at) AS last_called_at FROM agent_activity WHERE source='mcp' AND event_name='mcp_tool_called' AND created_at >= datetime('now', ?) GROUP BY tool_name ORDER BY calls DESC, tool_name ASC",
          "-" + days + " days");
        return json({
          ok: true,
          windowDays: days,
          tools,
          measurement: "Counts are successful MCP tool-call accounting events recorded by this Worker, not unique agents or verified visits."
        });
      }

      if (url.pathname === "/retention") {
        const days = boundedDays(url);
        const [summary, daily] = await Promise.all([
          first(env.DB,
            "WITH session_days AS (SELECT session_hash, COUNT(DISTINCT substr(created_at, 1, 10)) AS active_days FROM agent_activity WHERE source = 'mcp' AND event_name = 'mcp_tool_called' AND session_hash IS NOT NULL AND created_at >= datetime('now', ?) GROUP BY session_hash), client_days AS (SELECT agent_id_hash, COUNT(DISTINCT substr(created_at, 1, 10)) AS active_days FROM agent_activity WHERE source = 'mcp' AND event_name = 'mcp_tool_called' AND agent_id_hash IS NOT NULL AND created_at >= datetime('now', ?) GROUP BY agent_id_hash) SELECT (SELECT COUNT(*) FROM session_days) AS identified_sessions, (SELECT COUNT(*) FROM session_days WHERE active_days >= 2) AS returning_sessions, (SELECT COUNT(*) FROM client_days) AS stable_client_ids, (SELECT COUNT(*) FROM client_days WHERE active_days >= 2) AS returning_client_ids",
            "-" + days + " days", "-" + days + " days"),
          all(env.DB,
            "SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS tool_calls, COUNT(DISTINCT session_hash) AS identified_sessions, COUNT(DISTINCT agent_id_hash) AS stable_client_ids FROM agent_activity WHERE source = 'mcp' AND event_name = 'mcp_tool_called' AND created_at >= datetime('now', ?) GROUP BY substr(created_at, 1, 10) ORDER BY day DESC LIMIT ?",
            "-" + days + " days", days)
        ]);
        return json({
          ok: true,
          windowDays: days,
          mcpSessionsObserved: summary?.identified_sessions || 0,
          mcpSessionsSeenOnMultipleUtcDays: summary?.returning_sessions || 0,
          stableClientIdsObserved: summary?.stable_client_ids || 0,
          stableClientIdsSeenOnMultipleUtcDays: summary?.returning_client_ids || 0,
          daily: daily || [],
          measurement: MEASUREMENT.returning
        });
      }

      return json({ ok: false, error: "Not found" }, 404);
    } catch (error) {
      console.error("Agent feed query failed", String(error && error.message || error));
      return unavailable();
    }
  }
};
