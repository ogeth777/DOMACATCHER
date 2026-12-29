import assert from 'node:assert/strict';
import {
  INTELLIGENCE_EVENT_TYPES,
  buildIntelligenceEvent,
  emitIntelligenceEvent
} from '../workers/market-pulse/intelligence-analytics.js';

assert.ok(INTELLIGENCE_EVENT_TYPES.includes('mcp_tool_called'));
assert.ok(INTELLIGENCE_EVENT_TYPES.includes('domain_researched'));
assert.ok(INTELLIGENCE_EVENT_TYPES.includes('domain_verification_completed'));
assert.ok(INTELLIGENCE_EVENT_TYPES.includes('evidence_retrieved'));
assert.ok(INTELLIGENCE_EVENT_TYPES.includes('market_history_queried'));
assert.ok(INTELLIGENCE_EVENT_TYPES.includes('market_changes_queried'));
assert.ok(INTELLIGENCE_EVENT_TYPES.includes('api_error'));

// Valid event builds cleanly and never self-asserts D3 visit verification
const ev = buildIntelligenceEvent({
  eventType: 'mcp_tool_called',
  tool: 'intel_verify_domain',
  network: 'MAINNET',
  latencyMs: 42.7,
  ok: true,
  sessionId: 'sess_123',
  timestamp: '2026-01-01T12:00:00Z'
});
assert.equal(ev.event, 'mcp_tool_called');
assert.equal(ev.tool, 'intel_verify_domain');
assert.equal(ev.network, 'mainnet');
assert.equal(ev.latency_ms, 43);
assert.equal(ev.ok, true);
assert.equal(ev.d3_verified_visit, false);

// Invalid event type rejected
assert.throws(() => buildIntelligenceEvent({ eventType: 'fake_event' }), TypeError);

// Unconfigured endpoint returns skipped honestly
const skipped = await emitIntelligenceEvent({ eventType: 'mcp_tool_called', tool: 'intel_get_domain_history' });
assert.equal(skipped.status, 'skipped');
assert.equal(skipped.reason, 'analytics_unconfigured');

// HTTP 402 must NEVER be bypassed or faked as accepted
const blocked402 = await emitIntelligenceEvent(
  { eventType: 'mcp_tool_called', tool: 'intel_verify_domain', ok: true },
  { endpoint: 'https://d3.example/events', fetchImpl: async () => ({ status: 402, ok: false }) }
);
assert.equal(blocked402.status, 'blocked');
assert.equal(blocked402.reason, 'payment_required');

// HTTP 401/403 must return blocked honestly
const blocked403 = await emitIntelligenceEvent(
  { eventType: 'mcp_tool_called', tool: 'intel_verify_domain', ok: true },
  { endpoint: 'https://d3.example/events', fetchImpl: async () => ({ status: 403, ok: false }) }
);
assert.equal(blocked403.status, 'blocked');
assert.equal(blocked403.reason, 'authorization_required');

// 202 accepted
const accepted = await emitIntelligenceEvent(
  { eventType: 'domain_researched', tool: 'intel_research_domain', ok: true },
  { endpoint: 'https://d3.example/events', fetchImpl: async () => ({ status: 202, ok: true }) }
);
assert.equal(accepted.status, 'accepted');

// Network error handled safely
const failed = await emitIntelligenceEvent(
  { eventType: 'api_error', errorCode: 'timeout', ok: false },
  { endpoint: 'https://d3.example/events', fetchImpl: async () => { throw new Error('ECONNRESET'); } }
);
assert.equal(failed.status, 'failed');

// Verify createIntelligenceToolHandlers emits events for real tool calls (success & error)
import { createIntelligenceToolHandlers } from '../workers/market-pulse/intelligence-tools.js';

const captured = [];
const wiredHandlers = createIntelligenceToolHandlers({
  origin: 'https://mock.test',
  fetchJson: async () => ({ ok: true, status: 200, body: { status: 'ok', network: 'mainnet', metrics: {} } }),
  analyticsEndpoint: 'https://d3.example/events',
  analyticsFetch: async () => ({ status: 402, ok: false }),
  onEvent: (payload) => { captured.push(payload); }
});

const okRes = await wiredHandlers.intel_get_market_current({ network: 'mainnet' });
assert.equal(okRes.isError, false);
const errRes = await wiredHandlers.intel_get_market_current({ network: 'devnet' });
assert.equal(errRes.isError, true);

assert.equal(captured.length, 2);
assert.equal(captured[0].tool, 'intel_get_market_current');
assert.equal(captured[0].network, 'mainnet');
assert.equal(captured[0].ok, true);
assert.equal(captured[0].errorCode, null);
assert.equal(captured[1].tool, 'intel_get_market_current');
assert.equal(captured[1].ok, false);
assert.equal(captured[1].errorCode, 'invalid_network');

console.log('Intelligence D3 analytics emitter tests passed.');
