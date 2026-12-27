import { readFileSync } from 'node:fs';
const manifest = JSON.parse(readFileSync(new URL('../agent.json', import.meta.url), 'utf8'));
const endpoint = process.env.MCP_URL || manifest.mcp_server.endpoint;
const expectedVersion = manifest.mcp_server.production_observation.version;
const expectedTools = manifest.mcp_server.production_observation.tools;
const protocolVersion = '2025-11-25';

async function rpc(method, id, params) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': protocolVersion,
      'x-doma-test-client': '1'
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params })
  });
  const body = await response.text();
  if (!response.ok) {
    if (response.status === 402) {
      throw new Error('Production MCP access is blocked by the D3 policy gate (HTTP 402). Stop here; do not pay, sign, retry through another identity, or follow payment URLs.');
    }
    throw new Error(`${method}: HTTP ${response.status} — ${body.slice(0, 1000)}`);
  }
  let message;
  if (response.headers.get('content-type')?.includes('text/event-stream')) {
    for (const line of body.split(/\\r?\\n/).filter(x => x.startsWith('data:')).reverse()) {
      try { message = JSON.parse(line.slice(5).trim()); break; } catch {}
    }
  } else {
    try { message = JSON.parse(body); } catch {}
  }
  if (!message || message.error || message.id !== id) {
    throw new Error(`${method}: invalid JSON-RPC response ${body.slice(0, 1000)}`);
  }
  return message.result;
}

if (!Array.isArray(expectedTools) || expectedTools.length !== 18) {
  throw new Error('agent.json must define the 18-tool Production observation before this smoke test can run.');
}
const initialized = await rpc('initialize', 1, {
  protocolVersion,
  capabilities: {},
  clientInfo: { name: 'doma-catcher-smoke-test', version: '1.1.0' }
});
if (initialized?.serverInfo?.version !== expectedVersion) {
  throw new Error(`MCP server version mismatch: expected ${expectedVersion}, received ${initialized?.serverInfo?.version || 'unknown'}`);
}
const listed = await rpc('tools/list', 2, {});
const names = (listed?.tools || []).map(tool => tool.name);
const missing = expectedTools.filter(name => !names.includes(name));
const unexpected = names.filter(name => !expectedTools.includes(name));
if (names.length !== expectedTools.length || missing.length || unexpected.length) {
  throw new Error(`Production MCP tool inventory mismatch: expected ${expectedTools.length}; received ${names.length}; missing=${missing.join(',')}; unexpected=${unexpected.join(',')}`);
}

const catalogResult = await rpc('tools/call', 3, { name: 'get_domain_catalog', arguments: {} });
const catalog = JSON.parse((catalogResult?.content || []).find(item => item.type === 'text')?.text || 'null');
if (catalogResult?.isError || !Array.isArray(catalog?.domains) || catalog.domains.length < 10) {
  throw new Error('Game catalog tool failed');
}
const searchResult = await rpc('tools/call', 4, {
  name: 'search_domain_catalog',
  arguments: { category: 'legendary', sort: 'points_desc', limit: 5 }
});
const filtered = JSON.parse((searchResult?.content || []).find(item => item.type === 'text')?.text || 'null');
if (searchResult?.isError || !Array.isArray(filtered?.domains) || !filtered.domains.length ||
    !filtered.domains.every(domain => domain.category === 'legendary')) {
  throw new Error('Catalog search failed');
}
const statsResult = await rpc('tools/call', 5, { name: 'get_domain_catalog_stats', arguments: {} });
const stats = JSON.parse((statsResult?.content || []).find(item => item.type === 'text')?.text || 'null');
if (statsResult?.isError || !stats?.totalDomains || !Array.isArray(stats.hazards)) {
  throw new Error('Catalog stats failed');
}
const quickResult = await rpc('tools/call', 6, { name: 'get_agent_quickstart', arguments: {} });
const quick = JSON.parse((quickResult?.content || []).find(item => item.type === 'text')?.text || 'null');
if (quickResult?.isError || quick?.mcpEndpoint !== endpoint ||
    quick?.stateEvent !== 'domacatcher:statechange' || !quick?.methods?.includes('moveTo')) {
  throw new Error('Agent quickstart contract failed');
}
console.log(JSON.stringify({
  server: initialized.serverInfo,
  toolCount: names.length,
  catalogEntries: catalog.domains.length,
  legendaryResults: filtered.domains.length,
  status: 'PASS'
}, null, 2));
