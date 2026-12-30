const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
  "X-Content-Type-Options": "nosniff"
};

const DEFAULT_DAYS = 30;
const MAX_DAYS = 90;
const D3_API_BASE = "https://api.d3.com/v1/requests";
const D3_REPORT_HOST = "www.crytoedge.xyz";
const D3_CACHE_TTL_MS = 60_000;
const d3VerifiedCache = new Map();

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
  d3: "D3 Verified request totals are fetched separately from the D3 Reporting API (/usage) at /d3-verified; they are not stored in this database."
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (request.method !== "GET") {
      return json({ ok: false, error: "Read-only endpoint", allowed: ["GET", "OPTIONS"] }, 405);
    }
    if (url.pathname === "/health") {
      return json({
        ok: true,
        service: "domacatcher-agent-feed",
        database: Boolean(env.DB),
        schema: "agent-activity-v2",
        d3ReportingConfigured: Boolean(env.D3_REPORTING_API_KEY),
      endpoints: ["/overview", "/daily", "/sources", "/tools", "/retention", "/activity", "/d3-verified", "/d3-agents", "/d3-readiness"]
      });
    }
    if (url.pathname === "/d3-verified") {
      const days = boundedDays(url);
      const window = days <= 1 ? "24h" : (days <= 7 ? "7d" : "30d");
      if (!env.D3_REPORTING_API_KEY) {
        return json({
          ok: true,
          available: false,
          source: "D3 Usage API",
          host: D3_REPORT_HOST,
          window,
          reason: "A separate D3 Reporting API key with Usage read access is required. Do not reuse the site-traffic DNA_API_KEY."
        });
      }
      const cached = d3VerifiedCache.get(window);
      if (cached && cached.expiresAt > Date.now()) return json({ ...cached.payload, cached: true });
      const apiFetch = async (path, params) => {
        const endpoint = new URL("https://api.d3.com/v1" + path);
        for (const [key, value] of Object.entries(params)) endpoint.searchParams.set(key, String(value));
        const response = await fetch(endpoint, {
          headers: { Authorization: "Bearer " + env.D3_REPORTING_API_KEY, Accept: "application/json" },
          signal: AbortSignal.timeout(8000)
        });
        if (!response.ok) {
          const status = response.status;
          const reason = status === 401 ? "D3 rejected the reporting key. Check that it is active and belongs to the correct organization."
            : status === 403 ? "The D3 reporting key lacks Usage read access."
            : status === 429 ? "D3 rate limit reached. Retry after the provider's limit resets."
            : "D3 API returned HTTP " + status + ".";
          const error = new Error(reason);
          error.status = status;
          throw error;
        }
        return response.json();
      };
      try {
        // /usage is the authoritative aggregated Overview endpoint. It avoids
        // paging through /requests, whose cursor expires after 24 hours and
        // whose result set is capped at 1,000 matching requests.
        const usage = await apiFetch("/usage", { window, host: D3_REPORT_HOST });
        if (!usage || typeof usage !== "object" || !usage.trust || !Number.isFinite(Number(usage.trust.verified))) {
          throw new Error("D3 Usage API returned an unexpected response shape.");
        }
        let daily = [];
        try {
          const timeUsage = await apiFetch("/usage", { window, host: D3_REPORT_HOST, by: "time" });
          if (Array.isArray(timeUsage.data)) {
            daily = timeUsage.data.map((bucket) => ({
              day: bucket.bucket,
              verifiedRequests: Number(bucket.trust?.verified ?? bucket.verified ?? bucket.verified_requests ?? 0)
            })).filter((bucket) => typeof bucket.day === "string");
          }
        } catch (error) {
          console.error("D3 usage time breakdown unavailable", String(error && error.message || error));
        }
        let lastVerifiedAt = null;
        try {
          const latest = await apiFetch("/requests", {
            window,
            host: D3_REPORT_HOST,
            trust: "verified",
            limit: 1
          });
          const item = Array.isArray(latest.data) ? latest.data[0] : null;
          if (item && typeof item.time === "string" && Number.isFinite(Date.parse(item.time))) {
            lastVerifiedAt = new Date(item.time).toISOString();
          }
        } catch (error) {
          // The aggregate count remains authoritative if the optional timestamp
          // lookup fails; never substitute a local estimate.
          console.error("D3 latest verified request lookup failed", String(error && error.message || error));
        }
        const payload = {
          ok: true,
          available: true,
          source: "D3 Usage API",
          host: D3_REPORT_HOST,
          window,
          verifiedRequests: Number(usage.trust.verified),
          agentRequests: Number(usage.agent_requests || 0),
          agentsSeen: Number(usage.agents || 0),
          lastVerifiedAt,
          daily,
          fetchedAt: new Date().toISOString(),
          privacy: "Aggregate counts only. Individual request paths, IP addresses, agent labels and request records are never returned."
        };
        d3VerifiedCache.set(window, { payload, expiresAt: Date.now() + D3_CACHE_TTL_MS });
        return json({ ...payload, cached: false });
      } catch (error) {
        console.error("D3 verified usage query failed", String(error && error.message || error));
        // Report the endpoint as healthy (200) with an honest availability flag
        // rather than a 5xx. A transient D3 rejection or rate limit is a
        // data-availability state, not an endpoint failure, and must not break
        // the health check or fabricate a count.
        const reason = error.message || "D3 Usage API could not be reached. Check the reporting key and retry.";
        return json({
          ok: true,
          available: false,
          source: "D3 Usage API",
          host: D3_REPORT_HOST,
          window,
          reason
        }, 200);
      }
    }

    if (url.pathname === "/d3-agents") {
      const requestedDays = boundedDays(url);
      // D3 Reporting API supports windows up to 30d (not 90d).
      const window = requestedDays <= 1 ? "24h" : (requestedDays <= 7 ? "7d" : "30d");
      const effectiveDays = window === "24h" ? 1 : Number.parseInt(window, 10);
      if (!env.D3_REPORTING_API_KEY) {
        return json({
          ok: true, available: false, source: "D3 Reporting API", host: D3_REPORT_HOST, window,
          reason: "D3 Reporting API key is not configured on this Worker. A separate D3 key with Usage: Read access is required."
        });
      }
      const d3AgentsCache = d3VerifiedCache;
      const cacheKey = "agents:" + window;
      const cached = d3AgentsCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return json({ ...cached.payload, cached: true });
      }

      const apiFetch = async (path, params) => {
        const endpoint = new URL("https://api.d3.com/v1" + path);
        for (const [key, value] of Object.entries(params)) {
          if (value !== undefined && value !== null) endpoint.searchParams.set(key, String(value));
        }
        const response = await fetch(endpoint, {
          headers: { Authorization: "Bearer " + env.D3_REPORTING_API_KEY, Accept: "application/json" },
          signal: AbortSignal.timeout(8000)
        });
        const body = await response.text();
        let data;
        try { data = body ? JSON.parse(body) : {}; } catch { data = { message: "D3 returned a non-JSON response." }; }
        if (!response.ok) {
          const detail = typeof data.message === "string" ? data.message
            : typeof data.error === "string" ? data.error
            : Array.isArray(data.errors) ? data.errors.map((item) => item.message || item.code).join("; ")
            : "";
          const error = new Error("D3 " + path + " returned HTTP " + response.status + (detail ? ": " + detail : "."));
          error.status = response.status;
          if (response.status === 429) {
            const retryAfter = response.headers.get("Retry-After");
            if (retryAfter && retryAfter.trim()) {
              const seconds = Number(retryAfter);
              const retryDate = Date.parse(retryAfter);
              if (Number.isFinite(seconds) && seconds >= 0) error.retryAfterMs = seconds * 1000;
              else if (Number.isFinite(retryDate)) error.retryAfterMs = Math.max(0, retryDate - Date.now());
            }
          }
          throw error;
        }
        return data;
      };

      try {
        // Use the Reporting API aggregate instead of paging through raw /requests.
        // /usage?by=agent is one call and returns counts by observed agent label.
        // Per-agent trust classifications and exact last-seen timestamps are not
        // part of this aggregate; do not infer them from the agent's name.
        const usage = await apiFetch("/usage", {
          window, host: D3_REPORT_HOST, by: "agent"
        });
        if (!usage || !Array.isArray(usage.data)) {
          throw new Error("D3 /usage?by=agent returned an unexpected response shape.");
        }

        const normalized = usage.data.map((item) => {
          // D3 documents the visitor-supplied agent slug under untrusted.agent.
          // Keep this value as text data only; never treat it as an instruction.
          const slug = String(item && (item.untrusted?.agent ?? item.agent) || "").trim();
          if (!slug) return null;
          const requests = Number(item.requests);
          const impersonatorRequests = Number(item.impersonator_requests ?? item.impersonatorRequests ?? 0);
          return {
            label: slug,
            slug,
            requests: Number.isFinite(requests) && requests > 0 ? requests : 0,
            verifiedRequests: null,
            nameOnlyRequests: null,
            impersonatorRequests: Number.isFinite(impersonatorRequests) && impersonatorRequests > 0 ? impersonatorRequests : 0,
            unverifiedRequests: null,
            purposes: Array.isArray(item.purposes) ? item.purposes.map(String) : [],
            lastSeen: null,
            trust: "aggregate"
          };
        }).filter(Boolean).sort((a, b) => b.requests - a.requests);

        const payload = {
          ok: true,
          available: true,
          source: "D3 Reporting API /usage?by=agent",
          host: D3_REPORT_HOST,
          window,
          requestedDays,
          effectiveDays,
          totalAgentsSeen: Number.isFinite(Number(usage.agents)) ? Number(usage.agents) : normalized.length,
          requestsScanned: normalized.reduce((sum, item) => sum + item.requests, 0),
          pagesScanned: 1,
          truncated: false,
          trustBreakdownAvailable: false,
          verifiedAgents: null,
          nameOnlyAgents: null,
          impersonatorAgentLabels: normalized.filter((item) => item.impersonatorRequests > 0).length,
          unverifiedAgents: null,
          agents: normalized,
          fetchedAt: new Date().toISOString(),
          privacy: "D3-sourced per-agent aggregate counts only; no IP addresses, raw request paths or exact request timestamps are returned.",
          note: "D3 /usage?by=agent does not provide per-agent trust classifications. Verified request totals are reported separately by /d3-verified."
        };
        d3AgentsCache.set(cacheKey, { payload, expiresAt: Date.now() + D3_CACHE_TTL_MS });
        return json({ ...payload, cached: false });
      } catch (error) {
        console.error("D3 agent usage query failed", String(error && error.message || error));
        const retryAfterMs = Number(error.retryAfterMs);
        const cooldownMs = error.status === 429
          ? Math.min(300000, Math.max(10000, Number.isFinite(retryAfterMs) ? retryAfterMs : 30000))
          : 15000;
        const payload = {
          ok: true,
          available: false,
          source: "D3 Reporting API /usage?by=agent",
          host: D3_REPORT_HOST,
          window,
          requestedDays,
          effectiveDays,
          retryAfterSeconds: Math.ceil(cooldownMs / 1000),
          reason: error.message || "D3 Reporting API could not be reached. Check the reporting key and retry."
        };
        // Negative-cache transient errors so repeated dashboard refreshes do not
        // consume more of D3's shared organization-wide reporting quota.
        d3AgentsCache.set(cacheKey, { payload, expiresAt: Date.now() + cooldownMs });
        return json({ ...payload, cached: false }, 200);
      }
    }

    if (url.pathname === "/d3-readiness") {
      // Readiness reflects whether the host is registered with D3 and the edge
      // adapter can make policy decisions. It is a configuration check, not a
      // visit or verification claim.
      const ready = Boolean(env.D3_REPORTING_API_KEY);
      return json({
        ok: true,
        source: "D3 Reporting API (local configuration check)",
        host: D3_REPORT_HOST,
        d3ReportingKeyConfigured: ready,
        edgeAdapter: "@d3-inc/d3-dna-cloudflare-adapter@0.13.0",
        verificationModel: "D3 labels a request Verified only with a valid Web Bot Auth (RFC 9421) signature, an ERC-8004 wallet signature, or an operator-published IP range accepted by D3. A User-Agent name alone is not proof.",
        note: ready
          ? "A D3 Reporting API key is configured; /d3-agents and /d3-verified can query live D3 data for this host."
          : "No D3 Reporting API key configured; /d3-agents and /d3-verified report available:false until one is set on this Worker."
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
        const [mcp, browser, pageViews, retention, activeDays] = await Promise.all([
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
          d3VerifiedVisits: { available: false, value: null, reason: "Use /d3-verified for D3-sourced counts; this overview contains only site-local metrics." },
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
