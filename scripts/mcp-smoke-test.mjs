import { readFileSync } from 'node:fs';
const endpoint = process.env.MCP_URL || 'https://www.crytoedge.xyz/api/mcp';
const expectedServerVersion = process.env.MCP_EXPECTED_VERSION || JSON.parse(readFileSync(new URL('../server.json', import.meta.url), 'utf8')).version;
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
if (initialized.serverInfo.version !== expectedServerVersion) {
  throw new Error('Expected MCP server version ' + expectedServerVersion + ', received ' + (initialized.serverInfo.version || 'unknown'));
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
  'audit_domain_dns_security',
  'monitor_domain_changes'
];
const missing = required.filter(name => !names.includes(name));
if (missing.length) throw new Error(`Missing MCP tools: ${missing.join(', ')}`);
if (names.length !== 18) throw new Error('Expected 18 MCP tools, received ' + names.length);

const toolByName = new Map((listed.tools || []).map(tool => [tool.name, tool]));
const descriptionChecks = {
  get_game_overview: ['project fact sheet', 'project identity'],
  get_game_rules: ['gameplay mechanics only', 'objective', 'hazards'],
  get_agent_playbook: ['complete procedural browser workflow', 'step-by-step'],
  get_agent_resources: ['canonical URL directory', 'Skill files'],
  get_agent_challenge: ['current rotating UTC daily', 'date-derived objective', 'return-visit comparison workflow'],
  get_agent_quickstart: ['machine-oriented integration reference', 'state-event schema'],
  get_agent_missions: ['catalog of distinct mission IDs', 'expected evidence'],
  monitor_domain_changes: ['compare current public DNS and RDAP evidence', 'baselineForNextRun', 'background polling']
};
for (const [name, phrases] of Object.entries(descriptionChecks)) {
  const description = toolByName.get(name)?.description || '';
  const missingPhrases = phrases.filter(phrase => !description.toLowerCase().includes(phrase.toLowerCase()));
  if (missingPhrases.length) {
    throw new Error(`${name} has ambiguous or stale discovery guidance; missing: ${missingPhrases.join(', ')}`);
  }
}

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

const missionsResult = await rpc('tools/call', 6, { name: 'get_agent_missions', arguments: {} });
if (missionsResult?.isError) throw new Error('get_agent_missions returned an MCP error: ' + JSON.stringify(missionsResult).slice(0, 1200));
const missionsText = (missionsResult?.content || []).find(item => item.type === 'text')?.text;
let missions;
try { missions = JSON.parse(missionsText || 'null'); } catch { throw new Error('get_agent_missions did not return valid JSON text'); }
if (!Array.isArray(missions?.missions) || missions.missions.length !== 4 || !missions.missions.some((mission) => mission.id === 'monitor-domain-changes' && mission.mcpTool === 'monitor_domain_changes') || !missions.missions.some((mission) => mission.id === 'domain-dns-rdap-snapshot' && mission.mcpTool === 'get_domain_snapshot')) throw new Error('get_agent_missions did not return the four core domain missions including the repeatable domain-monitoring task');


// DNS/RDAP lookups and domain monitoring call external providers and are
// intentionally excluded from routine CI smoke tests to avoid external traffic,
// rate limits, and provider-dependent failures. Their schemas remain covered by
// the published tool definitions; run the dedicated manual test when needed.

const quickstartResult = await rpc('tools/call', 7, { name: 'get_agent_quickstart', arguments: {} });
if (quickstartResult?.isError) throw new Error('get_agent_quickstart returned an MCP error');
const quickstartText = (quickstartResult?.content || []).find(item => item.type === 'text')?.text;
let quickstartPayload;
try { quickstartPayload = JSON.parse(quickstartText || 'null'); } catch { throw new Error('get_agent_quickstart did not return valid JSON text'); }
if (quickstartPayload?.quickstartUrl !== 'https://www.crytoedge.xyz/agent-quickstart.json' ||
    quickstartPayload?.mcpEndpoint !== endpoint ||
    quickstartPayload?.stateEvent !== 'domacatcher:statechange' ||
    !Array.isArray(quickstartPayload?.methods) ||
    !quickstartPayload.methods.includes('getState') ||
    !quickstartPayload.methods.includes('moveTo') ||
    !Array.isArray(quickstartPayload?.limits) ||
    !quickstartPayload.limits.length) {
  throw new Error('get_agent_quickstart returned an incomplete or inconsistent integration contract');
}

const categoriesResult = await rpc('tools/call', 9, { name: 'list_knowledge_categories', arguments: {} });
if (categoriesResult?.isError) throw new Error('list_knowledge_categories returned an MCP error');
const categoriesText = (categoriesResult?.content || []).find(item => item.type === 'text')?.text;
let knowledgeCategories;
try { knowledgeCategories = JSON.parse(categoriesText || 'null'); } catch { throw new Error('list_knowledge_categories did not return valid JSON text'); }
if (!Array.isArray(knowledgeCategories?.categories) || knowledgeCategories.categories.length < 5 || knowledgeCategories.totalArticles < 10) {
  throw new Error('list_knowledge_categories returned an incomplete knowledge library');
}

const knowledgeSearchResult = await rpc('tools/call', 10, {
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

const knowledgeArticleResult = await rpc('tools/call', 11, {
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

console.log(JSON.stringify({
  endpoint,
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
  status: 'PASS'
}, null, 2));
