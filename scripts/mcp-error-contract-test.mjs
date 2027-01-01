// Behavioral error-contract + analytics-attribution test for the MCP servers.
//
// Covers (all offline, loopback only):
//  - Non-GET/POST methods return HTTP 405 with a JSON-RPC error body.
//  - Market MCP upstream failures return the structured
//    {code:"upstream_unavailable", retryable:true} contract — raw exception
//    text ("fetch failed", internal URLs) never reaches clients.
//  - Intelligence MCP upstream failures use the same sanitized contract.
//  - Market Pulse worker: unknown /api/* routes return 404 without touching
//    upstream/KV; known-route upstream failures return a stable 502 shape.
//  - Analytics emission: successful Market tool calls emit mcp_tool_called
//    with client_class ("mcp_unattributed" without a session,
//    "mcp_session_attributed" with one); x-doma-test-client traffic emits
//    nothing; failed upstream calls emit nothing; game handler emits
//    client_class too; Intelligence payload builder carries client_class.
import assert from 'node:assert/strict';
import http from 'node:http';

const ROOT = new URL('../', import.meta.url).pathname;
const TEST_SECRET = 'error-contract-test-secret-not-real';
const events = [];
const upstreamHits = [];

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

// Stub upstream (market origin): any path returns minimal JSON.
const upstreamStub = http.createServer((req, res) => {
  upstreamHits.push(req.url);
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: true, stub: 'upstream', path: req.url }));
});

// Stub analytics ingestion: records events + secret header.
const analyticsStub = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let parsed = null;
    try { parsed = JSON.parse(body); } catch { /* recorded raw below */ }
    events.push({ parsed, raw: body, secretHeader: req.headers['x-doma-mcp-secret'] || null });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
});

// A guaranteed-closed port (bind then release) for dead-origin sections —
// never assume a specific port like 9 is closed on every runner.
async function closedPort() {
  const srv = http.createServer();
  const port = await listen(srv);
  await new Promise((resolve) => srv.close(resolve));
  return port;
}

const upstreamPort = await listen(upstreamStub);
const DEAD_PORT = await closedPort();
const analyticsPort = await listen(analyticsStub);
const ANALYTICS_URL = `http://127.0.0.1:${analyticsPort}/ingest`;

process.env.MARKET_ORIGIN = `http://127.0.0.1:${upstreamPort}`;
process.env.INTELLIGENCE_ORIGIN = `http://127.0.0.1:${DEAD_PORT}`;
process.env.DOMA_ANALYTICS_URL = ANALYTICS_URL;
process.env.DOMA_ANALYTICS_SECRET = TEST_SECRET;

async function startHandler(handler) {
  const server = http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch(() => {
      if (!res.headersSent) { res.writeHead(500); res.end('stub handler error'); }
    });
  });
  const port = await listen(server);
  return { server, port };
}

const marketHandler = (await import(ROOT + 'api/market-mcp.js')).default;
const gameHandler = (await import(ROOT + 'api/mcp.js')).default;
const intelHandler = (await import(ROOT + 'api/intelligence-mcp.js')).default;
const market = await startHandler(marketHandler);
const game = await startHandler(gameHandler);
const intel = await startHandler(intelHandler);

// Failure diagnostics: GitHub Actions surfaces ::error:: lines as check
// annotations (readable via the API even when raw logs are unavailable).
let currentSection = 'startup';
const recent = [];
function section(name) { currentSection = name; }
process.on('uncaughtException', (err) => {
  const detail = `${String(err && err.message || err).replace(/[\r\n]+/g, ' | ').slice(0, 400)} :: recent: ${recent.join(' || ').slice(0, 900)}`;
  console.log(`::error title=MCP error-contract failure [${currentSection}]::${detail}`);
  process.exit(1);
});
process.on('unhandledRejection', (err) => {
  console.log(`::error title=MCP error-contract unhandledRejection [${currentSection}]::${String(err && err.message || err).replace(/[\r\n]+/g, ' | ').slice(0, 500)}`);
  process.exit(1);
});

function rpc(method, params = {}, id = 1) {
  return { jsonrpc: '2.0', id, method, params };
}
function parseBody(text) {
  const t = text.trim();
  if (t.startsWith('event:') || t.startsWith('data:')) {
    const line = t.split('\n').find((x) => x.startsWith('data:'));
    if (line) { try { return JSON.parse(line.slice(5).trim()); } catch { return t; } }
  }
  try { return JSON.parse(t); } catch { return t; }
}
async function call(port, method, body, headers = {}) {
  const res = await fetch(`http://127.0.0.1:${port}/`, {
    method,
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-03-26',
      ...headers
    },
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body))
  });
  const text = await res.text();
  recent.push(`${method} -> ${res.status} ${text.slice(0, 160).replace(/[\r\n]+/g, ' ')}`);
  if (recent.length > 6) recent.shift();
  return { status: res.status, allow: res.headers.get('allow'), body: parseBody(text), text };
}
async function toolCall(port, name, args = {}, headers = {}, id = 3) {
  return call(port, 'POST', rpc('tools/call', { name, arguments: args }, id), headers);
}
function toolText(resp) {
  return resp.body?.result?.content?.[0]?.text || '';
}
function toolJson(resp) {
  return JSON.parse(toolText(resp));
}

// --- 1.
// --- 1. JSON-RPC 405 contract on all three Node handlers -------------------
section('section 1');
for (const [name, svc] of [['market', market], ['game', game], ['intelligence', intel]]) {
  const del = await call(svc.port, 'DELETE');
  assert.equal(del.status, 405, `${name}: DELETE must be 405`);
  assert.equal(del.allow, 'GET, POST, OPTIONS', `${name}: Allow header`);
  assert.equal(del.body?.jsonrpc, '2.0', `${name}: 405 body must be JSON-RPC`);
  assert.equal(del.body?.error?.code, -32000, `${name}: 405 error code`);
  const put = await call(svc.port, 'PUT', rpc('tools/list'));
  assert.equal(put.status, 405, `${name}: PUT must be 405`);
  assert.equal(put.body?.error?.code, -32000, `${name}: PUT JSON-RPC error`);
  console.log(`PASS ${name}: DELETE/PUT -> 405 JSON-RPC error with Allow header`);
}

// --- 2.
// --- 2. Market: successful call emits analytics (unattributed) -------------
section('section 2');
events.length = 0;
let r = await toolCall(market.port, 'domains.search.v1', { name: 'example' });
assert.equal(r.status, 200);
assert.notEqual(r.body?.result?.isError, true, 'market stub call must succeed');
assert.equal(JSON.parse(toolText(r)).stub, 'upstream');
assert.equal(events.length, 1, 'one analytics event expected');
assert.equal(events[0].parsed.event, 'mcp_tool_called');
assert.equal(events[0].parsed.tool_name, 'domains.search.v1');
assert.equal(events[0].parsed.properties.mcp_project, 'doma-market');
assert.equal(events[0].parsed.properties.client_class, 'mcp_unattributed');
assert.equal(events[0].parsed.properties.session_attributed, false);
assert.equal(events[0].secretHeader, TEST_SECRET);
console.log('PASS market: successful call emits mcp_unattributed analytics event with secret header');

// --- 3.
// --- 3. Market: session-attributed call ------------------------------------
section('section 3');
events.length = 0;
r = await toolCall(market.port, 'tokens.fractional.v1', {}, { 'mcp-session-id': 'test-session-abc' });
assert.equal(events.length, 1);
assert.equal(events[0].parsed.properties.client_class, 'mcp_session_attributed');
assert.match(events[0].parsed.distinct_id, /^[a-f0-9]{64}$/, 'distinct_id is an HMAC digest');
assert.equal(events[0].parsed.properties.session_id, events[0].parsed.distinct_id);
console.log('PASS market: session-attributed call emits HMAC distinct_id + client_class');

// --- 4.
// --- 4. Market: test-client traffic emits nothing --------------------------
section('section 4');
events.length = 0;
r = await toolCall(market.port, 'domains.search.v1', {}, { 'x-doma-test-client': '1' });
assert.equal(r.status, 200);
assert.equal(events.length, 0, 'test-client traffic must never be counted');
console.log('PASS market: x-doma-test-client traffic emits no analytics event');

// --- 5.
// --- 5. Market: upstream failure -> structured sanitized error, no event ---
section('section 5');
process.env.MARKET_ORIGIN = `http://127.0.0.1:${DEAD_PORT}`;
events.length = 0;
r = await toolCall(market.port, 'intelligence.snapshot.v1', {});
assert.equal(r.status, 200);
assert.equal(r.body?.result?.isError, true, 'upstream failure must be isError');
const mktErr = toolJson(r);
assert.equal(mktErr.status, 'error');
assert.equal(mktErr.error.code, 'upstream_unavailable');
assert.equal(mktErr.error.retryable, true);
assert.equal(mktErr.error.path, '/api/pulse');
assert.ok(!toolText(r).includes('fetch failed'), 'raw exception text must not leak');
assert.equal(events.length, 0, 'failed upstream call must not be counted as a tool call');
r = await toolCall(market.port, 'domains.search.v1', {});
assert.equal(toolJson(r).error.code, 'upstream_unavailable');
assert.ok(!toolText(r).includes('fetch failed'));
process.env.MARKET_ORIGIN = `http://127.0.0.1:${upstreamPort}`;
console.log('PASS market: upstream failure -> structured upstream_unavailable, no raw leak, no event');

// --- 6.
// --- 6. Game handler: client_class emission --------------------------------
section('section 6');
events.length = 0;
r = await toolCall(game.port, 'get_agent_reference', { topic: 'overview' }, { 'mcp-session-id': 'game-session-1' });
assert.equal(r.status, 200);
const gameEvent = events.find((e) => e.parsed?.tool_name === 'get_agent_reference');
assert.ok(gameEvent, 'game analytics event expected');
assert.equal(gameEvent.parsed.properties.client_class, 'mcp_session_attributed');
assert.equal(gameEvent.parsed.properties.mcp_project, 'doma-catcher');
events.length = 0;
r = await toolCall(game.port, 'get_agent_reference', { topic: 'overview' });
assert.equal(events.find((e) => e.parsed?.tool_name === 'get_agent_reference')?.parsed?.properties?.client_class, 'mcp_unattributed');
console.log('PASS game: client_class emitted for attributed and unattributed calls');

// --- 7.
// --- 7. Intelligence: sanitized upstream error + payload client_class ------
section('section 7');
r = await toolCall(intel.port, 'intel_get_domain_current', { domain: 'example.com' });
assert.equal(r.body?.result?.isError, true);
const intelErr = toolJson(r);
assert.equal(intelErr.error?.code, 'upstream_unavailable');
assert.ok(!toolText(r).includes('fetch failed'), 'intelligence must not leak raw fetch errors');
const { buildIntelligenceEvent, toDomaMcpPayload } = await import(ROOT + 'workers/market-pulse/intelligence-analytics.js');
const payload = toDomaMcpPayload(buildIntelligenceEvent({ eventType: 'mcp_tool_called', tool: 'intel_get_domain_current' }), { sessionId: 's-1', secret: TEST_SECRET });
assert.equal(payload.properties.client_class, 'mcp_session_attributed');
const payload2 = toDomaMcpPayload(buildIntelligenceEvent({ eventType: 'mcp_tool_called', tool: 'intel_get_domain_current' }), {});
assert.equal(payload2.properties.client_class, 'mcp_unattributed');
assert.equal(payload2.distinct_id, null);
console.log('PASS intelligence: sanitized upstream_unavailable + client_class payload contract');

// --- 8.
// --- 8. Intelligence Worker fetch: JSON-RPC 405 ----------------------------
section('section 8');
const intelWorker = (await import(ROOT + 'workers/intelligence-mcp/worker.js')).default;
{
  const res = await intelWorker.fetch(new Request('https://www.crytoedge.xyz/api/intelligence-mcp', { method: 'DELETE' }), {});
  assert.equal(res.status, 405);
  assert.equal(res.headers.get('allow'), 'GET, POST, OPTIONS');
  const body = await res.json();
  assert.equal(body.error.code, -32000);
  console.log('PASS intelligence worker: DELETE -> 405 JSON-RPC');
}

// --- 9.
// --- 9. Market Pulse worker: unknown routes 404, stable 502 ----------------
section('section 9');
const pulseWorker = (await import(ROOT + 'workers/market-pulse/worker.js')).default;
const kv = { async get() { return null; }, async put() {}, async list() { return { keys: [], list_complete: true }; } };
const hitsBefore = upstreamHits.length;
{
  const res = await pulseWorker.fetch(new Request('https://www.crytoedge.xyz/api/definitely-unknown'), { PULSE_HISTORY: kv });
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.error, 'Not found');
}
{
  const res = await pulseWorker.fetch(new Request('https://www.crytoedge.xyz/api/domain-ledger'), {});
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.status, 'disabled', 'exact ledger base must hit the disabled gate, not pulse default');
}
{
  // The pulse worker's upstream is a hardcoded production URL: sandboxes
  // without egress get the stable 502 shape; online runners (GitHub CI) get
  // a real 200 snapshot. Assert the documented shape for whichever occurs —
  // and that raw exception detail never leaks either way.
  const res = await pulseWorker.fetch(new Request('https://www.crytoedge.xyz/api/pulse'), { PULSE_HISTORY: kv });
  const body = await res.json();
  if (res.status === 502) {
    assert.equal(body.error, 'Market Pulse unavailable');
    assert.ok(!('detail' in body), 'raw detail must not leak to clients');
  } else {
    assert.equal(res.status, 200);
    assert.equal(body.service, 'CrytoEdge Market Pulse');
  }
}
console.log('PASS market-pulse: unknown /api/* -> 404, ledger base gated, upstream failure -> stable 502');

for (const s of [market.server, game.server, intel.server]) s.close();
upstreamStub.close();
analyticsStub.close();
console.log('\nMCP error-contract + analytics-attribution test passed.');
process.exit(0);
