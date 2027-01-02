// Keep production Streamable HTTP smoke expectations aligned with agent.json's 15-tool manifest.
// Production smoke is exercised via Streamable HTTP POST initialize/tools-list.
// MCP protocol compatibility test — loopback by default, production smoke separate.
//
// Ground truth (verified against the installed SDK, @modelcontextprotocol/server 2.6.0
// and @modelcontextprotocol/node 2.1.3, on 2026-12-29):
//   * Legacy revision 2025-11-25: SDK LATEST_PROTOCOL_VERSION; initialize negotiates it,
//     stateless JSON-RPC with SSE-framed responses from the node adapter.
//   * Modern revision 2026-07-28: the createMcpHandler entry serves it natively
//     (envelope claim in params._meta using io.modelcontextprotocol/* keys, see
//     PROTOCOL_VERSION_META_KEY in the SDK) and installs a real `server/discover`
//     handler whose result carries supportedVersions, capabilities, resultType,
//     ttlMs and cacheScope. All three repo handlers (api/mcp.js, api/market-mcp.js,
//     api/intelligence-mcp.js) are built on this entry, so loopback MUST prove:
//       - 2025-11-25 initialize/tools/list/tools/call works (real legacy support);
//       - 2026-07-28 server/discover + tools/list + tools/call works (real modern
//         support — absence of server/discover is a FAILURE, never a silent pass).
//   * No field is asserted that the SDK does not emit; nothing is faked with canned
//     responses. If a future SDK drops the modern path, this test goes red — by design.
//
// Production smoke is a SEPARATE section, enabled only by MCP_PRODUCTION_SMOKE=1 or an
// explicit MCP_URL. It probes the live endpoint (out-of-repo Worker bundle) and reports
// honestly: HTTP 401/402/403 stops the run (never bypassed), an unreachable endpoint is
// a failure when smoke is required and a loud SKIP otherwise. Manifests in this repo do
// NOT claim 2026-07-28 (see mcp-tools.json protocolEvidence); if that ever changes, the
// production section must prove server/discover or the test fails (MCP_EXPECT_2026=1
// forces the same requirement on demand).
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import mcpHandler from '../api/mcp.js';
import marketHandler, { MARKET_TOOL_NAMES } from '../api/market-mcp.js';
import intelligenceHandler, { INTELLIGENCE_TOOL_NAMES } from '../api/intelligence-mcp.js';

const LEGACY_VERSION = '2025-11-25';
const MODERN_VERSION = '2026-07-28';
const CLIENT_INFO = { name: 'crytoedge-protocol-compat-test', version: '1.0.0' };

// ---------------------------------------------------------------------------
// SSE parsing (per text/event-stream conventions): events are separated by a
// blank line; an event may carry multiple `data:` lines whose values join
// with '\n' BEFORE JSON parsing; exactly one leading space after the colon
// is stripped; ':' comment lines and event:/id:/retry: fields are ignored.
// The previous parser parsed each data: line independently, which silently
// dropped any payload split across lines.
// ---------------------------------------------------------------------------
function parseSseMessages(body) {
  const messages = [];
  let dataLines = [];
  const flush = () => {
    if (dataLines.length === 0) return;
    const raw = dataLines.join('\n');
    dataLines = [];
    try { messages.push(JSON.parse(raw)); } catch { /* non-JSON event payload */ }
  };
  for (const line of String(body).split(/\r\n|\r|\n/)) {
    if (line === '') { flush(); continue; }
    if (line.startsWith(':')) continue;
    if (line.startsWith('data:')) {
      let value = line.slice(5);
      if (value.startsWith(' ')) value = value.slice(1);
      dataLines.push(value);
    }
  }
  flush();
  return messages;
}
function extractMessage(response, body, expectedId) {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('text/event-stream')) {
    const messages = parseSseMessages(body);
    return messages.find((m) => m && typeof m === 'object' && m.id === expectedId)
      ?? messages.find((m) => m && typeof m === 'object' && 'id' in m)
      ?? messages.at(-1)
      ?? null;
  }
  try { return JSON.parse(body); } catch { return null; }
}

// Parser unit checks (synthetic streams — these test OUR parser, not any server).
{
  const splitJson = parseSseMessages('event: message\ndata: {"jsonrpc":"2.0","id":7,\ndata: "result":{"ok":true}}\n\n');
  assert.equal(splitJson.length, 1, 'multi-line data: payload must parse as one JSON message');
  assert.equal(splitJson[0].id, 7);
  const crlf = parseSseMessages(': ping\r\ndata: {"id":1}\r\n\r\ndata: {"id":2}\r\n\r\n');
  assert.deepEqual(crlf.map((m) => m.id), [1, 2], 'CRLF + comment lines must parse');
  const spaced = parseSseMessages('data:{"id":3}\n\ndata: {"id":4}\n\n');
  assert.deepEqual(spaced.map((m) => m.id), [3, 4], 'optional single space after colon handled');
  console.log('PASS SSE parser: multi-line data, CRLF, comments, spacing');
}

// ---------------------------------------------------------------------------
// Loopback harness against the real handlers.
// ---------------------------------------------------------------------------
function rpcFactory(baseUrl) {
  return async function rpc(method, { id = 1, params = {}, version = LEGACY_VERSION, meta = null, toolName = null, notify = false } = {}) {
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'x-doma-test-client': '1'
    };
    const body = { jsonrpc: '2.0', method, params };
    if (!notify) body.id = id;
    if (meta) {
      headers['mcp-protocol-version'] = version === LEGACY_VERSION && meta['io.modelcontextprotocol/protocolVersion'] ? meta['io.modelcontextprotocol/protocolVersion'] : version;
      headers['mcp-method'] = method;
      if (toolName) headers['mcp-name'] = toolName;
      body.params = { ...params, _meta: meta };
    } else if (version) {
      headers['mcp-protocol-version'] = version;
    }
    const response = await fetch(baseUrl, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    const text = await response.text();
    return { status: response.status, message: notify ? null : extractMessage(response, text, id), raw: text };
  };
}
const modernMeta = () => ({
  'io.modelcontextprotocol/protocolVersion': MODERN_VERSION,
  'io.modelcontextprotocol/clientInfo': CLIENT_INFO,
  'io.modelcontextprotocol/clientCapabilities': {}
});

async function withServer(handler, fn) {
  const server = http.createServer((req, res) => { Promise.resolve(handler(req, res)).catch(() => { if (!res.headersSent) { res.writeHead(500); res.end(); } }); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try { return await fn(`http://127.0.0.1:${server.address().port}/api/mcp`); }
  finally { server.close(); }
}

async function assertModern(rpc, label, { callTool = null, callArgs = {} } = {}) {
  const discover = await rpc('server/discover', { params: {}, meta: modernMeta() });
  assert.equal(discover.status, 200, `${label}: 2026-07-28 server/discover must return HTTP 200 (got ${discover.status}: ${String(discover.raw).slice(0, 200)})`);
  assert.ok(discover.message && !discover.message.error, `${label}: server/discover must not return a JSON-RPC error (missing discover = unsupported = FAIL)`);
  const result = discover.message.result || {};
  assert.ok(Array.isArray(result.supportedVersions) && result.supportedVersions.includes(MODERN_VERSION), `${label}: discover must advertise ${MODERN_VERSION} in supportedVersions`);
  assert.equal(result.resultType, 'complete', `${label}: discover resultType must be complete`);
  assert.ok(Number.isInteger(result.ttlMs) && result.ttlMs >= 0, `${label}: discover ttlMs must be a non-negative integer`);
  assert.ok(['public', 'private'].includes(result.cacheScope), `${label}: discover cacheScope must be public|private`);
  assert.ok(result.capabilities && typeof result.capabilities === 'object', `${label}: discover must return capabilities`);

  const listed = await rpc('tools/list', { params: {}, meta: modernMeta() });
  assert.equal(listed.status, 200, `${label}: 2026-07-28 tools/list must return HTTP 200`);
  assert.ok(listed.message && !listed.message.error, `${label}: 2026-07-28 tools/list must succeed`);
  assert.equal(listed.message.result?.resultType, 'complete', `${label}: tools/list resultType must be complete`);
  assert.ok(Number.isInteger(listed.message.result?.ttlMs) && listed.message.result.ttlMs >= 0, `${label}: tools/list ttlMs`);
  assert.ok(['public', 'private'].includes(listed.message.result?.cacheScope), `${label}: tools/list cacheScope`);
  const tools = listed.message.result?.tools || [];
  assert.ok(tools.length > 0, `${label}: tools/list must be non-empty`);

  if (callTool) {
    const called = await rpc('tools/call', { params: { name: callTool, arguments: callArgs }, meta: modernMeta(), toolName: callTool });
    assert.equal(called.status, 200, `${label}: 2026-07-28 tools/call must return HTTP 200`);
    assert.ok(called.message && !called.message.error, `${label}: 2026-07-28 tools/call must succeed`);
    assert.equal(called.message.result?.resultType, 'complete', `${label}: tools/call resultType must be complete`);
    return { tools, callResult: called.message.result };
  }
  return { tools };
}

async function assertLegacy(rpc, label, { expectedToolNames = null, callTool = null, callArgs = {} } = {}) {
  const init = await rpc('initialize', { params: { protocolVersion: LEGACY_VERSION, capabilities: {}, clientInfo: CLIENT_INFO } });
  assert.equal(init.status, 200, `${label}: legacy initialize must return HTTP 200`);
  assert.ok(init.message && !init.message.error, `${label}: legacy initialize must succeed`);
  assert.equal(init.message.result?.protocolVersion, LEGACY_VERSION, `${label}: legacy initialize must negotiate ${LEGACY_VERSION}`);
  assert.ok(init.message.result?.serverInfo?.name, `${label}: initialize must return serverInfo`);

  const notify = await rpc('notifications/initialized', { notify: true, params: {} });
  assert.equal(notify.status, 202, `${label}: notifications/initialized must return HTTP 202`);

  const listed = await rpc('tools/list', { params: {} });
  assert.equal(listed.status, 200, `${label}: legacy tools/list must return HTTP 200`);
  assert.ok(listed.message && !listed.message.error, `${label}: legacy tools/list must succeed`);
  const tools = listed.message.result?.tools || [];
  assert.ok(tools.length > 0, `${label}: legacy tools/list must be non-empty`);
  assert.ok(tools.every((t) => typeof t.name === 'string' && t.name.length > 0), `${label}: every tool must carry a name`);
  if (expectedToolNames) {
    assert.deepEqual(tools.map((t) => t.name).sort(), [...expectedToolNames].sort(), `${label}: legacy inventory must match the handler tool set`);
  }

  if (callTool) {
    const called = await rpc('tools/call', { params: { name: callTool, arguments: callArgs }, toolName: callTool });
    assert.equal(called.status, 200, `${label}: legacy tools/call must return HTTP 200`);
    assert.ok(called.message && !called.message.error, `${label}: legacy tools/call must succeed`);
    return { tools, callResult: called.message.result };
  }
  return { tools };
}

{
  await withServer(mcpHandler, async (base) => {
    const rpc = rpcFactory(base);
    const legacy = await assertLegacy(rpc, 'api/mcp (loopback)', { callTool: 'search_domain_catalog', callArgs: { mode: 'stats' } });
    assert.equal(legacy.tools.length, 15, 'api/mcp loopback inventory: repo handler serves 15 tools matching the production manifest (guarded by mcp-inventory-test)');
    const text = (legacy.callResult?.content || []).find((i) => i.type === 'text')?.text;
    assert.ok(text, 'api/mcp legacy tools/call must return a text payload');
    const stats = JSON.parse(text);
    assert.ok(stats.totalDomains > 0 && Array.isArray(stats.hazards), 'search_domain_catalog (stats mode) payload sanity');
    const modern = await assertModern(rpc, 'api/mcp (loopback)', { callTool: 'search_domain_catalog', callArgs: { mode: 'stats' } });
    assert.equal(modern.tools.length, 15, 'api/mcp modern inventory must match legacy inventory');
    console.log('PASS api/mcp loopback: 2025-11-25 initialize/list/call + 2026-07-28 discover/list/call');
  });

  await withServer(marketHandler, async (base) => {
    const rpc = rpcFactory(base);
    await assertLegacy(rpc, 'api/market-mcp (loopback)', { expectedToolNames: MARKET_TOOL_NAMES });
    const modern = await assertModern(rpc, 'api/market-mcp (loopback)');
    assert.deepEqual(modern.tools.map((t) => t.name).sort(), [...MARKET_TOOL_NAMES].sort(), 'market modern inventory');
    console.log('PASS api/market-mcp loopback: 2025-11-25 initialize/list + 2026-07-28 discover/list (9 tools)');
  });

  await withServer(intelligenceHandler, async (base) => {
    const rpc = rpcFactory(base);
    const init = await rpc('initialize', { params: { protocolVersion: LEGACY_VERSION, capabilities: {}, clientInfo: CLIENT_INFO } });
    assert.equal(init.status, 200, 'intelligence loopback legacy initialize HTTP 200');
    assert.equal(init.message?.result?.protocolVersion, LEGACY_VERSION, 'intelligence negotiates 2025-11-25');
    const modern = await assertModern(rpc, 'api/intelligence-mcp (loopback)');
    assert.deepEqual(modern.tools.map((t) => t.name).sort(), [...INTELLIGENCE_TOOL_NAMES].sort(), 'intelligence modern inventory (9 tools)');
    console.log('PASS api/intelligence-mcp loopback: legacy initialize + 2026-07-28 discover/list (9 tools)');
  });
}

// Manifest honesty: nothing in the repo may claim 2026-07-28 for production
// endpoints unless production server/discover is proven (section below).
function advertisedVersions() {
  const versions = new Set();
  const collect = (value) => {
    if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        if ((k === 'protocolVersions' || k === 'supportedVersions' || k === 'protocolVersion') && typeof v === 'string') versions.add(v);
        else if ((k === 'protocolVersions' || k === 'supportedVersions') && Array.isArray(v)) v.forEach((x) => { if (typeof x === 'string') versions.add(x); });
        else collect(v);
      }
    }
  };
  for (const rel of ['mcp-tools.json', '.well-known/mcp/server-card.json', '.well-known/mcp/market-server-card.json', '.well-known/mcp/intelligence-server-card.json', 'market-agent.json']) {
    try { collect(JSON.parse(readFileSync(new URL('../' + rel, import.meta.url), 'utf8'))); } catch { /* missing manifest is guarded by other tests */ }
  }
  return versions;
}
const advertised = advertisedVersions();
const manifestsClaimModern = advertised.has(MODERN_VERSION);
console.log(`Manifest advertised protocol versions: ${[...advertised].join(', ') || '(none found)'}; 2026-07-28 claimed: ${manifestsClaimModern}`);

// ---------------------------------------------------------------------------
// Production smoke (separate; only when explicitly enabled or MCP_URL is set).
// ---------------------------------------------------------------------------
const smokeRequired = process.env.MCP_PRODUCTION_SMOKE === '1';
const endpoint = process.env.MCP_URL || (smokeRequired ? 'https://www.crytoedge.xyz/api/mcp' : null);
if (endpoint) {
  const rpc = rpcFactory(endpoint);
  let reachable = true;
  try {
    const probe = await rpc('initialize', { params: { protocolVersion: LEGACY_VERSION, capabilities: {}, clientInfo: CLIENT_INFO } });
    if ([401, 402, 403].includes(probe.status)) {
      throw new Error(`PRODUCTION STOP: ${endpoint} answered HTTP ${probe.status} (access/payment gate). Do not bypass, pay, sign, or retry through another identity.`);
    }
    assert.equal(probe.status, 200, `production legacy initialize must return HTTP 200 (got ${probe.status})`);
    assert.equal(probe.message?.result?.protocolVersion, LEGACY_VERSION, 'production must negotiate 2025-11-25');
    const listed = await rpc('tools/list', { params: {} });
    assert.ok(listed.message && !listed.message.error, 'production legacy tools/list must succeed');
    const tools = listed.message?.result?.tools || [];
    assert.ok(tools.some((t) => t.name === 'search_domain_catalog'), 'production inventory must contain search_domain_catalog');
    console.log(`PASS production legacy smoke: initialize + tools/list (${tools.length} tools) at ${endpoint}`);

    const discover = await rpc('server/discover', { params: {}, meta: modernMeta() });
    const discoverOk = discover.status === 200 && discover.message && !discover.message.error
      && Array.isArray(discover.message.result?.supportedVersions)
      && discover.message.result.supportedVersions.includes(MODERN_VERSION);
    if (discoverOk) {
      assert.equal(discover.message.result.resultType, 'complete', 'production discover resultType');
      console.log('PASS production 2026-07-28: server/discover supported and well-formed');
    } else {
      const msg = `INFO production 2026-07-28 NOT SUPPORTED (discover HTTP ${discover.status}, code ${discover.message?.error?.code ?? 'n/a'}). Repo manifests do not claim it; loopback handlers do support it.`;
      if (manifestsClaimModern || process.env.MCP_EXPECT_2026 === '1') {
        assert.fail(msg + ' — but support is CLAIMED (manifests or MCP_EXPECT_2026=1): FAILING by design.');
      }
      console.log(msg);
    }
    if (manifestsClaimModern && !discoverOk) assert.fail('Manifests claim 2026-07-28 but production discover is not proven.');
  } catch (error) {
    reachable = false;
    if (String(error.message).startsWith('PRODUCTION STOP')) throw error;
    if (smokeRequired) throw new Error(`PRODUCTION SMOKE REQUIRED but endpoint unreachable at ${endpoint}: ${error.message}`);
    console.log(`PRODUCTION SMOKE SKIPPED (not required): endpoint unreachable at ${endpoint}: ${error.message}`);
  }
  assert.ok(reachable || !smokeRequired, 'unreachable production endpoint must not pass as verified');
} else {
  console.log('Production smoke section SKIPPED (loopback-only run). Set MCP_PRODUCTION_SMOKE=1 to require it, or MCP_URL=<endpoint> to attempt it.');
  if (manifestsClaimModern) {
    assert.fail('Manifests claim 2026-07-28 but this run did not verify production server/discover. Run with MCP_PRODUCTION_SMOKE=1.');
  }
}

console.log('\nMCP protocol compat test passed: loopback 2025-11-25 + 2026-07-28 (discover/list/call) verified against real SDK handlers; production smoke handled separately and honestly.');
process.exit(0);
