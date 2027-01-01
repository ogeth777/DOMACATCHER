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
async function request(path, method = "GET", requestEnv = env) {
  return worker.fetch(new Request("https://feed.test" + path, { method }), requestEnv);
}
let body;
let response = await request("/health");
assert.equal(response.status, 200);
body = await response.json();
assert.equal(body.schema, "agent-activity-v2");
assert.equal(body.d3ReportingConfigured, false);
assert.ok(body.endpoints.includes("/d3-verified"));

response = await request("/overview?days=30");
body = await response.json();
assert.equal(response.status, 200);
assert.equal(body.observed.mcpToolCalls, 8);
assert.equal(body.observed.browserApiActions, 3);
assert.equal(body.observed.aggregatePageViews, 21);
assert.equal(body.returnSignals.stableClientIdsSeenOnMultipleUtcDays, 1);
assert.equal(body.d3VerifiedVisits.available, false);

response = await request("/d3-verified?days=30");
body = await response.json();
assert.equal(response.status, 200);
assert.equal(body.ok, true);
assert.equal(body.available, false);
assert.match(body.reason, /separate D3 Reporting API key/i);

const originalFetch = globalThis.fetch;
let d3Calls = 0;
let d3AuthHeader = "";
let d3Urls = [];
globalThis.fetch = async (input, init = {}) => {
  d3Calls += 1;
  d3Urls.push(new URL(String(input)));
  d3AuthHeader = new Headers(init.headers).get("authorization");
  const url = new URL(String(input));
  const payload = url.pathname.endsWith("/usage")
    ? (url.searchParams.get("by") === "time"
      ? { data: [{ bucket: "2026-12-29", trust: { verified: 2 } }] }
      : { window: "7d", host: "www.crytoedge.xyz", requests: 12, agent_requests: 9, agents: 4, trust: { verified: 2, name_only: 5, impersonator: 1, no_name: 4 } })
    : { data: [{ time: "2026-12-29T11:00:00Z", trust: "verified" }], next_cursor: null };
  return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
};
try {
  const d3Env = { DB: db, D3_REPORTING_API_KEY: "test-d3-reporting-secret" };
  response = await request("/d3-verified?days=7", "GET", d3Env);
  body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.available, true);
  assert.equal(body.verifiedRequests, 2, "only D3 trust=verified records are counted");
  assert.deepEqual(body.daily, [{ day: "2026-12-29", verifiedRequests: 2 }]);
  assert.equal(body.host, "www.crytoedge.xyz");
  assert.equal(body.agentRequests, 9);
  assert.equal(body.agentsSeen, 4);
  assert.equal(body.lastVerifiedAt, "2026-12-29T11:00:00.000Z");
  assert.equal(d3AuthHeader, "Bearer test-d3-reporting-secret");
  assert.equal(d3Urls[0].searchParams.get("host"), "www.crytoedge.xyz");
  assert.equal(d3Urls[0].pathname, "/v1/usage");
  assert.equal(d3Urls[2].searchParams.get("trust"), "verified");
  assert.equal(d3Urls[2].searchParams.get("limit"), "1");
  assert.equal(d3Urls[0].searchParams.get("window"), "7d");
  assert.ok(!JSON.stringify(body).includes("test-d3-reporting-secret"), "D3 reporting key must never be returned");
  response = await request("/d3-verified?days=7", "GET", d3Env);
  body = await response.json();
  assert.equal(body.cached, true);
  assert.equal(d3Calls, 3, "D3 requests should be cached to protect the provider rate limit");
} finally {
  globalThis.fetch = originalFetch;
}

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

// /d3-readiness: configuration check, no key needed
response = await request("/d3-readiness");
assert.equal(response.status, 200);
body = await response.json();
assert.equal(body.ok, true);
assert.equal(body.d3ReportingKeyConfigured, false);
assert.ok(body.verificationModel.includes("RFC 9421"));
assert.ok(body.verificationModel.includes("not proof"));

// /d3-agents without reporting key: available:false, never fabricates
response = await request("/d3-agents?days=30");
assert.equal(response.status, 200);
body = await response.json();
assert.equal(body.ok, true);
assert.equal(body.available, false);
assert.ok(body.reason.includes("D3 Reporting API key"));

// /d3-agents uses one D3 /usage?by=agent aggregate, not paginated /requests.
const agentsEnv = { DB: db, D3_REPORTING_API_KEY: "test-reporting-key" };
let d3AgentCalls = 0;
globalThis.fetch = async (url, init) => {
  const u = new URL(url);
  if (u.pathname === "/v1/usage" && u.searchParams.get("by") === "agent") {
    d3AgentCalls++;
    assert.equal(u.searchParams.get("window"), "30d");
    assert.equal(u.searchParams.get("host"), "www.crytoedge.xyz");
    return new Response(JSON.stringify({
      window: "30d",
      host: "www.crytoedge.xyz",
      data: [
        { requests: 8, impersonator_requests: 1, untrusted: { agent: "chatgpt-user" } },
        { requests: 6, impersonator_requests: 0, untrusted: { agent: "claudebot" } },
        { requests: 3, impersonator_requests: 0, untrusted: { agent: "googlebot" } }
      ]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  return originalFetch(url, init);
};
response = await request("/d3-agents?days=30", "GET", agentsEnv);
assert.equal(response.status, 200);
body = await response.json();
assert.equal(body.ok, true);
assert.equal(body.available, true);
assert.ok(body.source.includes("/usage?by=agent"));
assert.equal(body.totalAgentsSeen, 3);
assert.equal(body.requestsScanned, 17);
assert.equal(body.pagesScanned, 1);
assert.equal(body.trustBreakdownAvailable, false);
assert.equal(body.verifiedAgents, null);
assert.equal(body.nameOnlyAgents, null);
assert.equal(body.unverifiedAgents, null);
assert.equal(body.impersonatorAgentLabels, 1);
assert.equal(body.agents[0].label, "chatgpt-user");
assert.equal(body.agents[0].requests, 8);
assert.equal(body.agents[0].impersonatorRequests, 1);
assert.equal(body.agents[0].trust, "aggregate");
assert.equal(body.agents[0].verifiedRequests, null);
assert.equal(body.agents[1].label, "claudebot");
assert.equal(body.agents[1].trust, "aggregate");
assert.ok(body.privacy.includes("no IP addresses"));
assert.equal(d3AgentCalls, 1);

// Successful aggregate is cached, so a dashboard reload does not spend another D3 call.
response = await request("/d3-agents?days=30", "GET", agentsEnv);
body = await response.json();
assert.equal(body.cached, true);
assert.equal(d3AgentCalls, 1);

// A D3 429 is also cached for Retry-After, preventing refresh loops from worsening throttling.
let rateLimitedCalls = 0;
globalThis.fetch = async (url, init) => {
  const u = new URL(url);
  if (u.pathname === "/v1/usage" && u.searchParams.get("by") === "agent") {
    rateLimitedCalls++;
    return new Response(JSON.stringify({ error: "rate_limited" }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": "30" }
    });
  }
  return originalFetch(url, init);
};
response = await request("/d3-agents?days=7", "GET", agentsEnv);
body = await response.json();
assert.equal(response.status, 200);
assert.equal(body.ok, true);
assert.equal(body.available, false);
assert.ok(body.reason.includes("HTTP 429"));
assert.equal(body.retryAfterSeconds, 30);
assert.equal(rateLimitedCalls, 1);
response = await request("/d3-agents?days=7", "GET", agentsEnv);
body = await response.json();
assert.equal(body.cached, true);
assert.equal(rateLimitedCalls, 1);
globalThis.fetch = originalFetch;

console.log("Agent feed unit tests passed: source-separated metrics, bounded windows, return signals, privacy-safe D3 Verified aggregates, one-call per-agent Usage aggregation, and Retry-After cooldown caching.");
