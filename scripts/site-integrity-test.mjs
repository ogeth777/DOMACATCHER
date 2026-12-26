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
const agent = await json('../agent.json');
const quickstart = await json('../agent-quickstart.json');
const challenge = await json('../agent-challenge.json');
const server = await json('../server.json');
const agentRoot = await json('../.well-known/agentroot.json');
const skill = await read('../skills/doma-catcher/SKILL.md');
const llms = await read('../llms.txt');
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
assert.equal(agent.name, 'DOMA CATCHER');
assert.equal(agent.type, 'interactive_browser_game');
assert.deepEqual(quickstart.mcp.tools, ['get_game_overview','get_game_rules','get_agent_playbook','get_agent_resources','get_agent_challenge','get_agent_quickstart','get_domain_catalog','search_domain_catalog','get_domain_catalog_stats']);
assert.equal(server.name, 'io.github.ogeth777/doma-catcher');
assert.equal(agentRoot.records.length, 2);
assert.ok(skill.includes('DOMA CATCHER'));
assert.ok(llms.includes('DOMA CATCHER') && !llms.includes('DNS/RDAP'));
for (const file of ['domain-intelligence.html','domain-security.html','domain-watchlist.html','domain-explorer.html','market-charts.html','knowledge.html','agents.html','security.html']) {
  assert.ok(!index.includes('href="/' + file + '"'), 'Homepage must not link to removed feature ' + file);
}
assert.ok(!sitemap.includes('domain-intelligence.html') && !sitemap.includes('market-charts.html'));
assert.ok(!agentSitemap.includes('domain-security-audit'));
console.log('DOMA CATCHER-only integrity checks passed.');
