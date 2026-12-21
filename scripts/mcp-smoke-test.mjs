const endpoint = process.env.MCP_URL || 'https://www.crytoedge.xyz/api/mcp';
const protocolVersion = '2025-11-25';
// CI smoke calls are not agent activity and must not enter production usage metrics.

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
    throw new Error(`${method}: HTTP ${response.status} — ${body.slice(0, 1000)}`);
  }

  let message;
  if (response.headers.get('content-type')?.includes('text/event-stream')) {
    const dataLines = body.split(/\r?\n/).filter(line => line.startsWith('data:'));
    for (const line of dataLines.reverse()) {
      try { message = JSON.parse(line.slice(5).trim()); break; } catch {}
    }
  } else {
    try { message = JSON.parse(body); } catch {}
  }

  if (!message) throw new Error(`${method}: response was not valid JSON-RPC: ${body.slice(0, 1000)}`);
  if (message.error) throw new Error(`${method}: ${JSON.stringify(message.error)}`);
  if (message.id !== id) throw new Error(`${method}: unexpected JSON-RPC response id ${message.id}`);
  return message.result;
}

const initialized = await rpc('initialize', 1, {
  protocolVersion,
  capabilities: {},
  clientInfo: { name: 'doma-catcher-smoke-test', version: '1.0.0' }
});

if (!initialized?.serverInfo?.name) {
  throw new Error('initialize response is missing serverInfo');
}
if (initialized.serverInfo.version !== '1.5.0') {
  throw new Error('Expected MCP server version 1.5.0, received ' + (initialized.serverInfo.version || 'unknown'));
}

const listed = await rpc('tools/list', 2, {});
const names = (listed?.tools || []).map(tool => tool.name);
const required = [
  'get_game_overview',
  'get_game_rules',
  'get_agent_playbook',
  'get_agent_resources',
  'get_agent_challenge',
  'get_agent_quickstart',
  'get_domain_catalog',
  'get_agent_missions',
  'search_domain_catalog',
  'get_domain_catalog_stats',
  'list_knowledge_categories',
  'search_knowledge',
  'get_knowledge_article',
  'lookup_domain_dns',
  'lookup_domain_rdap',
  'get_domain_snapshot',
  'audit_domain_dns_security'
];
const missing = required.filter(name => !names.includes(name));
if (missing.length) throw new Error(`Missing MCP tools: ${missing.join(', ')}`);

const catalogResult = await rpc('tools/call', 3, { name: 'get_domain_catalog', arguments: {} });
if (catalogResult?.isError) throw new Error('get_domain_catalog returned an MCP error');
const catalogText = (catalogResult?.content || []).find(item => item.type === 'text')?.text;
let catalog;
try { catalog = JSON.parse(catalogText || 'null'); } catch { throw new Error('get_domain_catalog did not return valid JSON text'); }
if (!Array.isArray(catalog?.domains) || catalog.domains.length < 10) {
  throw new Error('get_domain_catalog returned an empty or incomplete domain list');
}

const searchResult = await rpc('tools/call', 4, { name: 'search_domain_catalog', arguments: { category: 'legendary', sort: 'points_desc', limit: 5 } });
if (searchResult?.isError) throw new Error('search_domain_catalog returned an MCP error');
const searchText = (searchResult?.content || []).find(item => item.type === 'text')?.text;
let filteredCatalog;
try { filteredCatalog = JSON.parse(searchText || 'null'); } catch { throw new Error('search_domain_catalog did not return valid JSON text'); }
if (!Array.isArray(filteredCatalog?.domains) || !filteredCatalog.domains.length || !filteredCatalog.domains.every(domain => domain.category === 'legendary')) {
  throw new Error('search_domain_catalog returned invalid filtered results');
}

const statsResult = await rpc('tools/call', 5, { name: 'get_domain_catalog_stats', arguments: {} });
if (statsResult?.isError) throw new Error('get_domain_catalog_stats returned an MCP error');
const statsText = (statsResult?.content || []).find(item => item.type === 'text')?.text;
let catalogStats;
try { catalogStats = JSON.parse(statsText || 'null'); } catch { throw new Error('get_domain_catalog_stats did not return valid JSON text'); }
if (!catalogStats?.totalDomains || !Array.isArray(catalogStats.hazards)) throw new Error('get_domain_catalog_stats returned invalid statistics');

const missionsResult = await rpc('tools/call', 4, { name: 'get_agent_missions', arguments: {} });
if (missionsResult?.isError) throw new Error('get_agent_missions returned an MCP error');
const missionsText = (missionsResult?.content || []).find(item => item.type === 'text')?.text;
let missions;
try { missions = JSON.parse(missionsText || 'null'); } catch { throw new Error('get_agent_missions did not return valid JSON text'); }
if (!Array.isArray(missions?.missions) || missions.missions.length < 12) throw new Error('get_agent_missions returned an incomplete mission list');

const quickstartResult = await rpc('tools/call', 6, { name: 'get_agent_quickstart', arguments: {} });
if (quickstartResult?.isError) throw new Error('get_agent_quickstart returned an MCP error');

const categoriesResult = await rpc('tools/call', 7, { name: 'list_knowledge_categories', arguments: {} });
if (categoriesResult?.isError) throw new Error('list_knowledge_categories returned an MCP error');
const categoriesText = (categoriesResult?.content || []).find(item => item.type === 'text')?.text;
let knowledgeCategories;
try { knowledgeCategories = JSON.parse(categoriesText || 'null'); } catch { throw new Error('list_knowledge_categories did not return valid JSON text'); }
if (!Array.isArray(knowledgeCategories?.categories) || knowledgeCategories.categories.length < 5 || knowledgeCategories.totalArticles < 10) {
  throw new Error('list_knowledge_categories returned an incomplete knowledge library');
}

const knowledgeSearchResult = await rpc('tools/call', 8, {
  name: 'search_knowledge',
  arguments: { query: 'prompt injection', category: 'security-and-privacy', limit: 5 }
});
if (knowledgeSearchResult?.isError) throw new Error('search_knowledge returned an MCP error');
const knowledgeSearchText = (knowledgeSearchResult?.content || []).find(item => item.type === 'text')?.text;
let knowledgeSearch;
try { knowledgeSearch = JSON.parse(knowledgeSearchText || 'null'); } catch { throw new Error('search_knowledge did not return valid JSON text'); }
if (!knowledgeSearch?.articles?.some(article => article.id === 'ai-agent-security')) {
  throw new Error('search_knowledge did not find the expected AI agent security article');
}

const knowledgeArticleResult = await rpc('tools/call', 9, {
  name: 'get_knowledge_article',
  arguments: { id: 'ai-agent-security' }
});
if (knowledgeArticleResult?.isError) throw new Error('get_knowledge_article returned an MCP error');
const knowledgeArticleText = (knowledgeArticleResult?.content || []).find(item => item.type === 'text')?.text;
let knowledgeArticle;
try { knowledgeArticle = JSON.parse(knowledgeArticleText || 'null'); } catch { throw new Error('get_knowledge_article did not return valid JSON text'); }
if (knowledgeArticle?.id !== 'ai-agent-security' || !Array.isArray(knowledgeArticle.sources) || !knowledgeArticle.sources.length) {
  throw new Error('get_knowledge_article returned an incomplete article');
}

const knowledgeApiUrl = new URL('/api/knowledge-base?q=wallet', endpoint);
const knowledgeApiResponse = await fetch(knowledgeApiUrl, { headers: { accept: 'application/json' } });
if (!knowledgeApiResponse.ok) throw new Error(`Knowledge API: HTTP ${knowledgeApiResponse.status}`);
const knowledgeApi = await knowledgeApiResponse.json();
if (knowledgeApi.ok !== true || !knowledgeApi.articles?.some(article => article.id === 'wallet-signing-safety')) {
  throw new Error('Knowledge API search did not return the expected wallet article');
}

const domainSnapshotResult = await rpc('tools/call', 10, {
  name: 'get_domain_snapshot',
  arguments: { domain: 'example.com', recordTypes: ['A'] }
});
if (domainSnapshotResult?.isError) throw new Error('get_domain_snapshot returned an MCP error');
const domainSnapshotText = (domainSnapshotResult?.content || []).find(item => item.type === 'text')?.text;
let domainSnapshot;
try { domainSnapshot = JSON.parse(domainSnapshotText || 'null'); } catch { throw new Error('get_domain_snapshot did not return valid JSON text'); }
if (domainSnapshot?.domain !== 'example.com' || !domainSnapshot?.dns?.recordSets?.some(set => set.type === 'A') || typeof domainSnapshot?.rdap?.found !== 'boolean') {
  throw new Error('get_domain_snapshot returned an incomplete domain snapshot');
}

const domainApiUrl = new URL('/api/domain-intel?domain=example.com&type=A', endpoint);
const domainApiResponse = await fetch(domainApiUrl, { headers: { accept: 'application/json' } });
if (!domainApiResponse.ok) throw new Error(`Domain Intelligence API: HTTP ${domainApiResponse.status}`);
const domainApi = await domainApiResponse.json();
if (domainApi.ok !== true || domainApi.domain !== 'example.com' || !domainApi.dns?.recordSets?.some(set => set.type === 'A') || typeof domainApi.rdap?.found !== 'boolean') {
  throw new Error('Domain Intelligence API returned an incomplete snapshot');
}

const domainSecurityUrl = new URL('/api/domain-security?domain=example.com', endpoint);
const domainSecurityResponse = await fetch(domainSecurityUrl, { headers: { accept: 'application/json' } });
if (!domainSecurityResponse.ok) throw new Error(\`Domain Security Audit API: HTTP \${domainSecurityResponse.status}\`);
const domainSecurity = await domainSecurityResponse.json();
if (domainSecurity.ok !== true || domainSecurity.domain !== 'example.com' || !Array.isArray(domainSecurity.findings) || !domainSecurity.findings.some(item => item.id === 'spf') || !domainSecurity.evidence?.dmarc) {
  throw new Error('Domain Security Audit API returned an incomplete DNS evidence report');
}

const auditToolResult = await rpc('tools/call', 17, { name: 'audit_domain_dns_security', arguments: { domain: 'example.com' } });
if (auditToolResult?.isError) throw new Error('audit_domain_dns_security returned an MCP error');
const auditToolText = (auditToolResult?.content || []).find(item => item.type === 'text')?.text;
let auditToolData;
try { auditToolData = JSON.parse(auditToolText || 'null'); } catch { throw new Error('audit_domain_dns_security did not return valid JSON text'); }
if (auditToolData?.domain !== 'example.com' || !Array.isArray(auditToolData.findings) || !auditToolData.evidence?.dnssec) {
  throw new Error('audit_domain_dns_security returned incomplete findings or evidence');
}

const analyticsUrl = new URL('/api/analytics', endpoint);
const analyticsResponse = await fetch(analyticsUrl, { headers: { accept: 'application/json' } });
if (!analyticsResponse.ok) throw new Error(`Analytics health check: HTTP ${analyticsResponse.status}`);
const analyticsHealth = await analyticsResponse.json();
if (analyticsHealth.preview === true) {
  if (analyticsHealth.ready !== false || analyticsHealth.storage !== 'isolated preview D1') {
    throw new Error('Preview browser analytics must remain write-disabled and use isolated storage');
  }
} else if (analyticsHealth.ready !== true) {
  throw new Error('Production analytics endpoint is not ready');
}
if (analyticsHealth.preview === true) {
  const healthResponse = await fetch(new URL('/health', endpoint), { headers: { accept: 'application/json' } });
  if (!healthResponse.ok) throw new Error(`Preview health check: HTTP ${healthResponse.status}`);
  const health = await healthResponse.json();
  if (health.database !== true || health.productionDatabase !== false || health.preview !== true || health.storage !== 'isolated preview D1') {
    throw new Error('Preview Worker must use its isolated D1 database, not production D1');
  }

  const analyticsWriteProbe = await fetch(new URL('/api/analytics', endpoint), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ event: 'page_view', source: 'web', properties: { page: '/preview-smoke-test' } })
  });
  if (analyticsWriteProbe.status !== 202) {
    throw new Error('Preview analytics write probe returned an unexpected status');
  }
  const analyticsWriteResult = await analyticsWriteProbe.json();
  if (analyticsWriteResult.stored !== false || analyticsWriteResult.preview !== true) {
    throw new Error('Preview analytics must acknowledge without persisting');
  }

  const leaderboardWriteProbe = await fetch(new URL('/api/leaderboard', endpoint), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}'
  });
  if (leaderboardWriteProbe.status !== 405) {
    throw new Error('Preview leaderboard must reject score writes before reaching production');
  }
  const leaderboardWriteResult = await leaderboardWriteProbe.json();
  if (leaderboardWriteResult.preview !== true) {
    throw new Error('Preview leaderboard rejection did not identify the preview environment');
  }

  const oversizedBatch = Array.from({ length: 21 }, (_, index) => ({
    jsonrpc: '2.0',
    id: 100 + index,
    method: 'ping'
  }));
  const batchResponse = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(oversizedBatch)
  });
  if (batchResponse.status !== 413) {
    throw new Error('Preview MCP endpoint must reject batches larger than 20 requests');
  }
}
const detailedHealthAvailable = typeof analyticsHealth.posthogConfigured === 'boolean' || typeof analyticsHealth.activityRelayConfigured === 'boolean';
if (analyticsHealth.preview !== true && detailedHealthAvailable && (!analyticsHealth.posthogConfigured || !analyticsHealth.activityRelayConfigured)) {
  throw new Error('PostHog or D1 activity relay is not configured in production');
}

console.log(JSON.stringify({
  endpoint,
  analyticsHealth,
  analyticsHealthMode: analyticsHealth.preview === true ? 'preview-isolated' : (detailedHealthAvailable ? 'full' : 'legacy-ready'),
  protocolVersion: initialized.protocolVersion,
  server: initialized.serverInfo,
  toolCount: names.length,
  requiredTools: required,
  domainCatalogEntries: catalog.domains.length,
  filteredLegendaryEntries: filteredCatalog.domains.length,
  catalogHazards: catalogStats.hazards.length,
  agentMissionCount: missions.missions.length,
  knowledgeCategoryCount: knowledgeCategories.categories.length,
  knowledgeArticleCount: knowledgeCategories.totalArticles,
  knowledgeSearchHits: knowledgeSearch.total,
  knowledgeArticleId: knowledgeArticle.id,
  knowledgeApiStatus: knowledgeApi.ok,
  domainIntelligenceApiStatus: domainApi.ok,
  domainMcpSnapshot: domainSnapshot.domain,
  domainSecurityFindings: domainSecurity.findings.length,
  domainSecurityMcpTool: 'PASS',
  status: 'PASS'
}, null, 2));
