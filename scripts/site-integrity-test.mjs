import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const { INTELLIGENCE_TOOL_NAMES } = await import('../api/intelligence-mcp.js');

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const json = async (path) => JSON.parse(await read(path));

const index = await read('../index.html');
const agentHub = await read('../agents.html');
const mcpToolsPage = await read('../mcp-tools.html');
const methodology = await read('../methodology.html');
const intelligenceLanding = await read('../intelligence.html');
const privacyPage = await read('../privacy.html');
const termsPage = await read('../terms.html');
const supportPage = await read('../help.html');
const supportAlias = await read('../support.html');
const vetSkill = await read('../skills/vet-tokenized-domain/SKILL.md');
const weeklySkill = await read('../skills/weekly-doma-changes/SKILL.md');
const driftSkill = await read('../skills/check-dns-drift/SKILL.md');
const robots = await read('../robots.txt');
const agentSitemap = await read('../agent-sitemap.xml');
const dailyChallengePage = await read('../daily-challenge.html');
const marketIntelligencePage = await read('../doma-intelligence.html');
const marketIntelligenceScript = await read('../doma-intelligence.js');
const game = await read('../game.js');
const css = await read('../style.css');
const catalog = await read('../domain-catalog.js');
const catalogApi = await read('../api/domain-catalog.js');
const mcp = await read('../api/mcp.js');
// Tool registration lives in api/mcp-core.js (shared by the Node entry and the
// Worker bundle); the wrapper api/mcp.js only wires the Node handler.
const mcpCore = await read('../api/mcp-core.js');
const dbIndexesMigration = await read('../migrations/0002_agent_activity_indexes.sql');
assert.ok(dbIndexesMigration.includes('agent_activity_agent_created_idx'), 'D1 migration must index per-agent activity timelines');
assert.ok(dbIndexesMigration.includes('agent_activity_agent_id_idx'), 'D1 migration must index recent per-agent activity');
assert.ok(dbIndexesMigration.includes('agent_activity_mission_evidence_idx'), 'D1 migration must index mission evidence checks');
assert.ok(dbIndexesMigration.includes('agent_mission_reports_agent_updated_idx'), 'D1 migration must index per-agent mission report history');
assert.equal((dbIndexesMigration.match(/CREATE INDEX IF NOT EXISTS/g) || []).length, 4, 'D1 index migration must remain idempotent and contain exactly four indexes');
const agent = await json('../agent.json');
const agentWorkflows = await json('../agent-workflows.json');
assert.equal(agentWorkflows.schemaVersion, '1.0.0', 'Agent workflow catalog schema must be versioned');
assert.equal(agentWorkflows.recipes.length, 15, 'Agent workflow catalog must provide fifteen task recipes');
assert.equal(new Set(agentWorkflows.recipes.map(recipe => recipe.id)).size, agentWorkflows.recipes.length, 'Agent workflow recipe IDs must be unique');
assert.ok(agentWorkflows.recipes.some(recipe => recipe.id === 'cross-visit-domain-monitoring' && recipe.steps.some(step => step.tool === 'monitor_domain_changes')), 'Workflow catalog must document caller-retained domain monitoring');
assert.ok(agentWorkflows.services.some(service => service.id === 'crytoedge-intelligence' && service.endpoint.endsWith('/api/intelligence-mcp')), 'Workflow catalog must document the Intelligence MCP service');
for (const recipeId of ['dns-rdap-comparison', 'tokenized-domain-verification', 'historical-evidence-retrieval', 'market-change-investigation', 'cited-research-report']) {
  assert.ok(agentWorkflows.recipes.some(recipe => recipe.id === recipeId), 'Workflow catalog must document the ' + recipeId + ' recipe');
}
for (const recipe of agentWorkflows.recipes) {
  assert.ok(recipe.steps.length > 0, recipe.id + ' must define steps');
  assert.ok(recipe.output && recipe.output.length > 0, recipe.id + ' must define expected output');
  for (const step of recipe.steps) assert.equal(typeof step.tool, 'string', recipe.id + ' step must name a tool');
}
assert.ok(agentWorkflows.globalGuardrails.some(rule => rule.includes('HTTP 402')), 'Workflow catalog must preserve the D3 payment-gate stop rule');
const marketMcpTools = await json('../docs/cloudflare/doma-market-mcp-tools.json');
assert.equal(marketMcpTools.version, '1.1.0', 'Doma Market MCP tool manifest must match deployed version');
assert.equal(marketMcpTools.endpoint, 'https://www.crytoedge.xyz/api/market-mcp');
assert.equal(marketMcpTools.manifest_url, 'https://www.crytoedge.xyz/api/market-mcp-tools');
assert.equal(marketMcpTools.read_only, true, 'Doma Market MCP manifest must remain read-only');
assert.equal(marketMcpTools.tools.length, 9, 'Doma Market MCP manifest must describe all nine tools');
for (const name of ['intelligence.snapshot.v1','intelligence.history.v1','intelligence.daily-report.v1','intelligence.weekly-report.v1','intelligence.rolling-30-day-report.v1','intelligence.health.v1']) assert.ok(marketMcpTools.tools.some(tool => tool.name === name), 'Doma Market MCP manifest missing ' + name);
const quickstart = await json('../agent-quickstart.json');
const challenge = await json('../agent-challenge.json');
assert.equal(challenge.schemaVersion, 2, 'Daily challenge schema must be current');
assert.ok(marketIntelligencePage.includes('<title>Doma Market Intelligence | CrytoEdge</title>'), 'Market Intelligence page must have a descriptive title');
assert.ok(agentSitemap.includes('https://www.crytoedge.xyz/api/market-mcp-tools'), 'Agent sitemap must discover the Doma Market MCP tool manifest');
assert.ok(agentSitemap.includes('https://www.crytoedge.xyz/doma-intelligence.html'), 'Agent sitemap must discover the Doma Intelligence report page');
assert.equal(agent.machine_readable_resources.doma_market_intelligence, 'https://www.crytoedge.xyz/doma-intelligence.html', 'Agent manifest must advertise Doma Intelligence');

assert.ok(marketIntelligencePage.includes('src="/doma-intelligence.js"'), 'Market Intelligence page must load its dedicated script');
for (const endpoint of ['/api/pulse', '/api/pulse-history?days=30', '/api/pulse-mission', '/api/pulse-report?days=7', '/api/market/summary', '/api/pulse-daily-report?days=2', '/api/pulse-weekly-report?days=7', '/api/pulse-monthly-report?days=30']) assert.ok(marketIntelligenceScript.includes(endpoint), 'Market Intelligence must consume ' + endpoint);
assert.ok(marketIntelligencePage.includes('Rolling 30-day research report'), 'Market Intelligence must include a 30-day report');
assert.ok(marketIntelligenceScript.includes('textContent'), 'Market Intelligence must render untrusted API values as text');
assert.ok(!marketIntelligenceScript.includes('innerHTML'), 'Market Intelligence must not inject API responses as HTML');
assert.ok(marketIntelligencePage.includes('missing history is disclosed and never estimated'), 'Market Intelligence must disclose that missing history is not estimated');

assert.ok(!index.includes('class="ce-daily-entry"') && !index.includes('DAILY AGENT RUN'), 'Floating daily agent run card must stay hidden on the homepage');
assert.ok(dailyChallengePage.includes('dailyRotation'), 'Daily challenge remains available on its dedicated page');
assert.ok(dailyChallengePage.includes('dailyRotation') && dailyChallengePage.includes('/api/domain-catalog') && dailyChallengePage.includes('continuity-note'), 'Daily challenge page must render UTC rotation, catalog focus and device-local continuity');
assert.equal(challenge.challengeEndpoint, 'https://www.crytoedge.xyz/api/agent-challenge', 'Published challenge endpoint must use the live Worker route');
assert.equal(challenge.dailyRotation?.timezone, 'UTC', 'Daily task rotation must use UTC');
const dailyTasks = challenge.dailyRotation?.dailyTasks;
assert.ok(Array.isArray(dailyTasks) && dailyTasks.length >= 7, 'Daily challenge must provide a full week of rotating tasks');
assert.equal(new Set(dailyTasks.map((task) => task.id)).size, dailyTasks.length, 'Daily challenge task IDs must be unique');
assert.ok(challenge.returnLoop?.persistence?.website?.includes('best score'), 'Daily challenge must use the existing shared leaderboard');
assert.ok(challenge.returnLoop?.persistence?.agent?.includes('durable memory'), 'Daily challenge must define agent-side continuity');
assert.ok(challenge.dailyRotation?.targetSelection?.source?.includes('/api/domain-catalog'), 'Daily focus target must come from the live game catalog');
const server = await json('../server.json');
assert.equal(server.description, 'Free read-only MCP: DOMA CATCHER game, daily challenge, DNS/RDAP and security audit tools.', 'MCP Registry description must match the requested concise Registry copy');
const domaBench = await json('../benchmark/doma-bench-tasks.json');
assert.equal(domaBench.tasks.length, 50, 'DOMA-Bench must contain exactly 50 tasks');
for (const category of ['dns-audit', 'rdap-snapshot', 'catalog', 'knowledge', 'game']) {
  assert.equal(domaBench.tasks.filter((task) => task.category === category).length, 10, 'DOMA-Bench must contain ten ' + category + ' tasks');
}
assert.ok(domaBench.tasks.every((task) => task.id && task.prompt && Array.isArray(task.claims) && task.claims.length > 0), 'Every DOMA-Bench task must have an id, user prompt and atomic claims');
const domaBenchPage = await read('../benchmark.html');
assert.ok(domaBenchPage.includes('Run DOMA-Bench: read https://www.crytoedge.xyz/benchmark/doma-bench-tasks.json'), 'DOMA-Bench page must include its copyable run prompt');
assert.ok(index.includes('href="/benchmark.html"'), 'Homepage must link to DOMA-Bench');
assert.ok(agentHub.includes('href="/benchmark.html"'), 'Agent Hub must link to DOMA-Bench');
const serverCard = await json('../.well-known/mcp/server-card.json');
const agentRoot = await json('../.well-known/agentroot.json');
const skill = await read('../skills/doma-catcher/SKILL.md');
const domainSecuritySkill = await read('../skills/domain-security-audit/SKILL.md');
const aiCatalog = await json('../.well-known/ai-catalog.json');
const llms = await read('../llms.txt');
assert.ok(llms.includes('https://www.crytoedge.xyz/benchmark/leaderboard.md'), 'llms.txt must advertise the DOMA-Bench leaderboard');
const verifiedPage = await read('../verified.html');
const agentStatusText = await read('../agent-status.json');
const agentStatus = JSON.parse(agentStatusText);
assert.ok(agentStatus.generatedAt >= '2027-01-01', 'agent-status.json generatedAt must be current');
assert.equal(agentStatus.services.find(service => service.id === 'doma-catcher-mcp')?.toolCount, 15, 'agent-status.json must list 15 DOMA CATCHER tools');
assert.equal(agentStatus.summary?.totalMcpToolsLive, 24, 'agent-status.json must list 24 live MCP tools total (15 + 9)');
assert.ok(agentStatus.summary?.recommendedFirstAction?.includes('15 tools'), 'agent-status.json recommendedFirstAction must mention 15 tools');
assert.ok(verifiedPage.includes('24 read-only tools (15 DOMA CATCHER + 9 Doma Market)'), 'verified.html must state 24 tools as 15 DOMA CATCHER + 9 Doma Market');
assert.ok(agentHub.includes('15-tool service') && !agentHub.includes('14-tool service'), 'agents.html must describe the live 15-tool service, not a stale 14-tool service');
for (const [fileName, contents] of [['llms.txt', llms], ['index.html', index], ['agents.html', agentHub], ['verified.html', verifiedPage], ['agent-status.json', agentStatusText]]) {
  for (const staleClaim of ['20 Production tools', '20 advertised', '27 read-only', '29 read-only tools']) {
    assert.ok(!contents.includes(staleClaim), fileName + ' must not contain stale tool-count claim: ' + staleClaim);
  }
}
assert.ok(llms.includes('> CrytoEdge is a read-only domain-intelligence') && llms.includes('https://www.crytoedge.xyz/api/mcp') && llms.includes('15 DOMA CATCHER + 9 Doma Market') && llms.includes('D3-gated'), 'llms.txt must open with a quoted summary naming /api/mcp, 15 + 9 tools, and D3 gating');
assert.ok(llms.includes('- [Domain report](https://www.crytoedge.xyz/domain-report.html?domain=example.com):'), 'llms.txt main link sections must use markdown link format');
const about = await read('../about.html');
const faq = await read('../faq.html');
const installGuide = await read('../llms-install.md');
const readme = await read('../README.md');
assert.ok(skill.includes('https://www.crytoedge.xyz/api/agent-challenge'), 'Agent Skill must link to the live daily challenge endpoint');
assert.ok(llms.includes('https://www.crytoedge.xyz/api/agent-challenge'), 'Agent overview must link to the live daily challenge endpoint');
const sitemap = await read('../sitemap.xml');
assert.ok(sitemap.includes('https://www.crytoedge.xyz/agent-workflows.json'), 'Public sitemap must include the agent workflow catalog');
assert.ok(sitemap.includes('https://www.crytoedge.xyz/methodology.html'), 'Public sitemap must include evidence methodology');
assert.ok(agentSitemap.includes('https://www.crytoedge.xyz/methodology.html'), 'Agent sitemap must include evidence methodology');
assert.ok(agentHub.includes('/agent-workflows.json'), 'Agent Hub must link the machine-readable workflow catalog');
assert.ok(agentHub.includes('/methodology.html'), 'Agent Hub must link the evidence methodology');
for (const marker of ['Evidence, not guesses.','Caller-managed baseline','Scheduled snapshots','D3 verified visits','A vanished marketplace listing is not proof of a sale']) assert.ok(methodology.includes(marker), 'Evidence methodology is missing: ' + marker);
assert.equal(agent.machine_readable_resources.agent_workflows, 'https://www.crytoedge.xyz/agent-workflows.json', 'Agent manifest must advertise workflow recipes');

for (const id of ['gameCanvas','startBtn','leaderboardScreen','leaderboardList','gameMenuScreen']) {
  assert.ok(index.includes('id="' + id + '"'), 'Homepage must retain game element ' + id);
}
assert.ok(index.includes('<script type="module" src="/game.js"></script>'), 'Homepage must load the game engine');
assert.ok(game.includes('DOMACatcherAgent') && game.includes('gameCanvas'), 'Game engine and browser-agent API must remain');
assert.ok(css.includes('#gameCanvas') || css.includes('canvas'), 'Game stylesheet must style the game canvas');
assert.ok(catalog.includes('legendary') && catalog.includes('danger'), 'Shared game catalog must include rewards and hazards');
assert.ok(catalogApi.includes('searchPublicDomainCatalog'), 'Game catalog API must remain functional');
assert.ok(mcpCore.includes('get_game_overview') && mcpCore.includes('get_game_rules') && mcpCore.includes('search_domain_catalog'), 'Game MCP tools must remain');
const navigationLinks = [
  ['DOMA S1', 'https://app.doma.xyz/join/puot3uu3rzm4m'],
  ['FRONTIER EPOCH 1', 'https://frontier.d3.com/r/84xwyxy58ctog'],
  ['X DOMA', 'https://x.com/domaprotocol'],
  ['CREATOR', 'https://x.com/OG_Cryptooo'],
  ['DOMA DISCORD', 'https://discord.gg/doma']
];
assert.ok(index.includes('<header class="ce-home"'), 'Homepage must render the responsive top navigation, not only its CSS');
assert.ok(index.includes('<nav class="ce-home-nav"'), 'Top navigation must use semantic nav markup');
for (const [label, href] of navigationLinks) {
  assert.ok(index.includes('href="' + href + '"'), 'Top navigation is missing ' + label);
}
assert.ok(index.includes('DOMA S1 <span>JOIN</span>'), 'DOMA S1 link must have a clear JOIN label');
assert.ok(index.includes('FRONTIER EPOCH 1 <span>JOIN</span>'), 'FRONTIER link must have a clear JOIN label');
assert.ok(index.includes('rel="noopener noreferrer"'), 'External navigation links must use safe new-tab attributes');
assert.ok(!about.includes('href="/theme.css"') && !about.includes('src="/theme.js"'), 'About page must not reference missing theme assets');
assert.ok(!faq.includes('href="/theme.css"') && !faq.includes('src="/theme.js"'), 'FAQ page must not reference missing theme assets');
assert.ok(!faq.includes('href="/domain-explorer.html'), 'FAQ navigation must not point to removed pages');
assert.ok(index.includes('name="robots" content="index,follow,max-image-preview:large"'), 'Homepage must expose crawler indexing directives');
assert.ok(agentHub.includes('<title>AI Agent Hub — CrytoEdge</title>'), 'Published Agent Hub must have a unique title');
assert.ok(agentHub.includes('href="/llms.txt"') && agentHub.includes('href="/agent.json"') && agentHub.includes('href="/.well-known/agentroot.json"'), 'Agent Hub must link to the canonical machine-readable discovery resources');
assert.ok(agentHub.includes('data-copy="https://www.crytoedge.xyz/api/mcp"') && agentHub.includes('href="/.well-known/mcp/server-card.json"'), 'Agent Hub must expose a copyable MCP endpoint and the server card');
assert.ok(!agentHub.includes('href="/api/mcp"') && !agentHub.includes('href="/api/market-mcp"'), 'POST-only MCP endpoints must not be ordinary page links');
assert.ok(agentHub.includes('id="connect-title"') && agentHub.includes('Connect your AI agent'), 'Agent Hub must provide a visible MCP onboarding section');
assert.ok(agentHub.includes('data-copy="https://www.crytoedge.xyz/api/mcp"') && agentHub.includes('data-copy="https://www.crytoedge.xyz/api/market-mcp"'), 'Agent Hub must provide copyable canonical URLs for both MCP servers');
assert.ok(agentHub.includes('/docs/connect-ai-agents.md') && agentHub.includes('role="status"'), 'Agent Hub must link the connection guide and announce copy feedback accessibly');
assert.ok(agentHub.includes('navigator.clipboard.writeText'), 'Agent Hub endpoint copy controls must perform a clipboard action');
assert.ok(agentHub.includes('GPTBot and ClaudeBot are training crawlers') && agentHub.includes('Only D3 can classify request identity'), 'Agent Hub must distinguish crawler permissions from D3 identity and purpose classification');
assert.ok(index.includes('name="twitter:card" content="summary_large_image"'), 'Homepage must define a large social preview card');
assert.ok(index.includes('property="og:site_name" content="DOMA CATCHER"'), 'Homepage must define its social site identity');
assert.ok(index.includes('.ce-home-links .ce-home-link-primary'), 'Campaign links must have distinct responsive styling');
assert.equal(agent.name, 'DOMA CATCHER');
assert.equal(agent.type, 'interactive_browser_game');
const repositorySourceTools = ["get_game_overview","get_game_rules","get_agent_playbook","get_agent_challenge","get_return_plan","search_domain_catalog","search_knowledge","lookup_domain_dns","get_domain_snapshot","audit_domain_dns_security","monitor_domain_changes","get_verified_onboarding","plan_agent_session","list_agent_skills","get_doma_wallet_profile"];
const productionMcpTools = ["get_game_overview","get_game_rules","get_agent_playbook","get_agent_challenge","get_return_plan","search_domain_catalog","search_knowledge","lookup_domain_dns","get_domain_snapshot","audit_domain_dns_security","monitor_domain_changes","get_verified_onboarding","plan_agent_session","list_agent_skills","get_doma_wallet_profile"];
assert.equal(quickstart.mcp.toolCount, 15, 'Quickstart must describe all 15 advertised repository MCP tools');
assert.ok(mcpToolsPage.includes('<title>MCP Tool Catalog — CrytoEdge | 15 Read-Only Tools</title>'), 'MCP catalog page must show the 15-tool inventory');
assert.ok(mcpToolsPage.includes("name:'get_return_plan'") && mcpToolsPage.includes("name:'get_verified_onboarding'") && mcpToolsPage.includes("name:'get_doma_wallet_profile'"), 'MCP catalog page must show all 15 tool cards');
assert.ok(mcpToolsPage.includes('All (15)') && mcpToolsPage.includes('Agent Workflow (5)'), 'MCP catalog page must expose category filters for all 15 tools');
assert.ok(!mcpToolsPage.includes('href="/api/mcp"'), 'MCP catalog must not present a POST-only endpoint as a normal page link');
assert.equal(quickstart.toolCount, 15, 'Quickstart root toolCount must match the Production MCP inventory');
assert.equal(quickstart.mcp.tools.length, 15, 'Production MCP inventory must contain 15 tools');
assert.deepEqual(quickstart.mcp.tools, productionMcpTools, 'Quickstart tools must match the live Cloudflare Worker inventory');
assert.deepEqual(quickstart.mcp.repositorySourceTools, repositorySourceTools, 'Quickstart must identify the repository handler tool list (now full 15-tool parity with production)');
assert.equal(quickstart.mcp.serverVersion, '1.11.0', 'Quickstart must advertise the repository MCP source version');
assert.equal(quickstart.mcp.repositorySourceVersion, '1.11.0', 'Quickstart must identify the repository handler version');
const registeredMcpTools = [...mcpCore.matchAll(/server\.registerTool\(\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);
assert.deepEqual(registeredMcpTools, repositorySourceTools, 'Repository MCP handler registrations must match its declared source tool list');
assert.deepEqual(agent.mcp_server.tools, productionMcpTools, 'Agent manifest must match the repository MCP source inventory');
assert.deepEqual(agent.mcp_server.repository_source_tools, repositorySourceTools, 'Agent manifest must list the repository handler tools (full 15-tool parity with production)');
assert.equal(agent.mcp_tool_count, 15, 'Agent manifest MCP tool count must match the Production Worker inventory');
assert.equal(agent.repository_source_mcp_tool_count, 15, 'Agent manifest repository source tool count must match the full 15-tool handler');
assert.equal(agent.mcp_server.version, '1.11.0', 'Agent manifest must advertise the repository MCP source version');
assert.equal(server.version, '1.11.0', 'MCP Registry manifest version must match the repository MCP source');
assert.equal(serverCard.version, '1.11.0', 'MCP Server Card version must match the repository MCP source');
assert.ok(serverCard.description.includes('Fifteen advertised read-only tools'), 'MCP Server Card must describe the repository MCP source inventory');
for (const toolName of repositorySourceTools) {
  assert.ok(skill.includes('`' + toolName + '`'), 'Agent Skill is missing MCP tool ' + toolName);
  assert.ok(llms.includes('`' + toolName + '`'), 'llms.txt is missing MCP tool ' + toolName);
}
assert.ok(skill.includes('The repository MCP source version 1.11.0 defines 15 advertised read-only tools') && llms.includes('Repository source v1.11.0 defines 15 read-only tools'), 'Public agent documentation must distinguish Production and legacy source inventories');

// Every recipe step must reference a real published tool across all three services.
// "browser" is a documented non-MCP action (window.DOMACatcherAgent), not a tool.
const knownRecipeTools = new Set([
  ...productionMcpTools,
  ...INTELLIGENCE_TOOL_NAMES,
  ...marketMcpTools.tools.map((tool) => tool.name),
  'browser'
]);
for (const recipe of agentWorkflows.recipes) {
  for (const step of recipe.steps) {
    assert.ok(knownRecipeTools.has(step.tool), recipe.id + ' references unknown tool ' + step.tool);
  }
}

assert.equal(server.name, 'io.github.ogeth777/doma-catcher');
assert.equal(agentRoot.records.length, 18, 'AgentRoot must include every published agent resource plus the AI connection guide');
assert.ok(agentRoot.records.some(record => record.id === 'connect-ai-agents' && record.url.endsWith('/docs/connect-ai-agents.md')), 'AgentRoot must discover the ChatGPT, Claude and MCP connection guide');
assert.ok(agentRoot.records.some(record => record.id === 'domain-intelligence' && record.skill_md.endsWith('/skills/domain-intelligence/SKILL.md')), 'AgentRoot must discover the Domain Intelligence Skill');
assert.ok(agentRoot.records.some(record => record.id === 'doma-market-mcp' && record.endpoint.endsWith('/api/market-mcp')), 'AgentRoot must discover the separate Doma Market MCP');
assert.ok(agentRoot.records.some(record => record.id === 'doma-market' && record.skill_md.endsWith('/market-skill.md')), 'AgentRoot must discover the Doma Market Skill');
assert.ok(agentRoot.records.some(record => record.id === 'domain-security-audit' && record.skill_md.endsWith('/skills/domain-security-audit/SKILL.md')), 'AgentRoot must discover the Domain Security Audit Skill');
assert.ok(agentRoot.records.some(record => record.id === 'domain-research-report' && record.skill_md.endsWith('/skills/domain-research-report/SKILL.md')), 'AgentRoot must discover the Domain Research Report Skill');
assert.ok(aiCatalog.entries.some(entry => entry.identifier === 'urn:air:crytoedge.xyz:skill:domain-intelligence' && entry.url.endsWith('/skills/domain-intelligence/SKILL.md')), 'AI Catalog must discover the Domain Intelligence Skill');
assert.ok(aiCatalog.entries.some(entry => entry.identifier === 'urn:air:crytoedge.xyz:skill:domain-security-audit' && entry.url.endsWith('/skills/domain-security-audit/SKILL.md')), 'AI Catalog must discover the Domain Security Audit Skill');
assert.ok(aiCatalog.entries.some(entry => entry.identifier === 'urn:air:crytoedge.xyz:mcp:doma-market' && entry.url.endsWith('/market-server-card.json')), 'AI Catalog must discover the separate Doma Market MCP');
assert.ok(aiCatalog.entries.some(entry => entry.identifier === 'urn:air:crytoedge.xyz:skill:doma-market' && entry.url.endsWith('/market-skill.md')), 'AI Catalog must discover the Doma Market Skill');
assert.ok(aiCatalog.entries.some(entry => entry.url.endsWith('/api/knowledge-base')), 'AI Catalog must use the live Knowledge Vault API, not a missing index file');
assert.ok(skill.includes('DOMA CATCHER'));
assert.ok(llms.includes('/daily-challenge.html'), 'Agent overview must discover the daily challenge page');
assert.ok(llms.includes('DOMA CATCHER') && llms.includes('DNS/RDAP') && llms.includes('/skills/domain-security-audit/SKILL.md'), 'llms.txt must advertise the companion domain research Skill');
for (const file of ['domain-explorer.html','market-charts.html','security.html']) {
  assert.ok(!index.includes('href="/' + file + '"'), 'Homepage must not link to removed feature ' + file);
}
assert.ok(sitemap.includes('domain-intelligence.html') && sitemap.includes('domain-security.html') && sitemap.includes('domain-watchlist.html') && sitemap.includes('domain-report.html'), 'Sitemap must discover the public domain research tools and the single-domain report');
assert.ok(!sitemap.includes('market-charts.html'));
for (const url of ['/daily-challenge.html','/llms.txt','/agent.json','/agent-quickstart.json','/skills/doma-catcher/SKILL.md','/skills/domain-security-audit/SKILL.md','/market-skill.md','/market-agent.json','/market.html']) assert.ok(sitemap.includes(url), 'Public sitemap must include ' + url);
assert.ok(agentSitemap.includes('/api/agent-challenge') && agentSitemap.includes('/.well-known/ai-catalog.json') && agentSitemap.includes('/skills/domain-security-audit/SKILL.md') && agentSitemap.includes('/market-skill.md') && agentSitemap.includes('/api/market-mcp') && agentSitemap.includes('/api/knowledge-base'), 'Agent sitemap must include live challenge, discovery, market and knowledge resources');
console.log('DOMA CATCHER-only integrity checks passed.');

// Agent Analytics dashboard must consume the real feed and never fabricate values.
const agentAnalyticsPage = await read('../agent-analytics.html');
const agentAnalyticsScript = await read('../agent-analytics.js');
assert.ok(agentAnalyticsPage.includes('<title>Agent Analytics | CrytoEdge</title>'), 'Agent Analytics page must have a descriptive title');
assert.ok(agentAnalyticsPage.includes('src="/agent-analytics.js"'), 'Agent Analytics page must load its dedicated script');
assert.ok(agentAnalyticsScript.includes('domacatcher-agent-feed.aleksandrovich-nft.workers.dev'), 'Agent Analytics must use the real read-only feed');
assert.ok(agentAnalyticsScript.includes('/overview') && agentAnalyticsScript.includes('/daily') && agentAnalyticsScript.includes('/tools') && agentAnalyticsScript.includes('/activity'), 'Agent Analytics must consume the supported feed endpoints');
for (const windowId of ['24h', '7d', '30d']) assert.ok(agentAnalyticsPage.includes('data-window="' + windowId + '"'), 'Agent Analytics must provide the ' + windowId + ' filter');
assert.ok(agentAnalyticsPage.includes('id="metric-sessions"') && agentAnalyticsPage.includes('id="metric-unique-agents"') && agentAnalyticsPage.includes('id="metric-mcp-calls"'), 'Agent Analytics must expose sessions, unique agents and MCP calls');
assert.ok(agentAnalyticsPage.includes('id="tool-bars"') && agentAnalyticsPage.includes('id="daily-chart"') && agentAnalyticsPage.includes('id="reliability"'), 'Agent Analytics must expose tool usage, daily activity and reliability sections');
for (const toolName of ['intel_get_domain_current','intel_get_domain_history','intel_get_domain_changes','intel_verify_domain','intel_get_evidence','intel_research_domain','intel_get_market_current','intel_get_market_history','intel_get_market_changes']) assert.ok(agentAnalyticsScript.includes(toolName), 'Agent Analytics must render usage for ' + toolName);
assert.ok(agentAnalyticsPage.includes('id="metric-d3-verified"') && agentAnalyticsScript.includes('/d3-verified?days='), 'Agent Analytics must display D3-sourced Verified request totals separately from local metrics');
assert.ok(agentAnalyticsScript.includes('D3 reporting API returned an error') || agentAnalyticsScript.includes('D3 reporting feed unavailable'), 'Agent Analytics must report unavailable D3 data honestly');
assert.ok(!agentAnalyticsScript.includes('Only Doma/D3 can determine verified visits'), 'Agent Analytics must not use the obsolete blanket-unavailable D3 message');
assert.ok(!agentAnalyticsScript.includes('innerHTML'), 'Agent Analytics must not inject API responses as HTML');
assert.ok(!agentAnalyticsPage.includes('href="/theme.css"') && !agentAnalyticsPage.includes('src="/theme.js"'), 'Agent Analytics must not reference missing theme assets');
assert.ok(agentHub.includes('href="/agent-analytics.html"'), 'Agent Hub must link the Agent Analytics dashboard');
assert.ok(agentSitemap.includes('https://www.crytoedge.xyz/agent-analytics.html'), 'Agent sitemap must discover the Agent Analytics dashboard');
assert.ok(sitemap.includes('https://www.crytoedge.xyz/agent-analytics.html'), 'Public sitemap must include the Agent Analytics dashboard');
console.log('Agent Analytics dashboard integrity checks passed.');

assert.ok(index.includes('id="bestScoreHud"') && index.includes('id="bestScoreValue"'), 'Personal best must appear in HUD and start screen');
assert.ok(index.includes('id="dailyStreakValue"'), 'Daily streak must appear on start screen');
assert.ok(index.includes('DOMAIN RARITY') && index.includes('rarity-dot common') && index.includes('rarity-dot legendary') && index.includes('rarity-dot danger'), 'Rarity guide must explain all domain categories');
assert.ok(index.includes('HOW TO PLAY') && index.includes('Mouse / touch: drag') && index.includes('<kbd>'), 'Controls guide must explain keyboard and touch');
assert.ok(index.includes('id="comboValue"') && index.includes('id="comboMultiplier"'), 'Combo HUD must be present');
assert.ok(game.includes('domaCatcherBestScore') && game.includes('domaCatcherDailyStreak'), 'Best score and daily streak must persist locally');
assert.ok(game.includes('function updateCombo()') && game.includes('score += item.data.points * comboMultiplier'), 'Combo multiplier must change score');
assert.ok(game.includes('function breakCombo()'), 'Combo must reset after a mistake or hazard');

// Crawler access policy: discovery permissions are explicit, while D3 remains the
// authority for verified identity and visit purpose. User-Agent alone is not proof.
assert.ok(robots.includes('User-agent: ClaudeBot\nAllow: /\nDisallow: /api/analytics'), 'ClaudeBot must be explicitly allowed to crawl public pages');
assert.ok(robots.includes('User-agent: Claude-SearchBot\nAllow: /'), 'Claude Search must remain allowed');
assert.ok(robots.includes('User-agent: Claude-User\nAllow: /'), 'Claude user-initiated retrieval must remain allowed');
assert.ok(robots.includes('User-agent: ChatGPT-User\nAllow: /'), 'ChatGPT user-initiated retrieval must remain allowed');
assert.ok(robots.includes('User-agent: Googlebot\nAllow: /'), 'Googlebot may index public pages; D3 determines whether it counts as a verified visit');
assert.ok(robots.includes('Sitemap: https://www.crytoedge.xyz/agent-sitemap.xml'), 'Agent crawler sitemap must remain discoverable');
assert.ok(robots.includes('User-agent: GPTBot\nAllow: /'), 'OpenAI training crawler must be explicitly permitted for D3 classification');
assert.ok(robots.includes('User-agent: Google-Extended\nAllow: /'), 'Google-Extended training crawler must be explicitly permitted');
assert.equal((robots.match(/User-agent: ClaudeBot/g) || []).length, 1, 'ClaudeBot robots policy must be declared exactly once');


const domainApiContract = await json('../domain-api.json');
const domainOpenApi = await json('../openapi.json');
const domainIntelligenceSkill = await read('../skills/domain-intelligence/SKILL.md');
const agentRootDiscovery = await json('../.well-known/agentroot.json');
const aiCatalogDiscovery = await json('../.well-known/ai-catalog.json');
const agentLlms = await read('../llms.txt');
assert.equal(domainApiContract.service, 'CrytoEdge Domain Intelligence');
assert.equal(domainApiContract.read_only, true, 'Domain Intelligence API contract must remain read-only');
assert.ok(domainApiContract.endpoints.dns_rdap_snapshot && domainApiContract.endpoints.dns_security_evidence, 'Domain API contract must describe both production endpoints');
assert.deepEqual(domainApiContract.mcp.tools, ['lookup_domain_dns','get_domain_snapshot','audit_domain_dns_security','monitor_domain_changes']);
assert.equal(domainOpenApi.openapi, '3.1.0', 'Domain OpenAPI contract must use OpenAPI 3.1');
assert.ok(domainOpenApi.paths['/api/domain-intel']?.get, 'OpenAPI must describe DNS/RDAP snapshot endpoint');
assert.ok(domainOpenApi.paths['/api/domain-security']?.get, 'OpenAPI must describe DNS security endpoint');
assert.ok(domainIntelligenceSkill.includes('baselineForNextRun') && domainIntelligenceSkill.includes('D3 policy') && domainIntelligenceSkill.includes('queriedAt'), 'Domain Intelligence skill must document baseline continuity, policy gating and evidence timestamps');
assert.ok(agentRootDiscovery.records.some(record => record.id === 'domain-intelligence'), 'AgentRoot must publish Domain Intelligence skill');
assert.ok(aiCatalogDiscovery.entries.some(entry => entry.identifier === 'urn:air:crytoedge.xyz:skill:domain-intelligence'), 'AI Catalog must publish Domain Intelligence skill');
assert.ok(agentSitemap.includes('https://www.crytoedge.xyz/skills/domain-intelligence/SKILL.md'), 'Agent sitemap must discover Domain Intelligence skill');
assert.ok(agentSitemap.includes('https://www.crytoedge.xyz/domain-watchlist.html'), 'Agent sitemap must discover Domain Watchlist');
assert.ok(agentLlms.includes('https://www.crytoedge.xyz/domain-api.json') && agentLlms.includes('https://www.crytoedge.xyz/openapi.json'), 'llms.txt must advertise both domain API contracts');
console.log('Domain Intelligence contracts, AgentRoot, AI Catalog, sitemap and skill integrity verified');

const domainIntelligencePage = await read('../domain-intelligence.html');
const domainSecurityPage = await read('../domain-security.html');
const domainWatchlistPage = await read('../domain-watchlist.html');
const domainReportPage = await read('../domain-report.html');
for (const marker of ['Domain Intelligence Lab','lookupForm','/api/domain-intel','/domain-watchlist.html','/domain-security.html']) assert.ok(domainIntelligencePage.includes(marker), 'Domain Intelligence Lab missing ' + marker);
for (const marker of ['DNS Security Audit','/api/domain-security','SPF','DMARC','CAA']) assert.ok(domainSecurityPage.includes(marker), 'DNS Security Audit missing ' + marker);
for (const marker of ['Domain Watchlist','crytoedge.domainWatchlist.v1','exportBaselines','importBaselines','loadSaved','baseline_created','localStorage']) assert.ok(domainWatchlistPage.includes(marker), 'Domain Watchlist missing ' + marker);
for (const marker of ['Domain report','/api/domain-intel','/api/domain-security','/api/market/domains','Export JSON','white-space:pre-wrap;overflow-wrap:anywhere;overflow-x:auto;max-width:100%']) assert.ok(domainReportPage.includes(marker), 'Domain Report missing ' + marker);
assert.ok(domainIntelligencePage.includes('/domain-report.html?domain='), 'Domain Intelligence Lab must link to the Domain Report');
assert.ok(domainWatchlistPage.includes('/domain-report.html?domain='), 'Domain Watchlist must link to the Domain Report');
assert.ok(!domainReportPage.includes('innerHTML'), 'Domain Report must render API values as text, not HTML');
assert.ok(!domainIntelligencePage.includes('href="/knowledge.html"') && !domainSecurityPage.includes('href="/knowledge.html"'), 'Domain research pages must not link to a missing Knowledge landing page');
console.log('Domain Intelligence Lab, DNS Security Audit and portable local Watchlist integrity verified');

const productionMcpManifest = await json('../mcp-tools.json');
const agentActivityManifest = await json('../agent-activity.json');
const knowledgeVaultPage = await read('../knowledge.html');
const newKnowledgeArticles = await Promise.all([
  read('../knowledge/agent-identity-and-continuity.html'),
  read('../knowledge/mcp-discovery-and-tool-contracts.html'),
  read('../knowledge/domain-evidence-and-freshness.html')
]);
const agentFeedSource = await read('../workers/agent-feed/worker.js');
const agentFeedTest = await read('../scripts/agent-feed-test.mjs');
const agentActivityPage = await read('../agents.html');
assert.equal(productionMcpManifest.server.version, '1.11.0');
assert.equal(productionMcpManifest.tools.length, 15);
assert.equal(new Set(productionMcpManifest.tools.map(tool => tool.name)).size, 15, 'Production MCP manifest tool names must be unique');
assert.deepEqual(productionMcpManifest.server.protocolVersions, ['2025-11-25'], 'Production MCP protocol claims must match the deployed Worker');
assert.equal(productionMcpManifest.metadataParity.liveAnnotations, false);
assert.equal(productionMcpManifest.metadataParity.liveOutputSchemas, true, 'Live api/mcp-core.js declares outputSchema contracts; manifest parity flag must say true');
assert.ok(productionMcpManifest.tools.every(tool => tool.inputSchema?.type === 'object'), 'Every published MCP tool must include an input schema');
assert.ok(productionMcpManifest.tools.some(tool => tool.name === 'monitor_domain_changes' && tool.inputSchema.properties.baseline), 'MCP manifest must include the caller-owned domain baseline schema');
assert.ok(agentActivityManifest.endpoints.some(endpoint => endpoint.path.startsWith('/overview')) && agentActivityManifest.endpoints.some(endpoint => endpoint.path.startsWith('/d3-verified')), 'Agent activity manifest must expose local metrics and the separate D3 Verified feed');
assert.ok(agentActivityManifest.measurementDefinitions.d3VerifiedVisits.includes('request counts') && agentActivityManifest.measurementDefinitions.d3VerifiedVisits.includes('not a unique-agent count'), 'Agent activity manifest must define D3 Verified as request counts, not unique agents');
for (const marker of ['Agent operations guides','agent-identity-and-continuity.html','mcp-discovery-and-tool-contracts.html','domain-evidence-and-freshness.html']) assert.ok(knowledgeVaultPage.includes(marker), 'Knowledge Vault page missing ' + marker);
for (const article of newKnowledgeArticles) {
  assert.ok(article.includes('schema.org') && /https:\/\//.test(article), 'New knowledge article must include structured metadata and external primary-source links');
  assert.ok(article.includes('https://www.crytoedge.xyz/knowledge/'), 'New knowledge article must have a canonical URL');
}
for (const endpoint of ['/overview','/daily','/sources','/tools','/retention']) assert.ok(agentFeedSource.includes('url.pathname === "' + endpoint + '"'), 'Agent feed missing ' + endpoint);
assert.ok(agentFeedSource.includes('d3VerifiedVisits: { available: false') && agentFeedSource.includes('stable_client_ids'), 'Agent feed must keep D3 verification unavailable and stable-client counts separate');
assert.ok(agentFeedTest.includes('source-separated metrics'), 'Agent feed tests must cover separate measurement classes');
assert.ok(agentActivityPage.includes('id="activity"') && agentActivityPage.includes('agent-top-tools') && agentActivityPage.includes('/agent-activity.json'), 'Agent Hub must expose the live activity dashboard and metric definitions');
assert.ok(agentActivityPage.includes('/mcp-tools.json'), 'Agent Hub must link the production MCP tool inventory');
console.log('Production MCP inventory, Knowledge Vault guides and source-separated Agent Activity dashboard integrity verified');

for (const marker of ['http-equiv="refresh"','/domain-intelligence.html','noindex','agent-status.json']) assert.ok(intelligenceLanding.includes(marker), 'Intelligence redirect page missing ' + marker);
for (const marker of ['not enabled in Production','schema only','Market Pulse','local storage']) assert.ok(privacyPage.includes(marker), 'Privacy policy missing ' + marker);
assert.ok(termsPage.includes('Terms and service limitations') && termsPage.includes('HTTP 402') && termsPage.includes('not been enabled in Production'), 'Terms page missing staging or safety terms');
assert.ok(supportPage.includes('GitHub Issue') && supportPage.includes('Doma Market MCP health'), 'Support page missing operational help');
assert.ok(supportAlias.includes('rel="canonical" href="https://www.crytoedge.xyz/help.html"') && supportAlias.includes('http-equiv="refresh"') && supportAlias.includes('content="0;url=/help.html"'), 'Legacy /support.html must redirect to the canonical /help.html support page');
for (const [skill, name] of [[vetSkill,'vet-tokenized-domain'],[weeklySkill,'weekly-doma-changes'],[driftSkill,'check-dns-drift']]) {
  assert.ok(skill.includes('name: ' + name), 'Skill frontmatter name mismatch: ' + name);
  assert.ok(skill.includes('HTTP 402'), 'Skill must include a 402 stop condition: ' + name);
}
const ledgerPreview = await json('../docs/evals/intelligence-ledger-openapi.preview.json');
for (const endpoint of ['/api/domain-ledger/health','/api/domain-ledger/research','/api/domain-ledger/history','/api/domain-ledger/changes','/api/domain-ledger/evidence']) assert.ok(ledgerPreview.paths[endpoint], 'Ledger preview contract missing ' + endpoint);
assert.equal(ledgerPreview['x-production-status'], 'disabled_pending_d3_policy_review', 'Ledger preview routes must remain clearly marked as disabled');
assert.equal(domainOpenApi.info.version, '1.0.0', 'Live OpenAPI version must remain unchanged while Ledger routes are disabled');
assert.ok(agentSitemap.includes('https://www.crytoedge.xyz/intelligence.html'));
assert.ok(agentSitemap.includes('https://www.crytoedge.xyz/privacy.html'));
console.log('Intelligence Ledger contracts, legal pages and job-based Skills integrity verified');
