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

const missionsResult = await rpc('tools/call', 4, { name: 'get_agent_missions', arguments: {} });
if (missionsResult?.isError) throw new Error('get_agent_missions returned an MCP error: ' + JSON.stringify(missionsResult).slice(0, 1200));
const missionsText = (missionsResult?.content || []).find(item => item.type === 'text')?.text;
let missions;
try { missions = JSON.parse(missionsText || 'null'); } catch { throw new Error('get_agent_missions did not return valid JSON text'); }
if (!Array.isArray(missions?.missions) || missions.missions.length !== 4 || !missions.missions.some((mission) => mission.id === 'monitor-domain-changes' && mission.mcpTool === 'monitor_domain_changes') || !missions.missions.some((mission) => mission.id === 'domain-dns-rdap-snapshot' && mission.mcpTool === 'get_domain_snapshot')) throw new Error('get_agent_missions did not return the four core domain missions including the repeatable domain-monitoring task');


async function callToolJson(name, args, id) {
  const result = await rpc('tools/call', id, { name, arguments: args });
  if (result?.isError) throw new Error(name + ' returned an MCP error');
  const raw = (result?.content || []).find(item => item.type === 'text')?.text;
  try { return JSON.parse(raw || 'null'); } catch { throw new Error(name + ' did not return valid JSON'); }
}

const dnsLookup = await callToolJson('lookup_domain_dns', { domain: 'example.com', recordTypes: ['A', 'MX'] }, 20);
if (dnsLookup.domain !== 'example.com' || !dnsLookup.recordSets?.some(item => item.type === 'A')) throw new Error('lookup_domain_dns returned incomplete DNS evidence');
const rdapLookup = await callToolJson('lookup_domain_rdap', { domain: 'example.com' }, 21);
if (rdapLookup.domain !== 'example.com' || typeof rdapLookup.found !== 'boolean') throw new Error('lookup_domain_rdap returned incomplete registry evidence');
const domainSnapshot = await callToolJson('get_domain_snapshot', { domain: 'example.com', recordTypes: ['A', 'AAAA', 'MX', 'NS', 'TXT'] }, 22);
if (domainSnapshot.domain !== 'example.com' || !domainSnapshot.dns?.recordSets || typeof domainSnapshot.rdap?.found !== 'boolean') throw new Error('get_domain_snapshot returned incomplete DNS/RDAP evidence');
const dnsAudit = await callToolJson('audit_domain_dns_security', { domain: 'example.com' }, 23);

const firstWatch = await callToolJson('monitor_domain_changes', { domains: ['example.com'] }, 24);
if (firstWatch.domainsChecked !== 1 || firstWatch.baselineForNextRun?.length !== 1 || firstWatch.results?.[0]?.changeStatus !== 'baseline_created') {
  throw new Error('monitor_domain_changes did not create an initial baseline');
}
const nextWatch = await callToolJson('monitor_domain_changes', {
  domains: ['example.com'],
  baseline: firstWatch.baselineForNextRun
}, 25);
if (nextWatch.domainsChecked !== 1 || nextWatch.results?.[0]?.status !== 'checked' || !Array.isArray(nextWatch.results?.[0]?.changes)) {
  throw new Error('monitor_domain_changes did not accept a previous baseline');
}
if (dnsAudit.domain !== 'example.com' || !Array.isArray(dnsAudit.findings) || !dnsAudit.summary || !dnsAudit.evidence?.dmarc) throw new Error('audit_domain_dns_security returned incomplete evidence');

const domainApiUrl = new URL('/api/domain-intel?domain=example.com&type=A&type=MX', endpoint);
const domainApiResponse = await fetch(domainApiUrl, { headers: { accept: 'application/json' } });
if (!domainApiResponse.ok) throw new Error(`Domain intelligence API: HTTP ${domainApiResponse.status}`);
const domainApi = await domainApiResponse.json();
if (domainApi.ok !== true || domainApi.domain !== 'example.com' || !domainApi.dns?.recordSets || !domainApi.rdap) throw new Error('Domain intelligence API returned incomplete data');
const domainSecurityUrl = new URL('/api/domain-security?domain=example.com', endpoint);
const domainSecurityResponse = await fetch(domainSecurityUrl, { headers: { accept: 'application/json' } });
if (!domainSecurityResponse.ok) throw new Error(`Domain security API: HTTP ${domainSecurityResponse.status}`);
const domainSecurity = await domainSecurityResponse.json();
if (domainSecurity.ok !== true || !Array.isArray(domainSecurity.findings) || !domainSecurity.summary) throw new Error('Domain security API returned incomplete data');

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

const analyticsUrl = new URL('/api/analytics', endpoint);
const analyticsResponse = await fetch(analyticsUrl, { headers: { accept: 'application/json' } });
if (!analyticsResponse.ok) throw new Error(`Analytics health check: HTTP ${analyticsResponse.status}`);
const analyticsHealth = await analyticsResponse.json();
if (analyticsHealth.ready !== true) throw new Error('Production analytics endpoint is not ready');
const detailedHealthAvailable = typeof analyticsHealth.posthogConfigured === 'boolean' || typeof analyticsHealth.activityRelayConfigured === 'boolean';
if (detailedHealthAvailable && (!analyticsHealth.posthogConfigured || !analyticsHealth.activityRelayConfigured)) {
  throw new Error('PostHog or D1 activity relay is not configured in production');
}

console.log(JSON.stringify({
  endpoint,
  analyticsHealth,
  analyticsHealthMode: detailedHealthAvailable ? 'full' : 'legacy-ready',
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
  domainDnsRecordSets: dnsLookup.recordSets.length,
  domainRdapFound: rdapLookup.found,
  domainSnapshotRecordSets: domainSnapshot.dns.recordSets.length,
  domainSecurityFindings: dnsAudit.findings.length,
  domainWatchlistStatus: nextWatch.results[0].changeStatus,
  domainApiStatus: domainApi.ok,
  domainSecurityApiStatus: domainSecurity.ok,
  knowledgeApiStatus: knowledgeApi.ok,
  status: 'PASS'
}, null, 2));
