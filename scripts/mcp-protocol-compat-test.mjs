// This compatibility probe runs only on deliberate test-harness changes or manual dispatch.
import assert from 'node:assert/strict';

const endpoint = process.env.MCP_URL || 'https://www.crytoedge.xyz/api/mcp';
const protocolVersion = '2026-07-28';
const legacyVersion = '2025-11-25';
const clientInfo = { name: 'crytoedge-protocol-compat-smoke', version: '1.0.0' };
const expectedToolCount = 18;

function parseResponse(response, body) {
  if (response.headers.get('content-type')?.includes('text/event-stream')) {
    const messages = body.split(/\\r?\\n/)
      .filter(line => line.startsWith('data:'))
      .map(line => { try { return JSON.parse(line.slice(5).trim()); } catch { return null; } })
      .filter(Boolean);
    return messages.find(message => message.id === 1) || messages.at(-1) || null;
  }
  try { return JSON.parse(body); } catch { return null; }
}

async function post(method, id, params, version, toolName) {
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': version,
    'mcp-method': method,
    'x-doma-test-client': '1'
  };
  if (toolName) headers['mcp-name'] = toolName;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params })
  });
  const body = await response.text();
  if (response.status === 402) {
    throw new Error('Production MCP access is blocked by the D3 policy gate (HTTP 402). Stop here; do not pay, sign, retry through another identity, or follow payment URLs.');
  }
  return { response, body, message: parseResponse(response, body) };
}

const meta = {
  'io.modelcontextprotocol/protocolVersion': protocolVersion,
  'io.modelcontextprotocol/clientInfo': clientInfo,
  'io.modelcontextprotocol/clientCapabilities': {}
};

const discovery = await post('server/discover', 1, { _meta: meta }, protocolVersion);
const discoveryError = discovery.message?.error;
const supported = discoveryError?.data?.supported || discoveryError?.data?.supportedVersions || [];

if (discovery.response.status === 404 || discoveryError?.code === -32601) {
  console.log('Production MCP 2026-07-28: NOT SUPPORTED (server/discover is not implemented).');
} else if (discovery.response.status === 400 && discoveryError?.code === -32022) {
  console.log('Production MCP 2026-07-28: NOT SUPPORTED; server reports supported versions: ' + JSON.stringify(supported));
} else {
  assert.equal(discovery.response.status, 200, '2026-07-28 server/discover must return HTTP 200 or an explicit unsupported-version/method response');
  assert.ok(discovery.message && !discoveryError && discovery.message.id === 1, 'server/discover must return a valid JSON-RPC response');
  const result = discovery.message.result;
  assert.ok(result && Array.isArray(result.supportedVersions), 'server/discover must return supportedVersions');
  assert.ok(result.supportedVersions.includes(protocolVersion), 'server/discover must explicitly advertise 2026-07-28');
  assert.equal(result.resultType, 'complete', 'server/discover must declare resultType=complete');
  assert.ok(Number.isInteger(result.ttlMs) && result.ttlMs >= 0, 'server/discover must return a non-negative ttlMs');
  assert.ok(['public', 'private'].includes(result.cacheScope), 'server/discover must return a valid cacheScope');
  assert.ok(result.capabilities && typeof result.capabilities === 'object', 'server/discover must return capabilities');

  const modernMeta = { _meta: meta };
  const listed = await post('tools/list', 1, modernMeta, protocolVersion);
  assert.equal(listed.response.status, 200, '2026-07-28 tools/list must return HTTP 200');
  assert.ok(listed.message && !listed.message.error, '2026-07-28 tools/list must return JSON-RPC success');
  assert.equal(listed.message.result?.resultType, 'complete', 'tools/list must declare resultType=complete');
  assert.ok(Number.isInteger(listed.message.result?.ttlMs) && listed.message.result.ttlMs >= 0, 'tools/list must return ttlMs');
  assert.ok(['public', 'private'].includes(listed.message.result?.cacheScope), 'tools/list must return cacheScope');
  const tools = listed.message.result?.tools || [];
  assert.equal(tools.length, expectedToolCount, '2026-07-28 tool inventory must contain the 18 production tools');
  assert.ok(tools.some(tool => tool.name === 'get_domain_catalog_stats'), '2026-07-28 inventory must retain get_domain_catalog_stats');

  const called = await post('tools/call', 1, {
    name: 'get_domain_catalog_stats',
    arguments: {},
    _meta: meta
  }, protocolVersion, 'get_domain_catalog_stats');
  assert.equal(called.response.status, 200, '2026-07-28 tools/call must return HTTP 200');
  assert.ok(called.message && !called.message.error, '2026-07-28 tools/call must return JSON-RPC success');
  assert.equal(called.message.result?.resultType, 'complete', 'tools/call must declare resultType=complete');
  const text = (called.message.result?.content || []).find(item => item.type === 'text')?.text;
  assert.ok(text, 'get_domain_catalog_stats must return a text payload');
  const stats = JSON.parse(text);
  assert.ok(stats.totalDomains > 0 && Array.isArray(stats.hazards), 'get_domain_catalog_stats must return the expected catalog statistics');
  console.log('Production MCP 2026-07-28: SUPPORTED; server/discover, cacheable tools/list and tools/call passed.');
}

console.log('Legacy compatibility is verified by the following 2025-11-25 initialize/tools/list/tools/call smoke test.');
