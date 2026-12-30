import assert from 'node:assert/strict';
import http from 'node:http';
import { createHmac } from 'node:crypto';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createIntelligenceMcpServer, INTELLIGENCE_TOOL_NAMES } from '../api/intelligence-mcp.js';
import intelligenceMcpHandler from '../api/intelligence-mcp.js';
import { emitIntelligenceEvent, hashDomaDistinctId, toDomaMcpPayload, DOMA_MCP_SECRET_HEADER } from '../workers/market-pulse/intelligence-analytics.js';
import { fetchAgentAnalytics, normalizeAgentAnalytics, AGENT_FEED_DEFAULT_BASE_URL, classifyIntelligenceTool } from '../workers/market-pulse/agent-analytics.js';

const SECRET = 'test-doma-secret-not-a-real-credential';
const SESSION_ID = '00000000-0000-4000-8000-000000000001';
const EXPECTED_DISTINCT_ID = createHmac('sha256', SECRET).update(SESSION_ID).digest('hex');

// ---------------------------------------------------------------------------
// 1. Local stand-in for the real Doma MCP analytics ingestion endpoint.
//    It enforces the real header contract and stores accepted events so the
//    retrieval half of the loop can be exercised end to end.
// ---------------------------------------------------------------------------
const accepted = [];
let ingestionStatus = 202;

const ingestionServer = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/doma-events') {
    const secretHeader = req.headers[DOMA_MCP_SECRET_HEADER.toLowerCase()];
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      if (secretHeader !== SECRET) {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'invalid_secret' }));
        return;
      }
      let payload = null;
      try { payload = JSON.parse(body); } catch { payload = null; }
      if (!payload || typeof payload.event !== 'string') {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'invalid_payload' }));
        return;
      }
      if (ingestionStatus !== 202) {
        res.writeHead(ingestionStatus, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: ingestionStatus === 402 ? 'payment_required' : 'rejected' }));
        return;
      }
      accepted.push({ ...payload, received_at: new Date().toISOString() });
      res.writeHead(202, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, accepted: true }));
    });
    return;
  }

  // Retrieval half: same shape as the DOMA CATCHER Agent Activity Feed.
  const url = new URL(req.url, 'http://localhost');
  const days = Math.max(1, Math.min(90, Number.parseInt(url.searchParams.get('days') || '30', 10) || 30));
  const cutoff = new Date(Date.now() - days * 86400000).toISOString();
  const recent = accepted.filter((event) => event.received_at >= cutoff);
  const json = (data, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  if (url.pathname === '/overview') {
    const sessions = new Set(recent.filter((e) => e.distinct_id).map((e) => e.distinct_id));
    return json({
      ok: true,
      windowDays: days,
      observed: {
        mcpToolCalls: recent.length,
        identifiedMcpSessions: sessions.size,
        mcpCallsWithoutSessionId: recent.filter((e) => !e.distinct_id).length,
        browserApiActions: 0,
        aggregatePageViews: 0
      },
      returnSignals: {
        mcpSessionsObserved: sessions.size,
        mcpSessionsSeenOnMultipleUtcDays: 0,
        stableClientIdsObserved: 0,
        stableClientIdsSeenOnMultipleUtcDays: 0
      },
      d3VerifiedVisits: {
        available: true,
        value: { verifiedVisits: 3, verifiedAgents: 2, verifiedSessions: 1 },
        reason: 'Doma/D3 verified visits recorded by the D3 DNA edge Worker on pass decisions.'
      }
    });
  }
  if (url.pathname === '/daily') {
    const byDay = new Map();
    for (const event of recent) {
      const day = event.received_at.slice(0, 10);
      const row = byDay.get(day) || { day, mcpToolCalls: 0, identifiedMcpSessions: 0, stableClientIds: 0, browserApiActions: 0, aggregatePageViews: 0 };
      row.mcpToolCalls += 1;
      byDay.set(day, row);
    }
    return json({ ok: true, windowDays: days, daily: [...byDay.values()].sort((a, b) => b.day.localeCompare(a.day)) });
  }
  if (url.pathname === '/tools') {
    const byTool = new Map();
    for (const event of recent) {
      const name = event.tool_name || 'unknown';
      const row = byTool.get(name) || { tool_name: name, calls: 0, identified_sessions: 0, stable_client_ids: 0, last_called_at: null };
      row.calls += 1;
      row.last_called_at = event.received_at;
      byTool.set(name, row);
    }
    return json({ ok: true, windowDays: days, tools: [...byTool.values()].sort((a, b) => b.calls - a.calls) });
  }
  if (url.pathname === '/retention') {
    const sessions = new Set(recent.filter((e) => e.distinct_id).map((e) => e.distinct_id));
    return json({ ok: true, windowDays: days, mcpSessionsObserved: sessions.size, mcpSessionsSeenOnMultipleUtcDays: 0, stableClientIdsObserved: 0, stableClientIdsSeenOnMultipleUtcDays: 0, daily: [] });
  }
  if (url.pathname === '/activity') {
    return json({ ok: true, activity: recent.slice(-20).reverse().map((e) => ({ event_name: e.event, source: e.source, tool_name: e.tool_name, page: e.properties?.page || null, created_at: e.received_at })) });
  }
  if (url.pathname === '/d3-verified') {
    return json({
      ok: true,
      host: 'www.crytoedge.xyz',
      windows: {
        '24h': { window: '24h', totalRequests: 287, agentRequests: 287, uniqueAgents: 12, verifiedRequests: 287, nameOnlyRequests: 5, impersonatorRequests: 1, noNameRequests: 10, previous: null },
        '7d': { window: '7d', totalRequests: 907, agentRequests: 907, uniqueAgents: 25, verifiedRequests: 907, nameOnlyRequests: 12, impersonatorRequests: 2, noNameRequests: 20, previous: null },
        '30d': { window: '30d', totalRequests: 1500, agentRequests: 1500, uniqueAgents: 40, verifiedRequests: 1500, nameOnlyRequests: 20, impersonatorRequests: 3, noNameRequests: 30, previous: null }
      },
      daily: [
        { day: '2026-12-28', verifiedRequests: 45, agentRequests: 50, requests: 60 },
        { day: '2026-12-27', verifiedRequests: 38, agentRequests: 42, requests: 50 }
      ],
      lastVerifiedRequest: { time: '2026-12-28T10:15:02Z', agent: 'gptbot', path: '/api/mcp', kind: 'machine', trust: 'verified', evidence: 'signature', outcome: 'let_in', action: 'pass' },
      measurement: 'Verified requests are D3 own classification.'
    });
  }
  json({ ok: false, error: 'Not found' }, 404);
});

// ---------------------------------------------------------------------------
// 2. Local stand-in for the Intelligence Ledger HTTP routes the tools call.
// ---------------------------------------------------------------------------
const ledgerServer = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const json = (data, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  if (url.pathname === '/api/domain-ledger/research') {
    return json({
      status: 'ok',
      data: {
        snapshot: {
          dns: { queriedAt: '2026-01-01T12:00:00Z', recordSets: [{ type: 'NS', records: [{ data: 'ns1.example.com' }] }] },
          rdap: { queriedAt: '2026-01-01T12:05:00Z', nameservers: ['ns1.example.com'] }
        },
        securityAudit: null
      },
      evidence: [{ id: 'obs_' + 'a'.repeat(40) }]
    });
  }
  if (url.pathname === '/api/domain-ledger/history') return json({ status: 'no_baseline', domain: 'example.com', snapshots: [], next_cursor: null });
  if (url.pathname === '/api/domain-ledger/changes') return json({ status: 'no_baseline', domain: 'example.com', events: [], next_cursor: null });
  if (url.pathname === '/api/domain-ledger/evidence') return json({ status: 'ok', evidence: { id: url.searchParams.get('id'), source: 'dns', facet: 'dns:NS' } });
  if (url.pathname === '/api/domain-ledger/market/history') return json({ status: 'ok', network: 'mainnet', observations: [], next_cursor: null });
  if (url.pathname === '/api/domain-ledger/market/changes') return json({ status: 'ok', network: 'mainnet', events: [], next_cursor: null });
  if (url.pathname === '/api/domain-ledger/market') return json({ status: 'ok', network: 'mainnet', metrics: {} });
  json({ status: 'error', error: { code: 'not_found', message: 'Unknown ledger route' } }, 404);
});

await new Promise((resolve) => ingestionServer.listen(0, '127.0.0.1', resolve));
await new Promise((resolve) => ledgerServer.listen(0, '127.0.0.1', resolve));
const ingestionPort = ingestionServer.address().port;
const ledgerPort = ledgerServer.address().port;
const ingestionUrl = `http://127.0.0.1:${ingestionPort}/doma-events`;
const ledgerOrigin = `http://127.0.0.1:${ledgerPort}`;

// ---------------------------------------------------------------------------
// 3. Real MCP server over real HTTP, wired to the real Doma ingestion contract.
// ---------------------------------------------------------------------------
const nodeHandler = toNodeHandler(createMcpHandler(() => createIntelligenceMcpServer({
  origin: ledgerOrigin,
  analyticsEndpoint: ingestionUrl,
  analyticsSecret: SECRET,
  sessionId: SESSION_ID,
  userAgent: 'agent-analytics-integration-test',
  protocolVersion: '2025-03-26'
})));
const mcpServer = http.createServer((req, res) => nodeHandler(req, res));
await new Promise((resolve) => mcpServer.listen(0, '127.0.0.1', resolve));
const mcpUrl = `http://127.0.0.1:${mcpServer.address().port}/api/intelligence-mcp`;

async function rpc(method, params = {}, id = 1) {
  const res = await fetch(mcpUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-03-26'
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params })
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text}`);
  if (text.trim().startsWith('event:') || text.trim().startsWith('data:')) {
    const dataLine = text.split('\n').find((line) => line.startsWith('data:'));
    return JSON.parse(dataLine.slice(5).trim());
  }
  return JSON.parse(text);
}

const CALLS = [
  ['intel_get_domain_current', { domain: 'example.com' }],
  ['intel_get_domain_history', { domain: 'example.com', limit: 5 }],
  ['intel_get_domain_changes', { domain: 'example.com', since: '2026-01-01T00:00:00Z' }],
  ['intel_verify_domain', { domain: 'example.com' }],
  ['intel_get_evidence', { id: 'obs_' + 'a'.repeat(40) }],
  ['intel_research_domain', { domain: 'example.com', store: false }],
  ['intel_get_market_current', { network: 'mainnet' }],
  ['intel_get_market_history', { network: 'mainnet', limit: 5 }],
  ['intel_get_market_changes', { network: 'mainnet', limit: 5 }]
];

try {
  const init = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'analytics-e2e', version: '1.0.0' } });
  assert.ok(init.result?.serverInfo, 'initialize must return serverInfo');

  for (const [tool, args] of CALLS) {
    const response = await rpc('tools/call', { name: tool, arguments: args }, 2);
    assert.equal(response.error, undefined, `${tool} must not return a JSON-RPC error`);
    assert.notEqual(response.result?.isError, true, `${tool} must not report a tool error`);
  }

  // 4. Every real tool call must have produced a Doma-contract event that D3 accepted.
  assert.equal(accepted.length, CALLS.length, 'all nine tool calls must emit exactly one accepted event');
  const byTool = new Map(accepted.map((event) => [event.tool_name, event]));
  for (const [tool] of CALLS) {
    const event = byTool.get(tool);
    assert.ok(event, `${tool} event must be recorded`);
    assert.equal(event.source, 'mcp');
    assert.equal(event.event, 'mcp_tool_called');
    assert.equal(event.distinct_id, EXPECTED_DISTINCT_ID, `${tool} must use the HMAC session distinct_id`);
    assert.equal(event.properties?.mcp_project, 'doma-catcher');
    assert.equal(event.properties?.session_attributed, true);
    assert.equal(typeof event.properties?.latency_ms, 'number');
    assert.equal(event.properties?.ok, true);
    assert.equal(event.properties?.user_agent, 'agent-analytics-integration-test');
  }

  // 5. Retrieval: the same events must be readable from the analytics feed.
  const analytics = await fetchAgentAnalytics({ baseUrl: `http://127.0.0.1:${ingestionPort}`, days: 1 });
  assert.equal(analytics.ok, true, 'analytics retrieval must succeed');
  assert.equal(analytics.observed.mcpToolCalls, CALLS.length);
  assert.equal(analytics.agentSessions.value, 1, 'one distinct MCP session must be retrievable');
  assert.equal(analytics.uniqueAgents.value, 0, 'stable client IDs are only counted when X-Doma-Agent-Id is supplied');
  assert.equal(analytics.toolUsage.intelligenceToolCalls, CALLS.length);
  assert.equal(analytics.toolUsage.byCategory.domain_research, 2);
  assert.equal(analytics.toolUsage.byCategory.verification, 1);
  assert.equal(analytics.toolUsage.byCategory.evidence, 3);
  assert.equal(analytics.toolUsage.byCategory.market, 3);
  assert.equal(analytics.daily.length >= 1, true);
  assert.equal(analytics.d3VerifiedVisits.available, true, 'D3 verified visits must be surfaced when the feed reports them');
  assert.equal(analytics.d3VerifiedVisits.value.verifiedVisits, 3, 'verified visit count must be passed through');
  assert.equal(analytics.d3VerifiedVisits.value.verifiedAgents, 2, 'verified agent count must be passed through');
  assert.ok(analytics.d3Verified, 'D3 Reporting API stats must be surfaced');
  assert.equal(analytics.d3Verified.available, true, 'D3 verified stats must be available');
  assert.equal(analytics.d3Verified.source, 'd3-reporting-api', 'D3 stats must be labelled by source');
  assert.equal(analytics.d3Verified.windows['24h'].verifiedRequests, 287, '24h verified requests must be passed through');
  assert.equal(analytics.d3Verified.windows['7d'].verifiedRequests, 907, '7d verified requests must be passed through');
  assert.equal(analytics.d3Verified.windows['30d'].verifiedRequests, 1500, '30d verified requests must be passed through');
  assert.equal(analytics.d3Verified.windows['30d'].uniqueAgents, 40, 'unique verified agents must be passed through');
  assert.ok(Array.isArray(analytics.d3Verified.daily) && analytics.d3Verified.daily.length === 2, 'D3 daily breakdown must be passed through');
  assert.equal(analytics.d3Verified.lastVerifiedRequest.agent, 'gptbot', 'last verified request agent must be passed through');
  assert.match(analytics.unavailable.latency, /does not expose/);
  assert.match(analytics.unavailable.failures, /does not expose/);
  assert.equal(analytics.activity.length, CALLS.length);

  // 6. The real exported request handler must read the authorized Doma
  //    configuration from the environment and must exclude test-client traffic.
  process.env.DOMA_ANALYTICS_URL = ingestionUrl;
  process.env.DOMA_ANALYTICS_SECRET = SECRET;
  process.env.INTELLIGENCE_ORIGIN = ledgerOrigin;
  const realServer = http.createServer((req, res) => intelligenceMcpHandler(req, res));
  await new Promise((resolve) => realServer.listen(0, '127.0.0.1', resolve));
  const realUrl = `http://127.0.0.1:${realServer.address().port}/api/intelligence-mcp`;

  const beforeSkip = accepted.length;
  const skipRes = await fetch(realUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'x-doma-test-client': '1'
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'intel_get_market_current', arguments: { network: 'mainnet' } } })
  });
  const skipText = await skipRes.text();
  assert.equal(skipRes.ok, true, 'test-client MCP call must still succeed');
  assert.ok(skipText.length > 0);
  assert.equal(accepted.length, beforeSkip, 'test-client traffic must not be counted as production agent activity');

  // An ordinary session through the real handler must reach Doma with the
  // HMAC-derived distinct_id for the real MCP-Session-Id header.
  const beforeReal = accepted.length;
  const realRes = await fetch(realUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-session-id': SESSION_ID
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'intel_get_market_current', arguments: { network: 'mainnet' } } })
  });
  assert.equal(realRes.ok, true);
  assert.equal(accepted.length, beforeReal + 1, 'an ordinary session call must be emitted');
  const realEvent = accepted[accepted.length - 1];
  assert.equal(realEvent.tool_name, 'intel_get_market_current');
  assert.equal(realEvent.distinct_id, EXPECTED_DISTINCT_ID);
  await new Promise((resolve) => realServer.close(resolve));
  delete process.env.DOMA_ANALYTICS_URL;
  delete process.env.DOMA_ANALYTICS_SECRET;
  delete process.env.INTELLIGENCE_ORIGIN;

  // 7. HTTP 402 must be reported as blocked and must never be faked as accepted.
  ingestionStatus = 402;
  const beforeBlocked = accepted.length;
  const blocked = await emitIntelligenceEvent(
    { eventType: 'mcp_tool_called', tool: 'intel_verify_domain', ok: true },
    { endpoint: ingestionUrl, secret: SECRET, sessionId: SESSION_ID, fetchImpl: fetch }
  );
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.http_status, 402);
  assert.equal(blocked.reason, 'payment_required');
  assert.equal(accepted.length, beforeBlocked, 'a 402 must never be recorded as accepted');
  ingestionStatus = 202;

  // 8. Unconfigured emitter must skip honestly.
  const skipped = await emitIntelligenceEvent({ eventType: 'mcp_tool_called', tool: 'intel_get_market_current' }, {});
  assert.equal(skipped.status, 'skipped');
  assert.equal(skipped.reason, 'analytics_unconfigured');

  // 9. Retrieval module contract checks.
  assert.equal(AGENT_FEED_DEFAULT_BASE_URL, 'https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev');
  assert.equal(classifyIntelligenceTool('intel_verify_domain'), 'verification');
  assert.equal(classifyIntelligenceTool('intel_get_market_history'), 'market');
  assert.equal(classifyIntelligenceTool('unknown_tool'), 'other');
  assert.equal(INTELLIGENCE_TOOL_NAMES.length, 9);
  assert.equal(hashDomaDistinctId(null, SECRET), null, 'a sessionless request must never get a synthetic distinct_id');
  assert.equal(hashDomaDistinctId(SESSION_ID, null), null);
  const payload = toDomaMcpPayload({ event: 'mcp_tool_called', tool: 'intel_get_evidence', network: 'mainnet', ok: true, latency_ms: 12 }, { sessionId: SESSION_ID, secret: SECRET });
  assert.equal(payload.tool_name, 'intel_get_evidence');
  assert.equal(payload.distinct_id, EXPECTED_DISTINCT_ID);
  assert.equal(payload.source, 'mcp');
  const unavailableModel = normalizeAgentAnalytics({ ok: false });
  assert.equal(unavailableModel.ok, false);
  assert.equal(unavailableModel.observed, null);

  console.log('Agent analytics end-to-end test passed: 9 real MCP calls -> accepted Doma events -> retrievable statistics, with test-client exclusion and HTTP 402 blocking verified.');
} finally {
  mcpServer.close();
  ledgerServer.close();
  ingestionServer.close();
}
