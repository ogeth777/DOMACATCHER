import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DOMAIN_TYPES, getPublicDomainCatalog, searchPublicDomainCatalog, getPublicDomainCatalogSummary } from '../domain-catalog.js';
import { KNOWLEDGE_BASE, getKnowledgeArticle, getKnowledgeCategories, searchKnowledge } from '../knowledge-base.js';
import { DNS_RECORD_TYPES, normalizeDomain, getDomainSnapshot, auditDomainDnsSecurity } from '../domain-intelligence.js';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const parseJson = async (path) => JSON.parse(await read(path));

const agent = await parseJson('../agent.json');
const agentroot = await parseJson('../.well-known/agentroot.json');
const domainSecuritySkill = await read('../skills/domain-security-audit/SKILL.md');
const quickstart = await parseJson('../agent-quickstart.json');
const challenge = await parseJson('../agent-challenge.json');
const missions = await parseJson('../agent-missions.json');
const skill = await read('../skills/doma-catcher/SKILL.md');
const repoAgentInstructions = await read('../AGENTS.md');
const analytics = await read('../analytics.js');
const analyticsApi = await read('../api/analytics.js');
const smokeTest = await read('../scripts/mcp-smoke-test.mjs');
const catalog = getPublicDomainCatalog();
const index = await read('../index.html');
const faq = await read('../faq.html');

const agents = await read('../agents.html');
const game = await read('../game.js');
const cloudflareWorker = await read('../cloudflare/worker.js');
const wrangler = await parseJson('../wrangler.jsonc');
const api = await read('../api/mcp.js');
const sitemap = await read('../sitemap.xml');
const domainExplorer = await read('../domain-explorer.html');
const domainApi = await read('../api/domain-catalog.js');
const domainIntelligencePage = await read('../domain-intelligence.html');
const domainIntelligenceApi = await read('../api/domain-intel.js');
const domainSecurityApi = await read('../api/domain-security.js');
const domainSecurityPage = await read('../domain-security.html');
const domainIntelligenceModule = await read('../domain-intelligence.js');
const openApi = await parseJson('../openapi.json');
const mcpServerCard = await parseJson('../.well-known/mcp/server-card.json');
const aiCatalog = await parseJson('../.well-known/ai-catalog.json');
const serverManifest = await parseJson('../server.json');
const knowledgePage = await read('../knowledge.html');
const robots = await read('../robots.txt');
const knowledgeApi = await read('../api/knowledge-base.js');

assert.equal(agent.name, 'DOMA CATCHER');
assert.equal(agent.website, 'https://www.crytoedge.xyz/');
assert.equal(serverManifest.version, '1.5.0');
assert.equal(mcpServerCard.version, '1.5.0');
assert.equal(aiCatalog.entries[0].version, '1.5.0');
assert.ok(openApi.paths['/api/domain-intel']?.get);
const homepageDescription = index.match(/<meta name="description" content="([^"]+)"/i)?.[1] || '';
assert.ok(!index.includes('name="robots" content="noindex, nofollow, noarchive"'), 'Production homepage must not include noindex directives');
assert.ok(homepageDescription.length > 0 && homepageDescription.length <= 160, 'Homepage meta description should be concise');
assert.ok(!index.includes('href="/api/mcp"'), 'Homepage must not link to POST-only MCP endpoint as a normal page');
assert.ok(index.includes('href="/agents.html#mcp"'), 'Homepage should link to MCP connection instructions');
assert.ok(faq.includes('Does DOMA CATCHER provide an MCP server for AI agents?'));
assert.ok(faq.includes('Can AI agents play DOMA CATCHER through MCP?'));
assert.ok(serverManifest.description.length <= 100);
assert.equal(quickstart.project.url, agent.website);
assert.equal(challenge.website, agent.website);
assert.equal(quickstart.browser.global, 'window.DOMACatcherAgent');
assert.equal(quickstart.mcp.endpoint, 'https://www.crytoedge.xyz/api/mcp');
assert.equal(quickstart.machineReadableResources.agentRootManifest, 'https://www.crytoedge.xyz/.well-known/agentroot.json');
assert.equal(quickstart.machineReadableResources.domainSecurityAuditSkill, 'https://www.crytoedge.xyz/skills/domain-security-audit/SKILL.md');
assert.ok(quickstart.mcp.tools.includes('get_agent_missions'));
assert.ok(quickstart.mcp.tools.includes('search_domain_catalog'));
assert.ok(quickstart.mcp.tools.includes('get_domain_catalog_stats'));
assert.ok(quickstart.mcp.tools.includes('lookup_domain_dns'));
assert.ok(quickstart.mcp.tools.includes('lookup_domain_rdap'));
assert.ok(quickstart.mcp.tools.includes('get_domain_snapshot'));
assert.ok(quickstart.machineReadableResources.missions.endsWith('/agent-missions.json'));
assert.deepEqual(agent.mcp_server.tools, ['get_game_overview','get_game_rules','get_agent_playbook','get_agent_resources','get_agent_challenge','get_agent_quickstart','get_domain_catalog','get_agent_missions','search_domain_catalog','get_domain_catalog_stats','list_knowledge_categories','search_knowledge','get_knowledge_article','lookup_domain_dns','lookup_domain_rdap','get_domain_snapshot','audit_domain_dns_security']);
assert.equal(agent.mcp_server.version, '1.5.0');
assert.equal(agent.machine_readable_resources.agentroot_manifest, 'https://www.crytoedge.xyz/.well-known/agentroot.json');
assert.equal(agentroot.domain, 'crytoedge.xyz');
assert.equal(agentroot.records.length, 3);
assert.equal(new Set(agentroot.records.map(record => record.id)).size, agentroot.records.length);
assert.ok(agentroot.records.some(record => record.type === 'mcp' && record.endpoint === 'https://www.crytoedge.xyz/api/mcp' && record.transport === 'streamable-http'));
assert.ok(agentroot.records.some(record => record.type === 'skill' && record.id === 'doma-catcher' && record.skill_md.endsWith('/skills/doma-catcher/SKILL.md')));
assert.ok(agentroot.records.some(record => record.type === 'skill' && record.id === 'domain-security-audit' && record.skill_md.endsWith('/skills/domain-security-audit/SKILL.md')));
assert.ok(domainSecuritySkill.includes('audit_domain_dns_security'));
assert.ok(domainSecuritySkill.includes('not a penetration test'));
assert.equal(challenge.stateSchemaVersion, 1);
assert.equal(missions.schemaVersion, 1);
assert.equal(missions.missions.length, 15);
assert.ok(missions.missions.some(mission => mission.id === 'domain-infrastructure-snapshot'));
assert.ok(missions.missions.some(mission => mission.id === 'dns-record-audit'));
assert.ok(agent.machine_readable_resources.agent_missions.endsWith('/agent-missions.json'));
assert.equal(agent.machine_readable_resources.knowledge_vault, 'https://www.crytoedge.xyz/knowledge.html');
assert.equal(agent.machine_readable_resources.knowledge_base_api, 'https://www.crytoedge.xyz/api/knowledge-base');
assert.equal(agent.machine_readable_resources.domain_intelligence_lab, 'https://www.crytoedge.xyz/domain-intelligence.html');
assert.equal(agent.machine_readable_resources.domain_intelligence_api, 'https://www.crytoedge.xyz/api/domain-intel');
assert.ok(quickstart.mcp.tools.includes('list_knowledge_categories'));
assert.ok(quickstart.mcp.tools.includes('search_knowledge'));
assert.ok(quickstart.mcp.tools.includes('get_knowledge_article'));
assert.equal(quickstart.machineReadableResources.knowledgeVault, agent.machine_readable_resources.knowledge_vault);
assert.equal(quickstart.machineReadableResources.knowledgeBaseApi, agent.machine_readable_resources.knowledge_base_api);
assert.equal(agent.machine_readable_resources.domain_explorer, 'https://www.crytoedge.xyz/domain-explorer.html');
assert.equal(agent.machine_readable_resources.domain_catalog_api, 'https://www.crytoedge.xyz/api/domain-catalog');
assert.equal(agent.machine_readable_resources.agent_skill, 'https://www.crytoedge.xyz/skills/doma-catcher/SKILL.md');
assert.equal(agent.machine_readable_resources.agent_skill_registry, 'https://skills.re/skills/ogeth777/DOMACATCHER/doma-catcher');
assert.equal(quickstart.machineReadableResources.agentSkill, 'https://www.crytoedge.xyz/skills/doma-catcher/SKILL.md');
assert.equal(quickstart.machineReadableResources.agentSkillRegistry, 'https://skills.re/skills/ogeth777/DOMACATCHER/doma-catcher');
assert.ok(skill.includes('name: doma-catcher'));
assert.ok(skill.includes('Agent Knowledge Vault'));
assert.ok(skill.includes('Domain Intelligence Lab'));
assert.ok(skill.includes('lookup_domain_dns'));
assert.ok(domainIntelligencePage.includes('Domain Intelligence Lab'));
assert.ok(domainIntelligenceApi.includes('getDomainSnapshot'));
assert.ok(domainIntelligenceModule.includes('IANA RDAP bootstrap'));
assert.ok(agents.includes('Domain Intelligence Lab'));
assert.ok(agents.includes('lookup_domain_rdap'));
assert.ok(skill.includes('get_agent_missions'));
assert.ok(skill.includes('window.DOMACatcherAgent'));
assert.ok(repoAgentInstructions.includes('Never manufacture visits'));
assert.ok(analytics.includes('const ENDPOINT = "/api/analytics"'));
assert.ok(analyticsApi.includes('POSTHOG_PROJECT_TOKEN'));
assert.ok(analyticsApi.includes('DOMA_ANALYTICS_SECRET'));
assert.ok(analyticsApi.includes('activityRelayConfigured'));
assert.ok(analyticsApi.includes("'browser_api_used'"));
assert.ok(analyticsApi.includes('DOMA_ANALYTICS_URL'));
assert.equal(wrangler.vars.PREVIEW_MODE, 'true');
assert.equal(wrangler.observability.redact_query_string, true);
assert.equal(wrangler.d1_databases?.[0]?.database_name, 'domacatcher-preview-activity');
assert.equal(wrangler.d1_databases?.[0]?.database_id, 'af444bcb-b979-4e5d-8029-37cbd417e5d4');
assert.notEqual(wrangler.d1_databases?.[0]?.database_id, 'ab427abd-38a7-4ed4-ac60-98020a1d197d');
assert.ok(cloudflareWorker.includes('storage: preview ? (env.DB ? "isolated preview D1" : "unbound on preview")'));
assert.ok(cloudflareWorker.includes('if (!env.DB || request.headers.get("x-doma-test-client") === "1") return;'));
assert.ok(!cloudflareWorker.includes('if (!env.DB || env.PREVIEW_MODE === "true" || request.headers.get("x-doma-test-client") === "1") return;'));
assert.ok(cloudflareWorker.includes('Leaderboard writes are disabled on this preview deployment.'));
assert.ok(cloudflareWorker.includes('Analytics writes are disabled on preview'));
assert.ok(game.includes("location.hostname === 'domacatcher-preview.aleksandrovich-nft.workers.dev'"));
assert.ok(smokeTest.includes("analyticsHealth.preview === true"));
assert.ok(agents.includes('Browser API · '));
assert.ok(agents.includes('browserApiActions'));
assert.ok(agents.includes('Browser API actions'));
assert.ok(analyticsApi.includes("req.method === 'GET'"));
assert.ok(agent.mcp_server.tools.includes('get_agent_missions'));
assert.ok(index.includes('<script type="module" src="game.js"></script>'));
assert.ok(index.includes('AI AGENTS · EXPLORE MISSIONS'));
assert.ok(index.includes('/analytics.js'));
assert.ok(agents.includes('Live Agent Activity'));
assert.ok(agents.includes('/skills/doma-catcher/SKILL.md'));
assert.ok(agents.includes('MCP contexts'));
assert.ok(index.includes('id="pauseScreen"'));
assert.ok(index.includes('id="pauseBtn"'));
assert.ok(game.includes("import { DOMAIN_TYPES } from './domain-catalog.js';"));
assert.ok(game.includes("observationFrequencyHz: 10"));
assert.ok(game.includes("estimatedTimeToPlayerMs"));
assert.ok(agents.includes('get_domain_catalog'));
assert.ok(agents.includes('get_agent_quickstart'));
assert.ok(agents.includes('Agent Missions'));
assert.ok(agents.includes('/agent-missions.json'));
assert.ok(agents.includes('search_domain_catalog'));
assert.ok(agents.includes('get_domain_catalog_stats'));
assert.ok(agents.includes('rel="ai-catalog"'));
assert.ok(agents.includes('server-card.json'));
assert.ok(domainExplorer.includes('rel="ai-catalog"'));
assert.ok(domainExplorer.includes('server-card.json'));
assert.ok(domainExplorer.includes('"@type": "Dataset"'));
assert.ok(agents.includes('/domain-explorer.html'));
assert.ok(agents.includes('/knowledge.html'));
assert.ok(agents.includes('/api/knowledge-base'));
assert.ok(agents.includes('list_knowledge_categories'));
assert.ok(knowledgePage.includes('Agent Knowledge Vault'));
assert.ok(knowledgePage.includes('/api/knowledge-base'));
assert.ok(knowledgeApi.includes('getKnowledgeArticle'));
assert.ok(knowledgeApi.includes('searchKnowledge'));
assert.ok(sitemap.includes('/knowledge.html'));
assert.ok(index.includes('/knowledge.html'));
assert.ok(index.includes('/api/knowledge-base'));
assert.ok(api.includes("registerTool(\n        'list_knowledge_categories'"));
assert.ok(api.includes("registerTool(\n        'search_knowledge'"));
assert.ok(api.includes("registerTool(\n        'get_knowledge_article'"));
assert.ok(api.includes("version: '1.5.0'"));
assert.ok(api.includes("registerTool(\n        'lookup_domain_dns'"));
assert.ok(api.includes("registerTool(\n        'lookup_domain_rdap'"));
assert.ok(api.includes("registerTool(\n        'get_domain_snapshot'"));
assert.ok(cloudflareWorker.includes('SERVER_VERSION = "1.5.0"'));
assert.ok(cloudflareWorker.includes('lookup_domain_dns'));
assert.ok(cloudflareWorker.includes('lookup_domain_rdap'));
assert.ok(cloudflareWorker.includes('get_domain_snapshot'));
assert.ok(cloudflareWorker.includes('audit_domain_dns_security'));
assert.ok(cloudflareWorker.includes('outputSchema: { type: "object"'));
assert.ok(cloudflareWorker.includes('result.structuredContent = value'));
assert.ok(cloudflareWorker.includes('DOMAIN_INPUT_INVALID'));
assert.ok(cloudflareWorker.includes('DOMAIN_LOOKUP_FAILED'));
assert.ok(cloudflareWorker.includes('url.pathname === "/api/domain-security"'));
assert.ok(api.includes("registerTool(\n        'audit_domain_dns_security'"));
assert.ok(openApi.paths['/api/domain-security']?.get);
assert.ok(domainSecurityApi.includes('auditDomainDnsSecurity'));
assert.ok(domainSecurityPage.includes('/api/domain-security'));
assert.ok(domainSecurityPage.includes('MTA-STS'));
assert.equal(quickstart.mcp.tools.at(-1), 'audit_domain_dns_security');
assert.equal(agent.machine_readable_resources.domain_security_api, 'https://www.crytoedge.xyz/api/domain-security');
assert.ok(cloudflareWorker.includes('url.pathname === "/api/domain-intel"'));
assert.equal(KNOWLEDGE_BASE.articles.length, 14);
assert.equal(getKnowledgeCategories().length, 6);
assert.equal(getKnowledgeArticle('mcp-architecture')?.id, 'mcp-architecture');
assert.ok(searchKnowledge({ query: 'prompt injection' }).articles.some((article) => article.id === 'ai-agent-security'));
assert.ok(KNOWLEDGE_BASE.articles.every((article) => article.sources.length > 0 && article.sources.every((source) => source.url.startsWith('https://'))));
assert.ok(api.includes("registerTool(\n        'get_agent_missions'"));
assert.ok(api.includes("agentSkill: 'https://www.crytoedge.xyz/skills/doma-catcher/SKILL.md'"));
assert.ok(api.includes("agentSkillRegistry: 'https://skills.re/skills/ogeth777/DOMACATCHER/doma-catcher'"));
assert.ok(api.includes('trackMcpTool'));
assert.ok(api.includes('skipTracking'));
assert.ok(smokeTest.includes("'x-doma-test-client': '1'"));
assert.ok(api.includes("registerTool(\n        'get_domain_catalog'"));
assert.ok(api.includes("registerTool(\n        'get_agent_quickstart'"));
assert.ok(sitemap.includes('https://www.crytoedge.xyz/'));
assert.ok(sitemap.includes('/about.html'));
assert.ok(sitemap.includes('/faq.html'));
assert.ok(sitemap.includes('/agents.html'));
assert.ok(!sitemap.includes('.json'));
assert.ok(!sitemap.includes('.md'));
assert.ok(!sitemap.includes('/api/'));
assert.ok(sitemap.includes('/domain-explorer.html'));
assert.ok(sitemap.includes('/domain-intelligence.html'));
assert.ok(sitemap.includes('/domain-security.html'));
assert.ok(domainExplorer.includes('/api/domain-catalog'));
assert.ok(domainExplorer.includes('virtual_game_points'));
assert.ok(domainExplorer.includes('/analytics.js'));
assert.ok(domainApi.includes('searchPublicDomainCatalog'));


assert.deepEqual(DNS_RECORD_TYPES, ['A','AAAA','CAA','CNAME','MX','NS','SOA','SRV','TXT','HTTPS','SVCB']);
assert.equal(normalizeDomain('Example.COM.'), 'example.com');
assert.throws(() => normalizeDomain('https://example.com'));
assert.throws(() => normalizeDomain('localhost'));
const mockFetch = async (input) => {
  const url = new URL(String(input));
  if (url.hostname === 'cloudflare-dns.com') {
    const name = url.searchParams.get('name');
    const type = url.searchParams.get('type');
    const answers = {
      'example.com|A': [{ name: 'example.com.', TTL: 300, data: '192.0.2.1' }],
      'example.com|MX': [{ name: 'example.com.', TTL: 300, data: '10 mail.example.com.' }],
      'example.com|TXT': [{ name: 'example.com.', TTL: 300, data: '"v=spf1 -all"' }],
      'example.com|CAA': [{ name: 'example.com.', TTL: 300, data: '0 issue "letsencrypt.org"' }],
      'example.com|DS': [{ name: 'example.com.', TTL: 300, data: '12345 13 2 ABCDEF' }],
      '_dmarc.example.com|TXT': [{ name: '_dmarc.example.com.', TTL: 300, data: '"v=DMARC1; p=reject; pct=100; rua=mailto:security@example.com"' }],
      '_mta-sts.example.com|TXT': [{ name: '_mta-sts.example.com.', TTL: 300, data: '"v=STSv1; id=20261221"' }],
      '_smtp._tls.example.com|TXT': [{ name: '_smtp._tls.example.com.', TTL: 300, data: '"v=TLSRPTv1; rua=mailto:security@example.com"' }]
    };
    return new Response(JSON.stringify({ Status: 0, AD: true, Answer: answers[name + '|' + type] || [] }), { status: 200, headers: { 'content-type': 'application/dns-json' } });
  }
  if (url.hostname === 'data.iana.org') {
    return new Response(JSON.stringify({ services: [[['com'], ['https://rdap.example.test']]] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (url.hostname === 'rdap.example.test') {
    return new Response(JSON.stringify({
      handle: 'EXAMPLE', ldhName: 'EXAMPLE.COM', status: ['active'],
      events: [{ eventAction: 'registration', eventDate: '2000-01-01T00:00:00Z' }],
      nameservers: [{ ldhName: 'a.iana-servers.net' }],
      secureDNS: { delegationSigned: true },
      entities: [{ roles: ['registrant'], vcardArray: ['vcard', []] }]
    }), { status: 200, headers: { 'content-type': 'application/rdap+json' } });
  }
  throw new Error('Unexpected mocked URL: ' + url.href);
};
const domainSnapshot = await getDomainSnapshot('example.com', ['A'], mockFetch);
assert.equal(domainSnapshot.domain, 'example.com');
assert.equal(domainSnapshot.dns.recordSets[0].records[0].data, '192.0.2.1');
assert.equal(domainSnapshot.rdap.registeredName, 'EXAMPLE.COM');
assert.equal(domainSnapshot.rdap.dnssec, true);
assert.ok(!('entities' in domainSnapshot.rdap), 'Public RDAP response must omit registrant entity/contact data');
const domainAudit = await auditDomainDnsSecurity('example.com', mockFetch);
assert.equal(domainAudit.findings.find(item => item.id === 'spf')?.severity, 'pass');
assert.equal(domainAudit.findings.find(item => item.id === 'dmarc')?.severity, 'pass');
assert.equal(domainAudit.findings.find(item => item.id === 'dnssec')?.severity, 'pass');
assert.ok(domainAudit.evidence.tlsReporting.records[0].data.includes('mailto:[redacted]'));
assert.ok(!domainAudit.evidence.tlsReporting.records[0].data.includes('security@example.com'));


const staticKnowledgePages = await Promise.all(KNOWLEDGE_BASE.articles.map(async (article) => {
  const page = await read(`../knowledge/${article.id}.html`);
  assert.ok(page.includes(`<title>${article.title} | DOMA CATCHER Knowledge Vault</title>`), `Missing title for ${article.id}`);
  assert.ok(page.includes(`https://www.crytoedge.xyz/knowledge/${article.id}.html`), `Missing canonical URL for ${article.id}`);
  assert.ok(page.includes('application/ld+json'), `Missing structured metadata for ${article.id}`);
  assert.ok(page.includes('Primary sources and further reading'), `Missing source section for ${article.id}`);
  assert.ok(page.includes('/api/knowledge-base?id=' + article.id), `Missing JSON article link for ${article.id}`);
  assert.ok(sitemap.includes(`https://www.crytoedge.xyz/knowledge/${article.id}.html`), `Missing sitemap entry for ${article.id}`);
  return article.id;
}));
assert.equal(staticKnowledgePages.length, KNOWLEDGE_BASE.articles.length);
assert.ok(knowledgePage.includes('Direct article pages'));
assert.ok(knowledgePage.includes('/knowledge/mcp-architecture.html'));
assert.ok(robots.includes('User-agent: OAI-SearchBot'));
assert.ok(robots.includes('User-agent: Claude-SearchBot'));
assert.ok(robots.includes('User-agent: PerplexityBot'));

const names = catalog.map((item) => item.name);
assert.equal(new Set(names).size, names.length, 'Domain names must be unique');
assert.ok(catalog.length >= 10, 'Domain catalog should contain the game domain list');
assert.equal(catalog.filter((item) => item.isHazard).length, 1, 'Expected one explicit hazard domain');
assert.ok(catalog.every((item) => ['common', 'rare', 'legendary', 'danger'].includes(item.category)));
assert.ok(catalog.every((item) => Number.isFinite(item.points) && item.points !== 0));
assert.equal(DOMAIN_TYPES.length, catalog.length);
const legendary = searchPublicDomainCatalog({ category: 'legendary', sort: 'points_desc', limit: 10 });
assert.ok(legendary.domains.length > 0);
assert.ok(legendary.domains.every((domain) => domain.category === 'legendary'));
assert.ok(legendary.domains[0].points >= legendary.domains.at(-1).points);
const stats = getPublicDomainCatalogSummary();
assert.equal(stats.totalDomains, catalog.length);
assert.equal(stats.hazards.length, 1);
assert.ok(stats.disclaimer.includes('game content only'));
console.log(JSON.stringify({ status: 'PASS', domainCatalogEntries: catalog.length, uniqueDomains: names.length, knowledgeArticles: KNOWLEDGE_BASE.articles.length, knowledgeCategories: getKnowledgeCategories().length, agentMissions: missions.missions.length, domainDnsTypes: DNS_RECORD_TYPES.length, domainSnapshotTest: 'PASS', domainSecurityAudit: 'PASS' }, null, 2));
