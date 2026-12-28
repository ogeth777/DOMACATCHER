import assert from "node:assert/strict";
import worker from "../workers/agent-feed/worker.js";

function fakeDb() {
  const calls = [];
  const db = {
    calls,
    prepare(sql) {
      const statement = {
        sql,
        params: [],
        bind(...params) { this.params = params; return this; },
        async first() {
          calls.push({ kind: "first", sql, params: this.params });
          if (sql.includes("browser_api_actions")) return { browser_api_actions: 3 };
          if (sql.includes("page_views")) return { page_views: 21 };
          if (sql.includes("returning_sessions")) return { sessions: 2, returning_sessions: 1, client_ids: 1, returning_client_ids: 1, identified_sessions: 2, stable_client_ids: 1 };
          if (sql.includes("active_days")) return { active_days: 4 };
          return { tool_calls: 8, identified_sessions: 2, calls_without_session_id: 1, identified_client_ids: 1 };
        },
        async all() {
          calls.push({ kind: "all", sql, params: this.params });
          if (sql.includes("event_name") && sql.includes("ORDER BY id DESC")) return { results: [{ event_name: "mcp_tool_called", source: "mcp", tool_name: "get_game_overview", created_at: "2026-12-28 10:00:00" }] };
          if (sql.includes("tool_name")) return { results: [{ tool_name: "get_game_overview", calls: 5 }] };
          if (sql.includes("event_name") && sql.includes("GROUP BY source")) return { results: [{ source: "mcp", event_name: "mcp_tool_called", events: 8 }] };
          if (sql.includes("aggregate_page_views")) return { results: [{ day: "2026-12-28", aggregate_page_views: 21 }] };
          if (sql.includes("browser_api_actions")) return { results: [{ day: "2026-12-28", browser_api_actions: 3 }] };
          if (sql.includes("mcp_tool_calls")) return { results: [{ day: "2026-12-28", mcp_tool_calls: 8, identified_sessions: 2, stable_client_ids: 1 }] };
          return { results: [] };
        }
      };
      return statement;
    }
  };
  return db;
}

const db = fakeDb();
const env = { DB: db };
async function request(path, method = "GET") {
  return worker.fetch(new Request("https://feed.test" + path, { method }), env);
}
let response = await request("/health");
assert.equal(response.status, 200);
assert.equal((await response.json()).schema, "agent-activity-v2");

response = await request("/overview?days=30");
let body = await response.json();
assert.equal(response.status, 200);
assert.equal(body.observed.mcpToolCalls, 8);
assert.equal(body.observed.browserApiActions, 3);
assert.equal(body.observed.aggregatePageViews, 21);
assert.equal(body.returnSignals.stableClientIdsSeenOnMultipleUtcDays, 1);
assert.equal(body.d3VerifiedVisits.available, false);

response = await request("/daily?days=7");
body = await response.json();
assert.equal(body.daily.length, 1);
assert.equal(body.daily[0].mcpToolCalls, 8);
assert.equal(body.daily[0].browserApiActions, 3);
assert.equal(body.daily[0].aggregatePageViews, 21);

response = await request("/sources");
body = await response.json();
assert.equal(body.sources[0].source, "mcp");

response = await request("/tools");
body = await response.json();
assert.equal(body.tools[0].tool_name, "get_game_overview");

response = await request("/retention");
body = await response.json();
assert.equal(body.stableClientIdsObserved, 1);
assert.equal(body.mcpSessionsSeenOnMultipleUtcDays, 1);

response = await request("/activity");
body = await response.json();
assert.equal(body.activity[0].source, "mcp");

response = await request("/overview", "POST");
assert.equal(response.status, 405);
response = await worker.fetch(new Request("https://feed.test/overview"), {});
assert.equal(response.status, 503);
response = await request("/missing");
assert.equal(response.status, 404);
console.log("Agent feed unit tests passed: source-separated metrics, bounded windows, return signals and D3 verification caveats.");
