const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
  "X-Content-Type-Options": "nosniff"
};

const DEFAULT_DAYS = 30;
const MAX_DAYS = 90;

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
  d3: "Doma/D3 verified visit status is not available in this database. Only Doma/D3 can determine visit verification."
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
        endpoints: ["/overview", "/daily", "/sources", "/tools", "/retention", "/activity"]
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
          d3VerifiedVisits: { available: false, value: null, reason: MEASUREMENT.d3 },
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
