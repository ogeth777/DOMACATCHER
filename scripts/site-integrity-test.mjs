import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DOMAIN_TYPES, getPublicDomainCatalog } from '../domain-catalog.js';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const parseJson = async (path) => JSON.parse(await read(path));

const agent = await parseJson('../agent.json');
const quickstart = await parseJson('../agent-quickstart.json');
const challenge = await parseJson('../agent-challenge.json');
const catalog = getPublicDomainCatalog();
const index = await read('../index.html');
const agents = await read('../agents.html');
const game = await read('../game.js');
const api = await read('../api/mcp.js');
const sitemap = await read('../sitemap.xml');

assert.equal(agent.name, 'DOMA CATCHER');
assert.equal(agent.website, 'https://www.crytoedge.xyz/');
assert.equal(quickstart.project.url, agent.website);
assert.equal(challenge.website, agent.website);
assert.equal(quickstart.browser.global, 'window.DOMACatcherAgent');
assert.equal(quickstart.mcp.endpoint, 'https://www.crytoedge.xyz/api/mcp');\nassert.deepEqual(agent.mcp_server.tools, ['get_game_overview','get_game_rules','get_agent_playbook','get_agent_resources','get_agent_challenge','get_agent_quickstart','get_domain_catalog']);
assert.equal(challenge.stateSchemaVersion, 1);
assert.ok(index.includes('<script type="module" src="game.js"></script>'));
assert.ok(index.includes('id="pauseScreen"'));
assert.ok(index.includes('id="pauseBtn"'));
assert.ok(game.includes("import { DOMAIN_TYPES } from './domain-catalog.js';"));
assert.ok(game.includes("observationFrequencyHz: 10"));
assert.ok(game.includes("estimatedTimeToPlayerMs"));
assert.ok(agents.includes('get_domain_catalog'));
assert.ok(agents.includes('get_agent_quickstart'));
assert.ok(api.includes("registerTool(\n        'get_domain_catalog'"));
assert.ok(api.includes("registerTool(\n        'get_agent_quickstart'"));
assert.ok(sitemap.includes('/agent-quickstart.json'));

const names = catalog.map((item) => item.name);
assert.equal(new Set(names).size, names.length, 'Domain names must be unique');
assert.ok(catalog.length >= 10, 'Domain catalog should contain the game domain list');
assert.equal(catalog.filter((item) => item.isHazard).length, 1, 'Expected one explicit hazard domain');
assert.ok(catalog.every((item) => ['common', 'rare', 'legendary', 'danger'].includes(item.category)));
assert.ok(catalog.every((item) => Number.isFinite(item.points) && item.points !== 0));
assert.equal(DOMAIN_TYPES.length, catalog.length);
console.log(JSON.stringify({ status: 'PASS', domainCatalogEntries: catalog.length, uniqueDomains: names.length }, null, 2));
