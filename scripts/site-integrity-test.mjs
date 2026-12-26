import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DOMAIN_TYPES, getPublicDomainCatalog, searchPublicDomainCatalog, getPublicDomainCatalogSummary } from '../domain-catalog.js';
import { KNOWLEDGE_BASE, getKnowledgeArticle, getKnowledgeCategories, searchKnowledge } from '../knowledge-base.js';
import { auditDomainDnsSecurity, DNS_RECORD_TYPES, isDomainInputError, lookupDomainDns } from '../domain-intelligence.js';
import { compareDomainSnapshots, monitorDomainChanges } from '../domain-watchlist.js';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const parseJson = async (path) => JSON.parse(await read(path));

const agent = await parseJson('../agent.json');
const quickstart = await parseJson('../agent-quickstart.json');
const challenge = await parseJson('../agent-challenge.json');
const missions = await parseJson('../agent-missions.json');
const skill = await read('../skills/doma-catcher/SKILL.md');
const repoAgentInstructions = await read('../AGENTS.md');
const analytics = await read('../analytics.js');
const analyticsApi = await read('../api/analytics.js');
const smokeTest = await read('../scripts/mcp-smoke-test.mjs');
const agentFeedWorker = await read('../workers/agent-feed/worker.js');
const catalog = getPublicDomainCatalog();
const index = await read('../index.html');
const globalTheme = await read('../theme.css');
const globalThemeScript = await read('../theme.js');
const faq = await read('../faq.html');

const agents = await read('../agents.html');
const game = await read('../game.js');
const api = await read('../api/mcp.js');
const apiSource = await read('../api/mcp.js');
const agentResourcesBlock = apiSource.match(/agentResources:\s*\{([\s\S]*?)\n\s*\}\s*\n\};/);
assert.ok(agentResourcesBlock, 'MCP overview must expose one agentResources object');
const agentResourceKeys = [...agentResourcesBlock[1].matchAll(/^\s*([A-Za-z_$][\w$]*):/gm)].map((match) => match[1]);
assert.equal(new Set(agentResourceKeys).size, agentResourceKeys.length, 'MCP agentResources must not contain duplicate keys');
assert.deepEqual(agentResourceKeys, [
  'guide', 'manifest', 'llms', 'liveGame', 'quickstart', 'challenge', 'missions',
  'agentSkill', 'agentSkillRegistry', 'mcpRegistryManifest', 'mcpRegistryListing',
  'activity', 'activityFeed', 'activityStats', 'mcpEndpoint', 'domainExplorer',
  'domainCatalogApi', 'knowledgeVault', 'knowledgeBaseApi', 'domainIntelligenceLab',
  'domainIntelligenceApi', 'domainSecurityAudit', 'domainSecurityApi', 'domainWatchlist', 'domainApiContract',
  'openApiSpec', 'serverVersion', 'toolCount'
], 'MCP agentResources keys must remain complete and ordered');
const packageManifest = await parseJson('../package.json');
const sitemap = await read('../sitemap.xml');
const agentSitemap = await read('../agent-sitemap.xml');
const robots = await read('../robots.txt');
const domainExplorer = await read('../domain-explorer.html');
const domainApi = await read('../api/domain-catalog.js');
const domainIntelApi = await read('../api/domain-intel.js');
const domainSecurityApi = await read('../api/domain-security.js');
const domainHelper = await read('../domain-intelligence.js');
const domainIntelPage = await read('../domain-intelligence.html');
const domainSecurityPage = await read('../domain-security.html');
const domainWatchlistPage = await read('../domain-watchlist.html');
const securityPage = await read('../security.html');
const domainWatchlistSource = await read('../domain-watchlist.js');
const domainApiContract = await parseJson('../domain-api.json');
const openApiSpec = await parseJson('../openapi.json');
const serverManifest = await parseJson('../server.json');
const serverCard = await parseJson('../.well-known/mcp/server-card.json');
const aiCatalog = await parseJson('../.well-known/ai-catalog.json');
const poppyDiscovery = await parseJson('../.well-known/poppy.json');
const ard = await parseJson('../.well-known/ard.json');
const llms = await read('../llms.txt');
const readme = await read('../README.md');
const knowledgePage = await read('../knowledge.html');
const knowledgeIndex = await parseJson('../knowledge-articles.json');

const knowledgeApi = await read('../api/knowledge-base.js');
const mcpWorkflow = await read('../.github/workflows/mcp-smoke-test.yml');
const publishWorkflow = await read('../.github/workflows/publish-mcp-registry.yml');

assert.equal(poppyDiscovery.protocol_version, '1.0');
assert.equal(poppyDiscovery.organization.name, 'DOMA CATCHER');
assert.equal(poppyDiscovery.organization.domain, 'www.crytoedge.xyz');
assert.ok(poppyDiscovery.web && poppyDiscovery.web.disabled !== true, 'Poppy must allow ordinary signed-out website browsing');
assert.ok(!poppyDiscovery.auth, 'Poppy must not imply OAuth sign-in that is not implemented');
assert.ok(!poppyDiscovery.tasks, 'Poppy must not advertise an unimplemented task endpoint');
assert.ok(!poppyDiscovery.web.browser_session_endpoint, 'Poppy must not advertise an unimplemented browser-session join endpoint');
assert.ok(poppyDiscovery.apis.some((api) => api.type === 'mcp' && api.url === 'https://www.crytoedge.xyz/api/mcp' && api.description.includes('D3 policy')));
assert.ok(poppyDiscovery.apis.some((api) => api.type === 'openapi' && api.url === 'https://www.crytoedge.xyz/openapi.json'));
assert.equal(agent.name, 'DOMA CATCHER');
assert.equal(agent.website, 'https://www.crytoedge.xyz/');
const homepageHead = index.match(/<head>([\s\S]*?)<\/head>/i)?.[1] || '';
const homepageLinks = [...homepageHead.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => tag.replace(/\s+/g, ' ').trim());
const uniqueHomepageLinks = new Set(homepageLinks.map((tag) => (tag.match(/\brel=["']([^"']+)/i)?.[1] || '') + '|' + (tag.match(/\bhref=["']([^"']+)/i)?.[1] || '')));
assert.equal(uniqueHomepageLinks.size, homepageLinks.length, 'Homepage head must not contain duplicate rel/href declarations');
assert.equal(agent.access.scope, 'gameplay_and_separately_policy_gated_mcp');
assert.equal(agent.access.gameplay.free, true);
assert.equal(agent.access.mcp.access_policy.includes('D3 policy'), true);
assert.equal(agent.mcp_server.access.access_mode, 'd3_policy_gated');
assert.deepEqual(agent.mcp_server.access.observed_http_statuses, [200, 402]);
assert.equal(agent.mcp_server.access.payment_required, 'conditional');
assert.equal(agent.mcp_server.access.no_payment_tool_call_verified, false);
assert.equal(agent.mcp_server.access.automatic_payment_allowed, false);
assert.equal(quickstart.safety.scope, 'gameplay_only');
assert.equal(quickstart.mcp.accessStatus.accessMode, 'D3 policy-gated');
assert.deepEqual(quickstart.mcp.accessStatus.observedHttpStatuses, [200, 402]);
assert.equal(quickstart.mcp.accessStatus.paymentRequired, 'conditional');
assert.equal(quickstart.mcp.accessStatus.noPaymentToolCallVerified, false);
assert.equal(quickstart.mcp.accessStatus.automaticPaymentAllowed, false);
assert.ok(readme.includes('HTTP 402') && !readme.includes('without payment approval'));
assert.ok(llms.includes('HTTP 402') && !llms.includes('returned HTTP 200 without a payment prompt'));
assert.ok(skill.includes('HTTP 402') && !skill.includes('without payment approval'));
assert.ok(agents.includes('HTTP 402') && !agents.includes('without payment approval'));
assert.ok(faq.includes('Is the production MCP endpoint free?') && faq.includes('HTTP 402'));
assert.equal(serverManifest.version, '1.6.0');
assert.equal(agent.mcp_server.version, serverManifest.version);
assert.equal(serverCard.version, serverManifest.version);
assert.equal(aiCatalog.entries.find((entry) => entry.identifier === 'urn:air:crytoedge.xyz:mcp:doma-catcher')?.version, serverManifest.version);
assert.equal(agent.mcp_server.tools.length, 18);
assert.equal(agent.mcp_tool_count, 18);
assert.ok(agent.mcp_server.tools.includes('monitor_domain_changes'));
assert.equal(agent.machine_readable_resources.domain_watchlist, 'https://www.crytoedge.xyz/domain-watchlist.html');
assert.equal(quickstart.mcp.tools.length, agent.mcp_server.tools.length);
assert.equal(quickstart.mcp.serverVersion, serverManifest.version);
assert.equal(quickstart.mcp.toolCount, agent.mcp_server.tools.length);
assert.equal(quickstart.missionsCount, missions.missions.length);
assert.ok(quickstart.domainIntelligence.repeatUsage?.endpoint === 'https://www.crytoedge.xyz/api/domain-intel', 'Quickstart must expose the no-MCP repeat-visit endpoint');
assert.ok(securityPage.includes('Security & Privacy Overview') && securityPage.includes('pseudonymous') && securityPage.includes('leaderboard service'), 'Security page must document the real data flows');
assert.ok(analytics.includes("window.manageDomaAnalyticsConsent") && analytics.includes('navigator.doNotTrack !== "1"'), "Analytics consent must be revocable and respect Do Not Track");
assert.ok(securityPage.includes("Manage analytics choice"), "Security page must expose an analytics consent control");
assert.ok(index.includes('href="/security.html"') && agents.includes('href="/security.html"') && llms.includes('https://www.crytoedge.xyz/security.html'), 'Security overview must be discoverable from human and agent entry points');
assert.ok(sitemap.includes('https://www.crytoedge.xyz/security.html') && agentSitemap.includes('https://www.crytoedge.xyz/security.html'), 'Security overview must be discoverable in both sitemaps');
assert.equal(quickstart.domainIntelligence.repeatUsage?.serverStoresBaseline, false);
assert.equal(quickstart.machineReadableResources?.securityOverview, 'https://www.crytoedge.xyz/security.html');
assert.equal(quickstart.domainIntelligence.repeatUsage?.backgroundPolling, false);
assert.ok(quickstart.domainIntelligence.repeatUsage?.failurePolicy.includes('Keep the previous baseline'));
for (const tool of agent.mcp_server.tools) assert.ok(llms.includes('- `' + tool + '`'), 'llms.txt must document ' + tool);
const homepageDescription = index.match(/<meta name="description" content="([^"]+)"/i)?.[1] || '';
assert.ok(homepageDescription.length > 0 && homepageDescription.length <= 160, 'Homepage meta description should be concise');
assert.ok(!index.includes('href="/api/mcp"'), 'Homepage must not link to POST-only MCP endpoint as a normal page');
assert.ok(index.includes('href="/agents.html#mcp"'), 'Homepage should link to MCP connection instructions');
assert.ok(globalTheme.includes('--ce-cyan:#22D3EE') && globalTheme.includes('--ce-violet:#8B5CF6'), 'Shared design tokens must preserve the approved Web3 accent colors');
assert.ok(globalTheme.includes("font-family:'Inter'") && globalTheme.includes("font-family:'Space Grotesk'"), 'Shared theme must define Inter body text and Space Grotesk display typography');
assert.ok(globalTheme.includes('.ce-global-nav') && globalTheme.includes('backdrop-filter:blur'), 'Shared theme must include the glass navigation and card treatment');
for (const page of [
  '../index.html','../about.html','../agents.html','../domain-explorer.html','../domain-intelligence.html',
  '../domain-security.html','../domain-watchlist.html','../faq.html','../knowledge.html','../market-charts.html',
  '../knowledge/ai-agent-security.html','../knowledge/cloudflare-edge-computing.html','../knowledge/data-provenance-verification.html',
  '../knowledge/defi-risk-map.html','../knowledge/dns-resolution.html','../knowledge/ens-and-decentralized-names.html',
  '../knowledge/erc-token-standards.html','../knowledge/mcp-architecture.html','../knowledge/openapi-jsonld-interoperability.html',
  '../knowledge/rdap-registration-data.html','../knowledge/reliable-http-apis.html','../knowledge/smart-contract-risk-map.html',
  '../knowledge/token-research-framework.html','../knowledge/wallet-signing-safety.html'
]) {
  const pageHtml = await read(page);
  assert.ok(pageHtml.includes('href="/theme.css"') && pageHtml.includes('src="/theme.js"'), page + ' must use the shared design system and navigation');
}
for (const label of ['Research','Monitor','Agents','More','Play DOMA CATCHER']) {
  assert.ok(globalThemeScript.includes(label), 'Shared navigation must contain ' + label);
}

assert.ok(index.includes('id="crytoedge-game-layout-fix"'), 'Homepage must use the final game-first layout rules');
assert.ok(index.includes('#startScreen.overlay-screen.active'), 'Start screen must reserve space below the game status bar');
assert.ok(index.includes('#game-container{position:relative'), 'Game container must own the available viewport space');
assert.ok(game.includes('canvas.getBoundingClientRect()'), 'Canvas sizing must use the actual game viewport, not the browser window');
assert.ok(game.includes('e.clientX - bounds.left'), 'Pointer controls must account for the canvas horizontal offset');
assert.ok(!index.includes('aiPilotHudBtn') && !index.includes('aiPlayBtn'), 'AI Pilot UI must be removed from the game');
assert.ok(!/aiPilot|startAiPilot|stopAiPilot|getAiPilotStatus|AI PILOT|LET AI PLAY/i.test(game), 'AI Pilot implementation and browser API must be removed');
assert.ok(!quickstart.browser.aiPilot, 'Agent quickstart must not advertise AI Pilot');
assert.ok(!skill.includes('startAiPilot') && !skill.includes('AI PILOT'), 'Game skill must document explicit manual/agent controls only');
assert.ok(!api.includes('startAiPilot') && !api.includes('getAiPilotStatus'), 'MCP quickstart must not advertise removed AI Pilot methods');
assert.ok(faq.includes('Does DOMA CATCHER provide an MCP server for AI agents?'));
assert.ok(faq.includes('Can AI agents play DOMA CATCHER through MCP?'));
assert.ok(serverManifest.description.length <= 100);
assert.equal(quickstart.project.url, agent.website);
assert.equal(challenge.website, agent.website);
assert.equal(quickstart.browser.global, 'window.DOMACatcherAgent');
assert.equal(quickstart.mcp.endpoint, 'https://www.crytoedge.xyz/api/mcp');
assert.ok(!packageManifest.dependencies['@d3-inc/d3-dna-vercel-middleware'], 'Unused Vercel-only D3 middleware must not remain in the Cloudflare project');
assert.ok(api.includes("import AGENT_MISSIONS from '../agent-missions.json' with { type: 'json' };"), 'MCP route must use the shared agent mission manifest');
assert.ok(api.includes('createMcpHandler'), 'MCP route must expose the Streamable HTTP protocol handler');
assert.ok(quickstart.mcp.tools.includes('get_agent_missions'));
assert.ok(quickstart.mcp.tools.includes('search_domain_catalog'));
assert.ok(quickstart.mcp.tools.includes('get_domain_catalog_stats'));
assert.ok(quickstart.machineReadableResources.missions.endsWith('/agent-missions.json'));
assert.deepEqual(agent.mcp_server.tools, ['get_game_overview','get_game_rules','get_agent_playbook','get_agent_resources','get_agent_challenge','get_agent_quickstart','get_domain_catalog','get_agent_missions','search_domain_catalog','get_domain_catalog_stats','list_knowledge_categories','search_knowledge','get_knowledge_article','lookup_domain_dns','lookup_domain_rdap','get_domain_snapshot','audit_domain_dns_security','monitor_domain_changes']);
assert.equal(challenge.stateSchemaVersion, 1);
assert.equal(missions.schemaVersion, 1);
assert.equal(missions.missions.length, 4);
assert.deepEqual(missions.missions.map((mission) => mission.id), [
  'domain-dns-rdap-snapshot',
  'dns-email-security-evidence',
  'corroborate-domain-evidence',
  'monitor-domain-changes'
]);
assert.equal(agent.agent_mission_count, 4);
assert.ok(!agent.discovery.mcp_server_card_alternate, 'Do not advertise the removed extensionless MCP Server Card alias');
assert.ok(!llms.includes('sixteen safe') && !llms.includes('sixteen structured'), 'Machine-readable overview must not advertise the retired 16-mission catalog');
assert.ok(repoAgentInstructions.includes('exactly four core domain workflows'));
assert.deepEqual(agent.agent_tasks.map((task) => task.id), [
  'research_domain_dns_rdap',
  'review_domain_dns_security',
  'corroborate_domain_evidence',
  'monitor_domain_changes'
]);
assert.equal(missions.missions.find((mission) => mission.id === 'monitor-domain-changes')?.mcpTool, 'monitor_domain_changes');
assert.equal(missions.missions.find((mission) => mission.id === 'monitor-domain-changes')?.startUrl, 'https://www.crytoedge.xyz/domain-watchlist.html');
assert.ok(llms.includes('four focused, read-only domain workflows'));
assert.ok(agent.machine_readable_resources.agent_missions.endsWith('/agent-missions.json'));
assert.equal(agent.machine_readable_resources.knowledge_vault, 'https://www.crytoedge.xyz/knowledge.html');
assert.equal(agent.machine_readable_resources.knowledge_base_api, 'https://www.crytoedge.xyz/api/knowledge-base');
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
assert.ok(skill.includes('get_agent_missions'));
assert.ok(skill.includes('monitor_domain_changes'));
assert.ok(skill.includes('baselineForNextRun'));
assert.ok(skill.includes('four core domain missions'));
assert.ok(readme.includes('eighteen tools'));
const readmeToolsSection = readme.slice(readme.indexOf('The server is read-only and exposes'), readme.indexOf('## MCP endpoint smoke test'));
assert.equal((readmeToolsSection.match(/^- /gm) || []).length, 18, 'README must list each of the 18 MCP tools exactly once');
assert.equal((readmeToolsSection.match(/monitor_domain_changes/g) || []).length, 1, 'README must not duplicate the Watchlist MCP tool');
const llmsWatchlistSection = llms.slice(llms.indexOf('## Repeatable Domain Watchlist'), llms.indexOf('## Agent Knowledge Vault'));
assert.equal((llmsWatchlistSection.match(/monitor_domain_changes/g) || []).length, 1, 'llms.txt must describe the Watchlist MCP tool once within its dedicated section');
const sitemapUrls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
assert.equal(new Set(sitemapUrls).size, sitemapUrls.length, 'Sitemap must not contain duplicate URLs');
assert.equal((sitemap.match(/<lastmod>/g) || []).length, sitemapUrls.length, 'Every sitemap URL must have exactly one lastmod');
assert.ok(agentSitemap.includes('https://www.crytoedge.xyz/'), 'Agent sitemap must include the live game homepage');
assert.ok(agentSitemap.includes('/domain-intelligence.html'), 'Agent sitemap must include domain research');
assert.ok(agentSitemap.includes('/domain-security.html'), 'Agent sitemap must include DNS security audit');
assert.ok(readme.includes('monitor_domain_changes'));
assert.ok(llms.includes('Implemented tool set: 18 read-only tools'));
assert.ok(llms.includes('monitor_domain_changes'));
assert.ok(quickstart.machineReadableResources.marketCharts === agent.machine_readable_resources.market_charts);
assert.ok(quickstart.machineReadableResources.marketDataManifest === agent.machine_readable_resources.market_data_manifest);
assert.ok(skill.includes('window.DOMACatcherAgent'));
assert.ok(repoAgentInstructions.includes('Never manufacture visits'));
assert.ok(analytics.includes('const ENDPOINT = "/api/analytics"'));
assert.ok(analyticsApi.includes('POSTHOG_PROJECT_TOKEN'));
assert.ok(analyticsApi.includes('DOMA_ANALYTICS_SECRET'));
assert.ok(analyticsApi.includes('activityRelayConfigured'));
assert.ok(analyticsApi.includes("'browser_api_used'"));
assert.ok(analyticsApi.includes('DOMA_ANALYTICS_URL'));
assert.ok(agents.includes('Browser API · '));
assert.ok(agents.includes('browserApiActions'));
assert.ok(agents.includes('Browser API actions'));
assert.ok(analyticsApi.includes("req.method === 'GET'"));
assert.ok(agent.mcp_server.tools.includes('get_agent_missions'));
assert.ok(index.includes('<script type="module" src="/game.js"></script>'));
assert.ok(index.includes('AI AGENTS · EXPLORE MISSIONS'));
assert.ok(index.includes('id="quickLeaderboardBtn"'));
assert.ok(!index.includes('openLeaderboardBtn'), 'Game menu must not include a separate leaderboard destination');
assert.ok(!game.includes('openLeaderboardBtn'), 'Leaderboard remains accessible through the game HUD only');
const menuStart = index.indexOf('<nav class="game-menu-links"');
const menuContentStart = index.indexOf('>', menuStart) + 1;
const menuEnd = index.indexOf('</nav>', menuStart);
const menuWorkflow = index.slice(menuContentStart, menuEnd);
assert.equal(menuWorkflow.split('class="game-menu-link').length - 1, 4, 'Game menu should contain four agent workflow destinations');
for (const phrase of ['Research a Domain', 'Audit DNS Security', 'Domain Watchlist · Return Here', 'Agent Hub']) assert.ok(menuWorkflow.includes(phrase), 'Agent return menu must include ' + phrase);
for (const phrase of ['How to Play', 'Leaderboard', 'Game Domain Explorer', 'Market Charts', 'Agent Missions']) assert.ok(!menuWorkflow.includes(phrase), 'Unnecessary destination must be removed from agent return menu: ' + phrase);
assert.ok(menuWorkflow.indexOf('Research a Domain') < menuWorkflow.indexOf('Audit DNS Security'));
assert.ok(menuWorkflow.indexOf('Audit DNS Security') < menuWorkflow.indexOf('Domain Watchlist'));
assert.ok(menuWorkflow.indexOf('Domain Watchlist') < menuWorkflow.indexOf('Agent Hub'));
assert.ok(menuWorkflow.includes('Save your DNS/RDAP baseline'));
assert.ok(index.includes('id="leaderboardScreen"'), 'Leaderboard dialog and game records must remain available');

assert.ok(index.includes('/analytics.js'));
assert.ok(agents.includes('Live Agent Activity'));
assert.ok(agents.includes('/skills/doma-catcher/SKILL.md'));
assert.ok(agents.includes('Identified MCP sessions'));
assert.ok(agents.includes('Calls without session ID'));
assert.ok(agents.includes('not a unique-agent count'));
const inlineAgentScripts = [...agents.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  .filter((match) => !/\bsrc\s*=/.test(match[1]) && !/application\/ld\+json/i.test(match[1]));
assert.equal(inlineAgentScripts.length, 2, 'Agent Hub should have exactly two inline scripts');
for (const [index, match] of inlineAgentScripts.entries()) {
  assert.doesNotThrow(() => new Function(match[2]), 'Agent Hub inline script ' + (index + 1) + ' must parse');
}

assert.ok(agents.includes("payment.priceUsd.toFixed(3)"), 'MCP HTTP 402 message must format the quoted price safely');
assert.ok(!agents.includes("+ payment.priceUsd : 'an unspecified amount'"), 'Agent Hub must not contain the old broken payment expression');
assert.equal(agents.split('const endpoint = "https://domacatcher-agent-feed').length - 1, 1, 'Agent activity feed should be included once');
assert.ok(agentFeedWorker.includes('mcpCallsWithoutSessionId'));
assert.ok(agentFeedWorker.includes("COUNT(DISTINCT session_hash)"));
assert.ok(agentFeedWorker.includes("source = 'mcp' AND event_name = 'mcp_tool_called'"));
assert.ok(agentFeedWorker.includes("Activity database unavailable"));
assert.ok(agentFeedWorker.includes("not a count of verified autonomous agents"));
assert.ok(readme.includes('workers/agent-feed/worker.js'));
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
assert.ok(agentSitemap.includes('<urlset'));
assert.ok(agentSitemap.includes('/skills/doma-catcher/SKILL.md'));
assert.ok(agentSitemap.includes('/skills/domain-security-audit/SKILL.md'));
assert.ok(agentSitemap.includes('/.well-known/agentroot.json'));
assert.ok(agentSitemap.includes('/.well-known/ai-catalog.json'));
assert.ok(agentSitemap.includes('/.well-known/ard.json'), 'Agent sitemap must include the Agent Discovery Record');
assert.ok(agentSitemap.includes('/.well-known/poppy.json'), 'Agent sitemap must include Poppy discovery metadata');
assert.ok(robots.includes('User-agent: Muse-PersonalAgent'), 'robots.txt must explicitly allow Meta Muse personal-agent browsing');
assert.equal(ard.specVersion, '1.0', 'Agent Discovery Record must declare the supported manifest spec version');
assert.equal(ard.host.displayName, 'DOMA CATCHER', 'Agent Discovery Record must identify the publishing host');
assert.ok(Array.isArray(ard.entries) && ard.entries.length > 0, 'Agent Discovery Record must contain discoverable entries');
assert.ok(ard.entries.some((entry) => entry.identifier === 'urn:air:crytoedge.xyz:mcp:doma-catcher' && entry.url === 'https://www.crytoedge.xyz/.well-known/mcp/server-card.json'), 'ARD must expose the DOMA CATCHER MCP server card');
assert.ok(ard.entries.find((entry) => entry.identifier === 'urn:air:crytoedge.xyz:mcp:doma-catcher')?.representativeQueries?.length > 0, 'ARD MCP entry must provide representative queries');
assert.ok(ard.entries.every((entry) => Array.isArray(entry.representativeQueries) && entry.representativeQueries.length >= 2), 'Every ARD entry must provide at least two representative queries for discovery');
assert.ok(robots.includes('Agentmap: https://www.crytoedge.xyz/.well-known/ard.json'), 'robots.txt must advertise the Agent Discovery Record');
assert.ok(agentSitemap.includes('/.well-known/mcp/server-card.json'));
assert.ok(agentSitemap.includes('/llms.txt'));
assert.ok(robots.includes('Sitemap: https://www.crytoedge.xyz/agent-sitemap.xml'));
assert.ok(index.includes('/knowledge.html'));
assert.ok(index.includes('/api/knowledge-base'));
assert.ok(api.includes("registerTool(\n        'list_knowledge_categories'"));
assert.ok(api.includes("registerTool(\n        'search_knowledge'"));
assert.ok(api.includes("registerTool(\n        'get_knowledge_article'"));
assert.ok(api.includes("version: '1.6.0'"));
assert.equal(KNOWLEDGE_BASE.articles.length, 14);
assert.equal(knowledgeIndex.totalArticles, KNOWLEDGE_BASE.articles.length);
assert.equal(knowledgeIndex.articles.length, KNOWLEDGE_BASE.articles.length);
assert.equal(agent.machine_readable_resources.knowledge_articles_index, 'https://www.crytoedge.xyz/knowledge-articles.json');
assert.equal(quickstart.machineReadableResources.knowledgeArticlesIndex, agent.machine_readable_resources.knowledge_articles_index);
assert.ok(aiCatalog.entries.some((entry) => entry.identifier === 'urn:air:crytoedge.xyz:data:knowledge-vault' && entry.url === agent.machine_readable_resources.knowledge_articles_index));
assert.ok(knowledgePage.includes('All Knowledge Vault articles'));
assert.ok(knowledgePage.includes('href="/agents.html#mcp"'));
assert.ok(!knowledgePage.includes('href="/api/mcp"'), 'Knowledge page must not link to the POST-only MCP endpoint as a normal webpage');
assert.ok(llms.includes('Standalone, indexable article pages'));
for (const item of knowledgeIndex.articles) {
  assert.ok(KNOWLEDGE_BASE.articles.some((article) => article.id === item.id), 'Knowledge index contains an unknown article: ' + item.id);
  assert.ok(sitemap.includes('/knowledge/' + item.id + '.html'), 'Sitemap is missing ' + item.id);
  assert.ok(llms.includes('/knowledge/' + item.id + '.html'), 'llms.txt is missing ' + item.id);
  const page = await read('../knowledge/' + item.id + '.html');
  const article = KNOWLEDGE_BASE.articles.find((entry) => entry.id === item.id);
  assert.ok(page.includes(article.title), 'Standalone page is missing article title: ' + item.id);
  assert.ok(page.includes('rel=\"canonical\" href=\"' + item.url + '\"'), 'Standalone page has incorrect canonical URL: ' + item.id);
  assert.ok(page.includes('application/ld+json'), 'Standalone page has no structured data: ' + item.id);
  assert.ok(page.includes('href="/agents.html#mcp"'));
  assert.ok(!page.includes('href="/api/mcp"'), 'Standalone article must not link directly to the POST-only MCP endpoint: ' + item.id);
}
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
assert.ok(sitemap.includes('/market-charts.html'));
assert.ok(llms.includes('Market Charts'));
assert.ok(serverCard.description.includes('18 read-only tools'));
assert.ok(domainExplorer.includes('/api/domain-catalog'));
assert.ok(domainExplorer.includes('virtual_game_points'));
assert.ok(domainExplorer.includes('/analytics.js'));
assert.ok(domainApi.includes('searchPublicDomainCatalog'));

assert.equal(agent.machine_readable_resources.domain_intelligence_lab, 'https://www.crytoedge.xyz/domain-intelligence.html');
assert.equal(agent.machine_readable_resources.domain_intelligence_api, 'https://www.crytoedge.xyz/api/domain-intel');
assert.equal(agent.machine_readable_resources.domain_security_audit, 'https://www.crytoedge.xyz/domain-security.html');
assert.equal(agent.machine_readable_resources.domain_security_api, 'https://www.crytoedge.xyz/api/domain-security');
assert.equal(agent.machine_readable_resources.domain_api_contract, 'https://www.crytoedge.xyz/domain-api.json');
assert.equal(quickstart.machineReadableResources.domainIntelligenceLab, agent.machine_readable_resources.domain_intelligence_lab);
assert.equal(quickstart.machineReadableResources.domainIntelligenceApi, agent.machine_readable_resources.domain_intelligence_api);
assert.equal(quickstart.machineReadableResources.domainSecurityAudit, agent.machine_readable_resources.domain_security_audit);
assert.equal(quickstart.machineReadableResources.domainSecurityApi, agent.machine_readable_resources.domain_security_api);
assert.equal(quickstart.machineReadableResources.domainApiContract, agent.machine_readable_resources.domain_api_contract);
assert.equal(quickstart.mcp.toolCount, 18);
assert.equal(quickstart.mcp.serverVersion, '1.6.0');
assert.equal(quickstart.missionsCount, 4);
assert.ok(agents.includes('Domain Intelligence Lab'));
assert.ok(agents.includes('Domain Watchlist'));
assert.ok(agents.includes('DOMA CATCHER · Separate game workflow'));
assert.ok(agents.includes('Monitor Domain Changes'));
const agentHubNavStart = agents.indexOf('<nav aria-label="Main navigation">');
const agentHubNavEnd = agents.indexOf('</nav>', agentHubNavStart);
const agentHubNav = agents.slice(agentHubNavStart, agentHubNavEnd);
assert.equal((agentHubNav.match(/<a href=/g) || []).length, 5, 'Agent Hub main navigation should contain only five priority links');
assert.ok(agentHubNav.indexOf('Connect MCP') < agentHubNav.indexOf('Research'));
assert.ok(!agentHubNav.includes('Knowledge Vault') && !agentHubNav.includes('Market Charts') && !agentHubNav.includes('Game Domain Explorer'));
const agentHubOrder = ['id="mcp"', 'id="domain-intelligence"', 'id="domain-watchlist"', 'id="missions"', 'id="browser"', 'id="knowledge-vault"'].map((marker) => agents.indexOf(marker));
assert.ok(agentHubOrder.every((position) => position >= 0));
assert.ok(agentHubOrder.every((position, index) => index === 0 || position > agentHubOrder[index - 1]), 'Agent Hub must prioritize connection, research, Watchlist, missions, game, then Knowledge Vault');
assert.equal((agents.match(/<h3>[1-4] · /g) || []).length, 4, 'Agent Hub must surface exactly four core domain missions');
assert.equal((agents.match(/class="prompt-chip"/g) || []).length, 6, 'The optional MCP console should expose only six focused quick actions');
assert.ok(agents.includes('HTTP 1027') && agents.includes('do not run retry loops'));
assert.ok(agents.includes('lookup_domain_dns'));
assert.ok(agents.includes('audit_domain_dns_security'));
assert.ok(index.includes('href="/domain-intelligence.html"'));
assert.ok(index.includes('href="/domain-watchlist.html"'));
assert.ok(index.includes('<strong>Domain Watchlist · Return Here</strong>'));
assert.ok(index.includes('href="/domain-security.html"'));
assert.ok(sitemap.includes('/domain-intelligence.html'));
assert.ok(sitemap.includes('/domain-security.html'));
assert.ok(domainIntelPage.includes('rel="canonical" href="https://www.crytoedge.xyz/domain-intelligence.html"'));
assert.ok(domainIntelPage.includes('/api/domain-intel'));
assert.ok(domainIntelPage.includes('get_domain_snapshot'));
assert.ok(domainIntelPage.includes('textContent'));
assert.ok(domainSecurityPage.includes('rel="canonical" href="https://www.crytoedge.xyz/domain-security.html"'));
assert.ok(domainSecurityPage.includes('/api/domain-security'));
assert.ok(domainSecurityPage.includes('audit_domain_dns_security'));
assert.ok(domainSecurityPage.includes('textContent'));
assert.ok(domainIntelApi.includes('getDomainSnapshot'));
assert.ok(domainSecurityApi.includes('auditDomainDnsSecurity'));
assert.ok(domainHelper.includes('data.iana.org/rdap/dns.json'));
assert.ok(api.includes("registerTool('lookup_domain_dns'"));
assert.ok(api.includes("registerTool('lookup_domain_rdap'"));
assert.ok(api.includes("registerTool('get_domain_snapshot'"));
assert.ok(api.includes("registerTool('audit_domain_dns_security'"));
assert.ok(api.includes("registerTool('monitor_domain_changes'"));
assert.ok(api.includes('snapshot: z.object({'), 'Watchlist MCP baseline must have a structured snapshot schema');
assert.ok(api.includes('type: z.enum(DNS_RECORD_TYPES)'), 'Watchlist MCP schema must constrain DNS record types');
assert.ok(!api.includes('snapshot: z.any()'), 'Watchlist MCP must not expose an untyped baseline snapshot');
assert.ok(skill.includes('### Repeat visits with Domain Watchlist'));
assert.ok(skill.includes('Public REST fallback when MCP is unavailable'));
assert.ok(skill.includes('/api/domain-intel?domain=example.com'));
assert.ok(llms.includes('Public REST fallback for repeat visits (no MCP required)'));
assert.ok(domainWatchlistPage.includes('No MCP? An agent can call the public'));
assert.ok(agents.includes('MCP unavailable or policy-gated? Use the public'));
assert.ok(skill.includes('replace the stored baseline with the new'));
assert.ok(skill.includes('keep its previous baseline'));
assert.ok(domainWatchlistPage.includes('localStorage'));
assert.ok(domainWatchlistPage.includes('baselineForNextRun'));
assert.ok(domainWatchlistPage.includes('Baseline portability'));
assert.ok(domainWatchlistPage.includes('Export baseline JSON'));
assert.ok(domainWatchlistPage.includes('Import baseline JSON'));
assert.ok(domainWatchlistPage.includes('renderSavedWatchlist(loadSaved(), { hydrateInput: true })'), 'Saved domains must be restored into the form on return visits');
assert.ok(domainWatchlistPage.includes('Saved baselines are loaded from this browser when you return'));
assert.ok(domainWatchlistPage.includes('MAX_DOMAINS = 5'));
assert.ok(domainWatchlistPage.includes('renderSavedWatchlist(nextSaved)'), 'The visible saved list must refresh after successful checks');
assert.ok(domainWatchlistPage.includes('previous?.securityAudit'), 'First-time optional security evidence must not be reported as a change');
assert.ok(domainWatchlistPage.includes('RDAP registered name'));
assert.ok(domainWatchlistSource.includes('export function compareDomainSnapshots'));
assert.ok(domainWatchlistSource.includes('rdap_registered_name'));
assert.ok(agentSitemap.includes('/domain-watchlist.html'));
assert.ok(sitemap.includes('/domain-watchlist.html'));
assert.ok(api.includes("version: '1.6.0'"));
assert.equal(domainApiContract.mcp.version, '1.6.0');
assert.equal(domainApiContract.mcp.tools.length, 5);
assert.ok(domainApiContract.mcp.tools.some((tool) => tool.name === 'monitor_domain_changes'));
const watchlistToolContract = domainApiContract.mcp.tools.find((tool) => tool.name === 'monitor_domain_changes');
assert.ok(!Object.hasOwn(watchlistToolContract.input, 'baseline'), 'First Watchlist call must create a baseline without an invented prior snapshot');
assert.ok(watchlistToolContract.returnFields.includes('baselineForNextRun'), 'The API contract must identify the value the agent saves between visits');
assert.ok(mcpWorkflow.includes('workflow_dispatch:'), 'Production MCP smoke tests must remain available on demand');
assert.ok(!mcpWorkflow.includes('  push:'), 'Heavy MCP smoke tests must not run on every content push');
assert.ok(!mcpWorkflow.includes('seq 1 36') && !mcpWorkflow.includes('sleep 10'), 'MCP smoke tests must not poll the Worker repeatedly');
assert.ok(!publishWorkflow.includes('schedule:'), 'The MCP Registry publisher must not consume production Worker quota on a daily schedule');
assert.ok(!publishWorkflow.includes('seq 1 36') && !publishWorkflow.includes('sleep 10'), 'The MCP Registry publisher must perform one bounded production check, not repeated polling');
assert.equal(quickstart.machineReadableResources.domainWatchlist, agent.machine_readable_resources.domain_watchlist);
assert.equal(openApiSpec.openapi, '3.1.0');
assert.equal(openApiSpec.info.title, 'DOMA CATCHER Public APIs');
assert.deepEqual(Object.keys(openApiSpec.paths).sort(), ['/api/domain-catalog','/api/domain-intel','/api/domain-security','/api/knowledge-base'].sort());
assert.equal(openApiSpec['x-mcp'].version, serverManifest.version);
assert.equal(openApiSpec['x-mcp'].toolCount, agent.mcp_server.tools.length);
assert.equal(agent.machine_readable_resources.openapi_spec, 'https://www.crytoedge.xyz/openapi.json');
assert.equal(quickstart.machineReadableResources.openApiSpec, agent.machine_readable_resources.openapi_spec);
assert.ok(aiCatalog.entries.some((entry) => entry.identifier === 'urn:air:crytoedge.xyz:data:openapi' && entry.url === agent.machine_readable_resources.openapi_spec));
assert.ok(agents.includes('href="/openapi.json"'));
assert.ok(llms.includes('https://www.crytoedge.xyz/openapi.json'));
assert.ok(readme.includes('https://www.crytoedge.xyz/openapi.json'));
assert.ok(api.includes("openApiSpec: 'https://www.crytoedge.xyz/openapi.json'"));
assert.ok(agents.includes("protocolVersion:'2025-11-25'"));
assert.ok(agents.includes("raw.split(/\\r?\\n\\r?\\n/)"));
assert.ok(agents.includes("textParts.join('\\n\\n')"));
assert.ok(agents.includes('audit_domain_dns_security'));
assert.ok(domainApiContract.evidencePolicy.some((item) => item.includes('not proof of legal ownership')));
assert.deepEqual(DNS_RECORD_TYPES, ['A','AAAA','CAA','CNAME','MX','NS','SOA','SRV','TXT','HTTPS','SVCB']);
await assert.rejects(lookupDomainDns('https://example.com'), isDomainInputError);
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    const type = url.searchParams.get('type');
    const name = url.searchParams.get('name');
    const records = type === 'MX' && name === 'example.com'
      ? [{ name: 'example.com.', TTL: 60, data: '0 .' }]
      : [];
    return new Response(JSON.stringify({ Status: 0, AD: true, Answer: records }), {
      status: 200,
      headers: { 'Content-Type': 'application/dns-json' }
    });
  };
  const nullMxAudit = await auditDomainDnsSecurity('example.com');
  const mxFinding = nullMxAudit.findings.find((finding) => finding.id === 'mx-records');
  const spfFinding = nullMxAudit.findings.find((finding) => finding.id === 'spf');
  const dmarcFinding = nullMxAudit.findings.find((finding) => finding.id === 'dmarc');
  assert.equal(mxFinding.severity, 'info');
  assert.match(mxFinding.title, /Null MX.*does not accept email/);
  assert.equal(spfFinding.severity, 'info', 'Null MX should not make absent SPF look like a misconfigured receiving mail domain');
  assert.equal(dmarcFinding.severity, 'info', 'Null MX should not make absent DMARC look like a misconfigured receiving mail domain');
} finally {
  globalThis.fetch = originalFetch;
}
assert.ok(smokeTest.includes('lookup_domain_dns'));
assert.ok(smokeTest.includes('audit_domain_dns_security'));
const inlineWatchlistScripts = [...domainWatchlistPage.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  .filter((match) => !/\bsrc\s*=/.test(match[1]) && !/application\/ld\+json/i.test(match[1]));
assert.equal(inlineWatchlistScripts.length, 1, 'Domain Watchlist should have one executable inline script');
for (const [index, match] of inlineWatchlistScripts.entries()) {
  assert.doesNotThrow(() => new Function(match[2]), 'Domain Watchlist inline script ' + (index + 1) + ' must parse');
}

const stableDomainSnapshot = {
  dns: { recordSets: [{ type: 'A', status: 'NOERROR', statusCode: 0, dnssecValidated: true, records: ['192.0.2.1'] }] },
  rdap: { found: true, registeredName: 'EXAMPLE.COM', statuses: ['active'], events: [{ action: 'registration', date: '1995-08-14T04:00:00Z' }], nameservers: ['NS1.EXAMPLE.COM'], dnssec: true }
};
assert.equal(compareDomainSnapshots(stableDomainSnapshot, stableDomainSnapshot).length, 0, 'Identical domain snapshots should not produce changes');
const changedDomainSnapshot = {
  ...stableDomainSnapshot,
  dns: { recordSets: [{ type: 'A', status: 'NOERROR', statusCode: 0, dnssecValidated: true, records: ['192.0.2.2'] }] }
};
assert.ok(compareDomainSnapshots(stableDomainSnapshot, changedDomainSnapshot).some((change) => change.area === 'dns_records'), 'Changed DNS records should be detected');

assert.equal(
  compareDomainSnapshots(stableDomainSnapshot, { ...stableDomainSnapshot, securityAudit: { findings: [], summary: { pass: 1, warning: 0, info: 0, unknown: 0 } } })
    .some((change) => change.area === 'dns_security_findings'),
  false,
  'Enabling the optional security audit for the first time must create evidence, not a false change alert'
);
await assert.rejects(
  monitorDomainChanges({ domains: ['example.com'], baseline: 'not-an-array' }),
  /Baseline must be an array/,
  'A malformed baseline container must be rejected before external lookups'
);
await assert.rejects(
  monitorDomainChanges({ domains: ['example.com'], baseline: [{ domain: 'example.com', snapshot: { dns: { recordSets: [] }, rdap: {} } }] }),
  /Invalid RDAP evidence/,
  'A structurally incomplete baseline must not be mistaken for a previous snapshot'
);
await assert.rejects(
  monitorDomainChanges({ domains: ['example.com'], baseline: [
    { domain: 'example.com', snapshot: stableDomainSnapshot },
    { domain: 'EXAMPLE.COM.', snapshot: stableDomainSnapshot }
  ] }),
  /duplicate domain entries/,
  'Duplicate baseline domains must be rejected case-insensitively'
);
await assert.rejects(
  monitorDomainChanges({ domains: ['example.com'], recordTypes: ['A', 'A'] }),
  /unique supported DNS record types/,
  'Duplicate DNS record types must be rejected'
);

const originalWatchlistFetch = globalThis.fetch;
let watchedAddress = '203.0.113.10';
let watchlistFetchFails = false;
try {
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.hostname === 'cloudflare-dns.com') {
      if (watchlistFetchFails) return new Response('temporary resolver failure', { status: 503 });
      const type = url.searchParams.get('type');
      const answer = type === 'A'
        ? [{ name: 'example.com.', TTL: 120, data: watchedAddress }]
        : [];
      return new Response(JSON.stringify({ Status: 0, AD: true, Answer: answer }), {
        status: 200,
        headers: { 'Content-Type': 'application/dns-json' }
      });
    }
    if (url.hostname === 'data.iana.org') {
      return new Response(JSON.stringify({ services: [[['com'], ['https://rdap.test/']]] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (url.hostname === 'rdap.test') {
      return new Response(JSON.stringify({
        ldhName: 'EXAMPLE.COM',
        status: ['active'],
        events: [{ eventAction: 'registration', eventDate: '1995-08-14T04:00:00Z' }],
        nameservers: [{ ldhName: 'NS1.EXAMPLE.COM' }],
        secureDNS: { delegationSigned: true }
      }), { status: 200, headers: { 'Content-Type': 'application/rdap+json' } });
    }
    throw new Error('Unexpected mocked upstream URL: ' + url.href);
  };

  const firstWatch = await monitorDomainChanges({ domains: ['EXAMPLE.COM', 'example.com.'] });
  assert.equal(firstWatch.domainsRequested, 1, 'Domain aliases differing only by case or trailing dot must be de-duplicated');
  assert.equal(firstWatch.results[0].changeStatus, 'baseline_created');
  assert.equal(firstWatch.baselineForNextRun.length, 1);
  assert.equal(firstWatch.baselineForNextRun[0].domain, 'example.com');

  const unchangedWatch = await monitorDomainChanges({
    domains: ['example.com'],
    baseline: firstWatch.baselineForNextRun
  });
  assert.equal(unchangedWatch.results[0].changeStatus, 'unchanged', 'A repeated identical snapshot must not create false changes');

  watchedAddress = '203.0.113.11';
  const changedWatch = await monitorDomainChanges({
    domains: ['example.com'],
    baseline: unchangedWatch.baselineForNextRun
  });
  assert.equal(changedWatch.results[0].changeStatus, 'changed');
  assert.ok(changedWatch.results[0].changes.some((change) => change.area === 'dns_records'));
  assert.equal(changedWatch.baselineForNextRun.length, 1, 'A successful comparison must produce the next baseline');

  watchlistFetchFails = true;
  const failedWatch = await monitorDomainChanges({
    domains: ['example.com'],
    baseline: changedWatch.baselineForNextRun
  });
  assert.equal(failedWatch.results[0].changeStatus, 'not_compared');
  assert.deepEqual(failedWatch.baselineForNextRun, changedWatch.baselineForNextRun, 'Failed upstream checks must preserve the last successful baseline');
} finally {
  globalThis.fetch = originalWatchlistFetch;
}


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
console.log(JSON.stringify({ status: 'PASS', domainCatalogEntries: catalog.length, uniqueDomains: names.length, knowledgeArticles: KNOWLEDGE_BASE.articles.length, knowledgeCategories: getKnowledgeCategories().length, agentMissions: missions.missions.length }, null, 2));
