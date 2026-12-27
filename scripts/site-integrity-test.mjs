import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const json = async (path) => JSON.parse(await read(path));

const index = await read('../index.html');
const game = await read('../game.js');
const css = await read('../style.css');
const catalog = await read('../domain-catalog.js');
const catalogApi = await read('../api/domain-catalog.js');
const mcp = await read('../api/mcp.js');
const dbIndexesMigration = await read('../migrations/0002_agent_activity_indexes.sql');
assert.ok(dbIndexesMigration.includes('agent_activity_agent_created_idx'), 'D1 migration must index per-agent activity timelines');
assert.ok(dbIndexesMigration.includes('agent_activity_agent_id_idx'), 'D1 migration must index recent per-agent activity');
assert.ok(dbIndexesMigration.includes('agent_activity_mission_evidence_idx'), 'D1 migration must index mission evidence checks');
assert.ok(dbIndexesMigration.includes('agent_mission_reports_agent_updated_idx'), 'D1 migration must index per-agent mission report history');
assert.equal((dbIndexesMigration.match(/CREATE INDEX IF NOT EXISTS/g) || []).length, 4, 'D1 index migration must remain idempotent and contain exactly four indexes');
const agent = await json('../agent.json');
const quickstart = await json('../agent-quickstart.json');
const challenge = await json('../agent-challenge.json');
assert.equal(challenge.schemaVersion, 2, 'Daily challenge schema must be current');
assert.equal(challenge.challengeEndpoint, 'https://www.crytoedge.xyz/api/agent-challenge', 'Published challenge endpoint must use the live Worker route');
assert.equal(challenge.dailyRotation?.timezone, 'UTC', 'Daily task rotation must use UTC');
const dailyTasks = challenge.dailyRotation?.dailyTasks;
assert.ok(Array.isArray(dailyTasks) && dailyTasks.length >= 7, 'Daily challenge must provide a full week of rotating tasks');
assert.equal(new Set(dailyTasks.map((task) => task.id)).size, dailyTasks.length, 'Daily challenge task IDs must be unique');
assert.ok(challenge.returnLoop?.persistence?.website?.includes('best score'), 'Daily challenge must use the existing shared leaderboard');
assert.ok(challenge.returnLoop?.persistence?.agent?.includes('durable memory'), 'Daily challenge must define agent-side continuity');
assert.ok(challenge.dailyRotation?.targetSelection?.source?.includes('/api/domain-catalog'), 'Daily focus target must come from the live game catalog');
const server = await json('../server.json');
const agentRoot = await json('../.well-known/agentroot.json');
const skill = await read('../skills/doma-catcher/SKILL.md');
const domainSecuritySkill = await read('../skills/domain-security-audit/SKILL.md');
const aiCatalog = await json('../.well-known/ai-catalog.json');
const llms = await read('../llms.txt');
const about = await read('../about.html');
const faq = await read('../faq.html');
const installGuide = await read('../llms-install.md');
const readme = await read('../README.md');
assert.ok(skill.includes('https://www.crytoedge.xyz/api/agent-challenge'), 'Agent Skill must link to the live daily challenge endpoint');
assert.ok(llms.includes('https://www.crytoedge.xyz/api/agent-challenge'), 'Agent overview must link to the live daily challenge endpoint');
const sitemap = await read('../sitemap.xml');
const agentSitemap = await read('../agent-sitemap.xml');

for (const id of ['gameCanvas','startBtn','leaderboardScreen','leaderboardList','gameMenuScreen']) {
  assert.ok(index.includes('id="' + id + '"'), 'Homepage must retain game element ' + id);
}
assert.ok(index.includes('<script type="module" src="/game.js"></script>'), 'Homepage must load the game engine');
assert.ok(game.includes('DOMACatcherAgent') && game.includes('gameCanvas'), 'Game engine and browser-agent API must remain');
assert.ok(css.includes('#gameCanvas') || css.includes('canvas'), 'Game stylesheet must style the game canvas');
assert.ok(catalog.includes('legendary') && catalog.includes('danger'), 'Shared game catalog must include rewards and hazards');
assert.ok(catalogApi.includes('searchPublicDomainCatalog'), 'Game catalog API must remain functional');
assert.ok(mcp.includes('get_game_overview') && mcp.includes('get_game_rules') && mcp.includes('search_domain_catalog'), 'Game MCP tools must remain');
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
assert.ok(index.includes('name="robots" content="index,follow,max-image-preview:large"'), 'Homepage must expose crawler indexing directives');
assert.ok(index.includes('name="twitter:card" content="summary_large_image"'), 'Homepage must define a large social preview card');
assert.ok(index.includes('property="og:site_name" content="DOMA CATCHER"'), 'Homepage must define its social site identity');
assert.ok(index.includes('.ce-home-links .ce-home-link-primary'), 'Campaign links must have distinct responsive styling');
assert.equal(agent.name, 'DOMA CATCHER');
assert.equal(agent.type, 'interactive_browser_game');
assert.equal(agent.mcp_tool_count, 9, 'Agent manifest must describe the nine registered game-only MCP tools');
assert.ok(readme.includes('current repository MCP source registers nine read-only game tools'), 'README must describe the current nine-tool repository source');
assert.ok(!readme.includes('publishes 18 read-only tools'), 'README must not present historical production tool count as current truth');
assert.ok(about.includes('/api/domain-catalog') && about.includes('/skills/doma-catcher/SKILL.md'), 'About page must link to live catalog and maintained Agent Skill');
assert.ok(!about.includes('/domain-explorer.html') && !about.includes('/agents.html'), 'About page must not link to removed pages');
assert.ok(faq.includes('current MCP tools retrieve project and game-catalog information'), 'FAQ must accurately describe current MCP scope');
assert.ok(installGuide.includes('/api/agent-challenge') && installGuide.includes('--skill doma-catcher') && installGuide.includes('--skill domain-security-audit') && installGuide.includes('ogeth777/DOMACATCHER'), 'Agent install guide must reference both maintained Skills with the correct repository');
assert.ok(domainSecuritySkill.includes('audit_domain_dns_security') && domainSecuritySkill.includes('monitor_domain_changes') && domainSecuritySkill.includes('baselineForNextRun'), 'Domain Security Audit Skill must document live read-only tools and caller-managed baselines');
assert.ok(domainSecuritySkill.includes('/api/domain-security?domain=') && domainSecuritySkill.includes('/api/domain-intel?domain='), 'Domain Security Audit Skill must link to the live public APIs');
assert.equal(quickstart.mcp.toolCount, 9, 'Quickstart MCP section must describe the nine registered game-only MCP tools');
assert.equal(quickstart.toolCount, 9, 'Quickstart root toolCount must match its MCP tool list');
assert.equal(quickstart.mcp.tools.length, quickstart.toolCount, 'Quickstart root and MCP tool counts must agree');
assert.deepEqual(quickstart.mcp.tools, ["get_game_overview","get_game_rules","get_agent_playbook","get_agent_resources","get_agent_challenge","get_agent_quickstart","get_domain_catalog","search_domain_catalog","get_domain_catalog_stats"]);
const expectedMcpTools = quickstart.mcp.tools;
const registeredMcpTools = [...mcp.matchAll(/server\.registerTool\(\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);
assert.deepEqual(registeredMcpTools, expectedMcpTools, 'MCP source registrations must exactly match the published quickstart tool list');
assert.deepEqual(agent.mcp_server.tools, expectedMcpTools, 'Agent manifest MCP tools must match the published quickstart tool list');
assert.equal(agent.mcp_tool_count, registeredMcpTools.length, 'Agent manifest MCP tool count must match source registrations');
assert.equal(server.version, '1.7.0', 'MCP Registry manifest version must match the current source contract');
for (const toolName of expectedMcpTools) {
  assert.ok(skill.includes('`' + toolName + '`'), 'Agent Skill is missing MCP tool ' + toolName);
  assert.ok(llms.includes('`' + toolName + '`'), 'llms.txt is missing MCP tool ' + toolName);
}
assert.ok(skill.includes('live Production GET descriptor currently reports version 1.6.0 and 18 advertised tools') && llms.includes('live Production GET descriptor currently reports version 1.6.0 and 18 advertised tools'), 'Public agent documentation must distinguish live production descriptor from repository source');

assert.equal(server.name, 'io.github.ogeth777/doma-catcher');
assert.equal(agentRoot.records.length, 5);
assert.ok(agentRoot.records.some(record => record.id === 'doma-market-mcp' && record.endpoint.endsWith('/api/market-mcp')), 'AgentRoot must discover the separate Doma Market MCP');
assert.ok(agentRoot.records.some(record => record.id === 'doma-market' && record.skill_md.endsWith('/market-skill.md')), 'AgentRoot must discover the Doma Market Skill');
assert.ok(agentRoot.records.some(record => record.id === 'domain-security-audit' && record.skill_md.endsWith('/skills/domain-security-audit/SKILL.md')), 'AgentRoot must discover the Domain Security Audit Skill');
assert.ok(aiCatalog.entries.some(entry => entry.identifier === 'urn:air:crytoedge.xyz:skill:domain-security-audit' && entry.url.endsWith('/skills/domain-security-audit/SKILL.md')), 'AI Catalog must discover the Domain Security Audit Skill');
assert.ok(aiCatalog.entries.some(entry => entry.identifier === 'urn:air:crytoedge.xyz:mcp:doma-market' && entry.url.endsWith('/market-server-card.json')), 'AI Catalog must discover the separate Doma Market MCP');
assert.ok(aiCatalog.entries.some(entry => entry.identifier === 'urn:air:crytoedge.xyz:skill:doma-market' && entry.url.endsWith('/market-skill.md')), 'AI Catalog must discover the Doma Market Skill');
assert.ok(aiCatalog.entries.some(entry => entry.url.endsWith('/api/knowledge-base')), 'AI Catalog must use the live Knowledge Vault API, not a missing index file');
assert.ok(skill.includes('DOMA CATCHER'));
assert.ok(llms.includes('DOMA CATCHER') && llms.includes('DNS/RDAP') && llms.includes('/skills/domain-security-audit/SKILL.md'), 'llms.txt must advertise the companion domain research Skill');
for (const file of ['domain-intelligence.html','domain-security.html','domain-watchlist.html','domain-explorer.html','market-charts.html','knowledge.html','agents.html','security.html']) {
  assert.ok(!index.includes('href="/' + file + '"'), 'Homepage must not link to removed feature ' + file);
}
assert.ok(!sitemap.includes('domain-intelligence.html') && !sitemap.includes('market-charts.html'));
for (const url of ['/llms.txt','/agent.json','/agent-quickstart.json','/skills/doma-catcher/SKILL.md','/skills/domain-security-audit/SKILL.md','/market-skill.md','/market-agent.json']) assert.ok(sitemap.includes(url), 'Public sitemap must include ' + url);
assert.ok(agentSitemap.includes('/api/agent-challenge') && agentSitemap.includes('/.well-known/ai-catalog.json') && agentSitemap.includes('/skills/domain-security-audit/SKILL.md') && agentSitemap.includes('/market-skill.md') && agentSitemap.includes('/api/market-mcp') && agentSitemap.includes('/api/knowledge-base'), 'Agent sitemap must include live challenge, discovery, market and knowledge resources');
console.log('DOMA CATCHER-only integrity checks passed.');
