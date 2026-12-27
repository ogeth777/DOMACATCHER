const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "X-Content-Type-Options": "nosniff"
};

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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (request.method !== "GET") {
      return json({ error: "Read-only endpoint", allowed: ["GET", "OPTIONS"] }, 405);
    }
    if (url.pathname === "/health") {
      return json({
        ok: true,
        service: "domacatcher-agent-feed",
        database: Boolean(env.DB)
      });
    }
    if (!env.DB) return unavailable();

    if (url.pathname === "/activity") {
      try {
        const { results } = await env.DB
          .prepare("SELECT event_name, source, tool_name, page, created_at FROM agent_activity ORDER BY id DESC LIMIT 20")
          .all();
        return json({ ok: true, activity: results || [] });
      } catch {
        return unavailable();
      }
    }


    if (url.pathname === "/retention") {
      try {
        const windowSummary = await env.DB.prepare(
          "WITH session_days AS (SELECT session_hash, COUNT(DISTINCT substr(created_at, 1, 10)) AS active_days FROM agent_activity WHERE source = 'mcp' AND event_name = 'mcp_tool_called' AND session_hash IS NOT NULL AND created_at >= datetime('now', '-30 days') GROUP BY session_hash) SELECT (SELECT COUNT(*) FROM session_days) AS identified_sessions_30d, (SELECT COUNT(*) FROM session_days WHERE active_days >= 2) AS returning_sessions_30d"
        ).first();
        const { results } = await env.DB.prepare(
          "SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS tool_calls, COUNT(DISTINCT session_hash) AS identified_sessions FROM agent_activity WHERE source = 'mcp' AND event_name = 'mcp_tool_called' AND created_at >= datetime('now', '-30 days') GROUP BY substr(created_at, 1, 10) ORDER BY day DESC LIMIT 30"
        ).all();

        return json({
          ok: true,
          windowDays: 30,
          identifiedSessions: windowSummary?.identified_sessions_30d || 0,
          returningSessions: windowSummary?.returning_sessions_30d || 0,
          daily: results || [],
          measurement: "A returning session is an MCP session ID observed on at least two distinct UTC dates in the rolling 30-day window. Clients that omit session IDs cannot be deduplicated or included in this retention count. These are observed MCP contexts, not verified autonomous agents."
        });
      } catch {
        return unavailable();
      }
    }

    if (url.pathname === "/stats") {
      try {
        const totals = await env.DB.prepare(
          "SELECT COUNT(*) AS tool_calls, COUNT(DISTINCT session_hash) AS identified_sessions, COALESCE(SUM(CASE WHEN session_hash IS NULL THEN 1 ELSE 0 END), 0) AS calls_without_session_id FROM agent_activity WHERE source = 'mcp' AND event_name = 'mcp_tool_called'"
        ).first();
        const browser = await env.DB.prepare(
          "SELECT COUNT(*) AS browser_actions FROM agent_activity WHERE source = 'browser_api' AND event_name = 'browser_api_used'"
        ).first();
        const { results } = await env.DB.prepare(
          "SELECT tool_name, COUNT(*) AS calls FROM agent_activity WHERE source = 'mcp' AND event_name = 'mcp_tool_called' GROUP BY tool_name ORDER BY calls DESC, tool_name ASC"
        ).all();

        return json({
          ok: true,
          mcpToolCalls: totals?.tool_calls || 0,
          mcpContexts: totals?.identified_sessions || 0,
          mcpCallsWithoutSessionId: totals?.calls_without_session_id || 0,
          browserApiActions: browser?.browser_actions || 0,
          tools: results || [],
          measurement: "Observed MCP tool-call events, not a count of verified autonomous agents. Distinct sessions are counted only when an MCP client supplies a session ID."
        });
      } catch {
        return unavailable();
      }
    }

    return json({ error: "Not found" }, 404);
  }
};
