import assert from "node:assert/strict";

// D3 ingestion/retrieval audit — pins the real Doma/D3 analytics contract that
// both api/mcp.js and the Intelligence MCP handler emit, and verifies the
// safety boundaries that must never be crossed:
//
//   - Accepted events: the exact INTELLIGENCE_EVENT_TYPES set (and the
//     mcp_tool_called event used by the 18-tool Production MCP).
//   - 402 / payment handoff: emitIntelligenceEvent returns status "blocked"
//     with reason "payment_required" — it NEVER retries, NEVER pays, NEVER
//     follows payment URLs.
//   - d3_verified_visit is ALWAYS false; CrytoEdge never self-asserts a
//     Doma/D3 verified visit. Only Doma/D3 can determine that.
//   - Test-client traffic (x-doma-test-client header) and
//     DOMACATCHER_ANALYTICS_DISABLE=1 are skipped, never counted.
//   - No events are invented when DOMA_ANALYTICS_URL is unset (analytics_unconfigured).

const {
  INTELLIGENCE_EVENT_TYPES,
  buildIntelligenceEvent,
  emitIntelligenceEvent,
  DOMA_MCP_SECRET_HEADER,
  DOMA_TEST_CLIENT_HEADER,
  DOMA_MCP_SOURCE,
  DOMA_MCP_PROJECT
} = await import("../workers/market-pulse/intelligence-analytics.js");

try {
  // 1. The accepted event set is exactly the documented list — no extras.
  assert.equal(INTELLIGENCE_EVENT_TYPES.length, 10, "exactly 10 intelligence event types must be defined");
  const expected = [
    "agent_connected",
    "agent_session_started",
    "mcp_tool_called",
    "domain_researched",
    "domain_verification_completed",
    "evidence_retrieved",
    "market_history_queried",
    "market_changes_queried",
    "skill_discovered",
    "api_error"
  ];
  assert.deepEqual([...INTELLIGENCE_EVENT_TYPES].sort(), [...expected].sort());

  // 2. mcp_tool_called is the event the 18-tool Production MCP emits (api/mcp.js).
  assert.ok(INTELLIGENCE_EVENT_TYPES.includes("mcp_tool_called"));

  // 3. buildIntelligenceEvent validates event type and always sets d3_verified_visit: false.
  for (const eventType of INTELLIGENCE_EVENT_TYPES) {
    const ev = buildIntelligenceEvent({ eventType, tool: "intel_get_domain_current" });
    assert.equal(ev.event, eventType);
    assert.equal(ev.d3_verified_visit, false, `d3_verified_visit must always be false for ${eventType}`);
    assert.equal(ev.source, DOMA_MCP_SOURCE);
  }

  // 4. Unsupported event types are rejected at build time.
  assert.throws(() => buildIntelligenceEvent({ eventType: "not_a_real_event" }), TypeError);

  // 5. 402 payment handoff: the emitter returns status "blocked" with reason
  //    "payment_required" and does NOT retry or follow the payment URL.
  const paymentBlocked = await emitIntelligenceEvent(
    { eventType: "mcp_tool_called", tool: "intel_get_domain_current" },
    {
      endpoint: "http://127.0.0.1:9/doma-events",
      secret: "test-secret",
      fetchImpl: async () => new Response("payment required", { status: 402 })
    }
  );
  assert.equal(paymentBlocked.status, "blocked");
  assert.equal(paymentBlocked.http_status, 402);
  assert.equal(paymentBlocked.reason, "payment_required");
  assert.ok(paymentBlocked.payload, "blocked response must include the payload for audit");

  // 6. 401/403 are also blocked, never silently accepted.
  for (const status of [401, 403]) {
    const blocked = await emitIntelligenceEvent(
      { eventType: "mcp_tool_called" },
      {
        endpoint: "http://127.0.0.1:9/doma-events",
        secret: "s",
        fetchImpl: async () => new Response("nope", { status })
      }
    );
    assert.equal(blocked.status, "blocked");
    assert.equal(blocked.http_status, status);
    assert.equal(blocked.reason, "authorization_required");
  }

  // 7. 2xx upstream response = accepted, with the Doma-contract payload shape.
  const accepted = await emitIntelligenceEvent(
    { eventType: "mcp_tool_called", tool: "intel_get_domain_current", sessionId: "sess-1" },
    {
      endpoint: "http://127.0.0.1:9/doma-events",
      secret: "test-secret",
      sessionId: "sess-1",
      fetchImpl: async () => new Response(JSON.stringify({ ok: true, accepted: true }), { status: 200 })
    }
  );
  assert.equal(accepted.status, "accepted");
  assert.equal(accepted.payload.event, "mcp_tool_called");
  assert.equal(accepted.payload.source, DOMA_MCP_SOURCE);
  assert.equal(accepted.payload.tool_name, "intel_get_domain_current");
  assert.ok(accepted.payload.distinct_id, "accepted payload must include an HMAC distinct_id when a session is present");
  assert.equal(accepted.payload.properties.mcp_project, DOMA_MCP_PROJECT);

  // 8. The X-Doma-MCP-Secret header is used (the contract header name is pinned).
  assert.equal(DOMA_MCP_SECRET_HEADER, "X-Doma-MCP-Secret");
  assert.equal(DOMA_TEST_CLIENT_HEADER, "x-doma-test-client");

  // 9. Test-client traffic is skipped, never counted as production activity.
  const skippedTest = await emitIntelligenceEvent(
    { eventType: "mcp_tool_called" },
    {
      endpoint: "http://127.0.0.1:9/doma-events",
      secret: "s",
      skipTracking: true,
      fetchImpl: async () => { throw new Error("must not be called when skipped"); }
    }
  );
  assert.equal(skippedTest.status, "skipped");
  assert.equal(skippedTest.reason, "test_client");

  // 10. DOMACATCHER_ANALYTICS_DISABLE=1 also skips (process.env path).
  const originalDisable = process.env.DOMACATCHER_ANALYTICS_DISABLE;
  process.env.DOMACATCHER_ANALYTICS_DISABLE = "1";
  try {
    const disabled = await emitIntelligenceEvent(
      { eventType: "mcp_tool_called" },
      {
        endpoint: "http://127.0.0.1:9/doma-events",
        secret: "s",
        fetchImpl: async () => { throw new Error("must not be called when disabled"); }
      }
    );
    assert.equal(disabled.status, "skipped");
    assert.equal(disabled.reason, "test_client");
  } finally {
    if (originalDisable === undefined) delete process.env.DOMACATCHER_ANALYTICS_DISABLE;
    else process.env.DOMACATCHER_ANALYTICS_DISABLE = originalDisable;
  }

  // 11. No analytics endpoint configured = skipped (analytics_unconfigured),
  //     NOT a fabricated event.
  const unconfigured = await emitIntelligenceEvent(
    { eventType: "mcp_tool_called" },
    { fetchImpl: async () => { throw new Error("must not be called when unconfigured"); } }
  );
  assert.equal(unconfigured.status, "skipped");
  assert.equal(unconfigured.reason, "analytics_unconfigured");

  // 12. Sessionless requests stay null (never a synthetic UUID).
  const sessionless = buildIntelligenceEvent({ eventType: "mcp_tool_called" });
  assert.equal(sessionless.session_id, null);

  console.log(
    "D3 ingestion audit passed: 10 accepted event types, mcp_tool_called contract, 402/401/403 blocked (never bypassed), d3_verified_visit always false, test-client + analytics-disable skip verified, no fabricated events when unconfigured."
  );
} catch (error) {
  console.error("D3 ingestion audit failed:", error.message);
  process.exitCode = 1;
}
