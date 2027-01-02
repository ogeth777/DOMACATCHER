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
      'user-agent': 'crytoedge-mcp-smoke-test/1.1.0',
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
  // Production may answer with an SSE stream even when the content-type
  // header is missing or differently cased, and a stream may carry
  // notifications alongside the JSON-RPC response (the production
  // initialize response starts with an `event: message` frame). Parse SSE
  // frames properly (multi-line data joined per frame) and select the
  // message whose id answers this request; servers occasionally echo the
  // id as a string, so selection compares stringified ids. The checks
  // after this block (response present, no JSON-RPC error, id answers
  // our request) are unchanged in substance.
  const looksSse = body.startsWith('event:') || body.startsWith('data:') || body.includes('\ndata:');
  if (response.headers.get('content-type')?.toLowerCase().includes('text/event-stream') || looksSse) {
    const candidates = [];
    for (const frame of body.split(/\r?\n\r?\n/)) {
      const dataLines = frame.split(/\r?\n/)
        .filter(x => x.startsWith('data:'))
        .map(x => x.slice(5).replace(/^ /, ''));
      if (!dataLines.length) continue;
      try { candidates.push(JSON.parse(dataLines.join('\n'))); } catch {}
    }
    message = candidates.find(candidate => candidate && String(candidate.id) === String(id)) || candidates[candidates.length - 1];
  } else {
    try { message = JSON.parse(body); } catch {}
  }
  if (!message || message.error || String(message.id) !== String(id)) {
    throw new Error(`${method}: invalid JSON-RPC response ${body.slice(0, 1000)}`);
  }
  return message.result;
}

if (!Array.isArray(expectedTools) || expectedTools.length !== 15) {
  throw new Error('agent.json must define the 15-tool Production observation before this smoke test can run.');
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

const catalogResult = await rpc('tools/call', 3, { name: 'search_domain_catalog', arguments: { limit: 40 } });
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
const statsResult = await rpc('tools/call', 5, { name: 'search_domain_catalog', arguments: { mode: 'stats' } });
const stats = JSON.parse((statsResult?.content || []).find(item => item.type === 'text')?.text || 'null');
if (statsResult?.isError || !stats?.totalDomains || !Array.isArray(stats.hazards)) {
  throw new Error('Catalog stats failed');
}
const quickResult = await rpc('tools/call', 6, { name: 'get_agent_playbook', arguments: {} });
const quick = JSON.parse((quickResult?.content || []).find(item => item.type === 'text')?.text || 'null');
// The deployed Worker returns a flat quickstart payload (mcpEndpoint,
// stateEvent, methods) while the repo's static agent-quickstart.json uses
// a nested shape (mcp.endpoint, browser.stateEvent, browser.methods).
// Assert the same contract values (endpoint, state event, moveTo method)
// in whichever shape production serves.
const quickEndpoint = quick?.mcp?.endpoint ?? quick?.mcpEndpoint;
const quickStateEvent = quick?.browser?.stateEvent ?? quick?.stateEvent;
const quickMethods = quick?.browser?.methods ?? quick?.methods;
const hasMoveTo = Boolean(quickMethods && (quickMethods.moveTo ||
  (Array.isArray(quickMethods) && quickMethods.some(method => method === 'moveTo' || method?.name === 'moveTo'))));
if (quickResult?.isError || quickEndpoint !== endpoint ||
    quickStateEvent !== 'domacatcher:statechange' || !hasMoveTo) {
  throw new Error('Agent quickstart contract failed: isError=' + Boolean(quickResult?.isError) + '; endpoint=' + String(quickEndpoint) + '; stateEvent=' + String(quickStateEvent) + '; moveTo=' + hasMoveTo + '; keys=' + Object.keys(quick || {}).join(','));
}
function parseToolPayload(result, label) {
  if (result?.isError) throw new Error(label + ' returned a tool error');
  const text = (result?.content || []).find(item => item.type === 'text')?.text;
  if (!text) throw new Error(label + ' returned no text payload');
  try { return JSON.parse(text); }
  catch (error) { throw new Error(label + ' returned invalid JSON: ' + error.message); }
}

const missionsResult = await rpc('tools/call', 7, { name: 'get_return_plan', arguments: { mode: 'missions' } });
const missions = parseToolPayload(missionsResult, 'get_return_plan');
if (!Array.isArray(missions.missions) || missions.missions.length !== 7 ||
    !missions.missions.every(item => item.id && item.title && (item.mcpTool || item.tool))) {
  throw new Error('Domain Intelligence mission catalog is missing its seven read-only workflows: isArray=' + Array.isArray(missions.missions) + '; count=' + String(missions.missions?.length) + '; firstKeys=' + Object.keys(missions.missions?.[0] || {}).join(',') + '; topKeys=' + Object.keys(missions || {}).join(','));
}
const categoriesResult = await rpc('tools/call', 8, { name: 'search_knowledge', arguments: { mode: 'categories' } });
const categories = parseToolPayload(categoriesResult, 'search_knowledge');
if (!Array.isArray(categories.categories) || categories.totalArticles < 10) {
  throw new Error('Knowledge Vault category inventory is invalid: isArray=' + Array.isArray(categories.categories) + '; totalArticles=' + String(categories.totalArticles) + '; topKeys=' + Object.keys(categories || {}).join(','));
}
const searchResultKnowledge = await rpc('tools/call', 9, {
  name: 'search_knowledge',
  arguments: { query: 'MCP', category: 'ai-agent-systems', limit: 3 }
});
const knowledgeSearch = parseToolPayload(searchResultKnowledge, 'search_knowledge');
if (!Array.isArray(knowledgeSearch.articles) || !knowledgeSearch.articles.length) {
  throw new Error('Knowledge Vault search returned no matching MCP articles');
}
const articleResult = await rpc('tools/call', 10, {
  name: 'search_knowledge',
  arguments: { mode: 'article', id: 'mcp-architecture' }
});
const article = parseToolPayload(articleResult, 'search_knowledge');
if (article.id !== 'mcp-architecture' || !Array.isArray(article.sections) ||
    !article.sections.length || !Array.isArray(article.sources) || !article.sources.some(source => source.url)) {
  throw new Error('Knowledge Vault article retrieval is invalid: id=' + String(article.id) + '; sections=' + String(article.sections?.length) + '; sources=' + String(article.sources?.length) + '; topKeys=' + Object.keys(article || {}).join(','));
}
const dnsResult = await rpc('tools/call', 11, {
  name: 'lookup_domain_dns',
  arguments: { domain: 'example.com', recordTypes: ['A'] }
});
const dns = parseToolPayload(dnsResult, 'lookup_domain_dns');
if (dns.domain !== 'example.com' || !Array.isArray(dns.recordSets) || dns.recordSets[0]?.type !== 'A') {
  throw new Error('Public DNS lookup returned an invalid evidence structure: domain=' + String(dns.domain) + '; recordSets=' + String(dns.recordSets?.length) + '; firstType=' + String(dns.recordSets?.[0]?.type) + '; topKeys=' + Object.keys(dns || {}).join(','));
}
const rdapResult = await rpc('tools/call', 12, {
  name: 'get_domain_snapshot',
  arguments: { domain: 'example.com' }
});
const rdap = parseToolPayload(rdapResult, 'get_domain_snapshot')?.rdap || {};
if (typeof rdap.found !== 'boolean') {
  throw new Error('Public RDAP lookup (via snapshot) returned an invalid evidence structure: found=' + String(rdap.found) + '; topKeys=' + Object.keys(rdap || {}).join(','));
}
const snapshotResult = await rpc('tools/call', 13, {
  name: 'get_domain_snapshot',
  arguments: { domain: 'example.com', recordTypes: ['A'] }
});
const snapshot = parseToolPayload(snapshotResult, 'get_domain_snapshot');
if (snapshot.domain !== 'example.com' || !snapshot.dns?.recordSets || !snapshot.rdap) {
  throw new Error('Combined DNS/RDAP snapshot is invalid: domain=' + String(snapshot.domain) + '; hasDnsRecordSets=' + Boolean(snapshot.dns?.recordSets) + '; hasRdap=' + Boolean(snapshot.rdap) + '; topKeys=' + Object.keys(snapshot || {}).join(','));
}
const xyzSnapshotResult = await rpc('tools/call', 113, {
  name: 'get_domain_snapshot',
  arguments: { domain: 'crytoedge.xyz', recordTypes: ['A'] }
});
const xyzSnapshot = parseToolPayload(xyzSnapshotResult, 'get_domain_snapshot');
if (xyzSnapshot.domain !== 'crytoedge.xyz' || !xyzSnapshot.dns?.recordSets?.length || typeof xyzSnapshot.rdap?.found !== 'boolean') {
  throw new Error('Combined DNS/RDAP snapshot for a .xyz domain is invalid: domain=' + String(xyzSnapshot.domain) + '; hasDnsRecordSets=' + Boolean(xyzSnapshot.dns?.recordSets?.length) + '; rdapFound=' + String(xyzSnapshot.rdap?.found) + '; topKeys=' + Object.keys(xyzSnapshot || {}).join(','));
}
if (xyzSnapshot.rdap.found === false && !(typeof xyzSnapshot.rdap.reason === 'string' && xyzSnapshot.rdap.reason.length)) {
  throw new Error('Partial RDAP result for crytoedge.xyz must carry an explicit reason instead of failing the whole snapshot');
}
const auditResult = await rpc('tools/call', 14, {
  name: 'audit_domain_dns_security',
  arguments: { domain: 'example.com' }
});
const audit = parseToolPayload(auditResult, 'audit_domain_dns_security');
if (audit.domain !== 'example.com' || !Array.isArray(audit.findings) || !audit.evidence) {
  throw new Error('DNS security evidence audit is invalid: domain=' + String(audit.domain) + '; findings=' + String(audit.findings?.length) + '; hasEvidence=' + Boolean(audit.evidence) + '; topKeys=' + Object.keys(audit || {}).join(','));
}
const monitorResult = await rpc('tools/call', 15, {
  name: 'monitor_domain_changes',
  arguments: { domains: ['example.com'], baseline: [] }
});
const monitor = parseToolPayload(monitorResult, 'monitor_domain_changes');
if (monitor.mode !== 'stateless_repeat_monitoring' || !Array.isArray(monitor.results) ||
    !Array.isArray(monitor.baselineForNextRun)) {
  throw new Error('Stateless domain monitoring did not return a reusable baseline: mode=' + String(monitor.mode) + '; results=' + String(monitor.results?.length) + '; baselineForNextRun=' + String(monitor.baselineForNextRun?.length) + '; topKeys=' + Object.keys(monitor || {}).join(','));
}
console.log('Production mission, Knowledge Vault and Domain Intelligence tools passed read-only smoke checks');

console.log(JSON.stringify({
  server: initialized.serverInfo,
  toolCount: names.length,
  catalogEntries: catalog.domains.length,
  legendaryResults: filtered.domains.length,
  status: 'PASS'
}, null, 2));
