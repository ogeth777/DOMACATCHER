// End-to-end agent onboarding test: validates the full path a new agent
// takes from discovering CrytoEdge to making its first successful read-only
// MCP call. This is a static/contract validation — it does not require network
// egress and does not make real external requests. It verifies that every step
// of the onboarding path has a real, discoverable, and consistent resource.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));

const HOST = 'https://www.crytoedge.xyz';

// === Step 1: Discovery ===
// A new agent must be able to discover CrytoEdge through multiple surfaces.

// 1a. robots.txt must point to sitemaps and allow agents.
const robots = read('robots.txt');
assert.ok(robots.includes('Sitemap: ' + HOST + '/sitemap.xml'), 'robots.txt must declare the main sitemap');
assert.ok(robots.includes('Sitemap: ' + HOST + '/agent-sitemap.xml'), 'robots.txt must declare the agent sitemap');
assert.ok(robots.includes('User-agent: *'), 'robots.txt must have a wildcard user-agent');
assert.ok(robots.includes('Allow: /'), 'robots.txt must allow crawling');

// 1b. llms.txt must be the agent-facing entry point.
const llms = read('llms.txt');
assert.ok(llms.includes(HOST + '/api/mcp'), 'llms.txt must document the primary MCP endpoint');
assert.ok(llms.includes(HOST + '/api/market-mcp'), 'llms.txt must document the market MCP endpoint');
assert.ok(llms.includes(HOST + '/market-server.json'), 'llms.txt must document the current market server manifest');
assert.ok(llms.includes(HOST + '/api/intelligence-mcp'), 'llms.txt must document the intelligence MCP endpoint');
assert.ok(llms.includes('staged') || llms.includes('Staged'), 'llms.txt must disclose the staged Intelligence Ledger');

// 1c. agent.json must be the machine-readable project manifest.
const agent = json('agent.json');
assert.equal(agent.name, 'DOMA CATCHER', 'agent.json must declare the project name');
assert.ok(agent.agent_quickstart, 'agent.json must point to the quickstart');

// 1d. AgentRoot must expose all services. Available endpoints are discovered
//     as endpoint records; the staged Intelligence service is discovered through
//     its skill records (it must NOT have an endpoint record that suggests it
//     is available).
const agentRoot = json('.well-known/agentroot.json');
assert.ok(agentRoot.records.length >= 17, 'AgentRoot must have at least 17 discovery records');
const rootEndpoints = agentRoot.records.map(r => r.endpoint || r.url || r.skill_md || r.server_card || r.tools_manifest);
assert.ok(rootEndpoints.some(e => e && e.includes(HOST + '/api/mcp')), 'AgentRoot must discover /api/mcp');
assert.ok(rootEndpoints.some(e => e && e.includes(HOST + '/api/market-mcp')), 'AgentRoot must discover /api/market-mcp');
assert.ok(agentRoot.records.some(r => r.id === 'intelligence-mcp' || r.id === 'intelligence-ledger'),
  'AgentRoot must discover the Intelligence service via skill records (staged)');
assert.ok(!rootEndpoints.some(e => e && e.includes(HOST + '/api/intelligence-mcp')),
  'AgentRoot must NOT list the staged Intelligence endpoint as an available endpoint');

// 1e. AI Catalog must list all services and skills.
const aiCatalog = json('.well-known/ai-catalog.json');
assert.ok(aiCatalog.entries.length >= 26, 'AI Catalog must have at least 26 entries');

// === Step 2: Installation ===
// A new agent must be able to install the Skills via the official Skills CLI.

// 2a. All 14 Skills must exist with valid frontmatter.
const skillsDir = new URL('../skills/', import.meta.url);
const { readdirSync, statSync } = await import('node:fs');
const skillDirs = readdirSync(skillsDir.pathname).filter((name) => {
  try { return statSync(skillsDir.pathname + name).isDirectory(); } catch { return false; }
});
assert.equal(skillDirs.length, 14, 'exactly 14 Skills must be published');
for (const dir of skillDirs) {
  const file = skillsDir.pathname + dir + '/SKILL.md';
  assert.ok(existsSync(file), `Skill ${dir} must have a SKILL.md`);
  const text = readFileSync(file, 'utf8');
  assert.match(text, /^---\r?\n[\s\S]*?\r?\n---/, `Skill ${dir}/SKILL.md must have frontmatter`);
  assert.ok(text.split(/\r?\n/).some(l => l === 'name: ' + dir || l === 'name: "' + dir + '"'), `Skill ${dir}/SKILL.md frontmatter name must match directory`);
}

// 2b. The Skills CLI install test must exist and validate the checkout.
assert.ok(existsSync('scripts/skills-cli-install-test.mjs'), 'skills-cli-install-test.mjs must exist');

// === Step 3: Connection ===
// A new agent must be able to connect via copy-ready client configurations.

// 3a. agent-connect.json must have all 8 client profiles.
const connect = json('agent-connect.json');
assert.equal(connect.servers.length, 3, 'must document 3 MCP services');
assert.equal(connect.clients.length, 8, 'must document 8 client profiles');
const expectedClients = ['claude-desktop', 'claude-code', 'cursor', 'cline', 'openai-chatgpt', 'windsurf', 'vscode', 'generic-http'];
assert.deepEqual(connect.clients.map(c => c.id), expectedClients, 'client profiles must match expected list');

// 3b. Every client config must reference real endpoints and have no credentials.
for (const client of connect.clients) {
  const serialized = JSON.stringify(client.config);
  const urls = [...serialized.matchAll(/https:\/\/www\.crytoedge\.xyz\/api\/[a-z-]+/g)];
  assert.ok(urls.length > 0, `${client.id} must reference at least one endpoint`);
  assert.ok(!/"(authorization|api[_-]?key|token|secret)"/i.test(serialized), `${client.id} must not embed credentials`);
}

// 3c. Ready-to-connect client configs must never include the staged HTTP 404 endpoint.
const stagedClients = connect.clients.filter(c => JSON.stringify(c.config).includes('/api/intelligence-mcp'));
assert.equal(stagedClients.length, 0, 'copy-ready client configs must include only the two live Production endpoints');
for (const client of connect.clients) {
  assert.ok(client.stagedWarning, `${client.id} must explain that Intelligence MCP is staged and excluded`);
}
assert.deepEqual(connect.recommendedSetup.connectNow, ['doma-catcher', 'doma-market']);
assert.deepEqual(connect.recommendedSetup.staged, ['crytoedge-intelligence']);

// 3d. The Agent Hub must embed the same client configs.
const hub = read('agents.html');
const embeddedMatch = hub.match(/<script type="application\/json" id="mcp-client-configs">([\s\S]*?)<\/script>/);
assert.ok(embeddedMatch, 'Agent Hub must embed client configs');
const embedded = JSON.parse(embeddedMatch[1].trim());
assert.deepEqual(embedded.map(c => c.id), connect.clients.map(c => c.id), 'Hub client list must match catalog');

// === Step 4: First read-only request ===
// A new agent must be able to make a first successful read-only call.

// 4a. The connection guide must document the initialize → tools/list → tools/call sequence.
const guide = read('docs/connect-ai-agents.md');
assert.ok(guide.includes('initialize'), 'guide must document the initialize handshake');
assert.ok(guide.includes('tools/list'), 'guide must document tools/list');
assert.ok(guide.includes('tools/call') || guide.includes('read-only call'), 'guide must document a read-only call');
assert.ok(guide.includes('HTTP 402'), 'guide must document the D3 payment gate');

// 4b. The Agent Hub must provide practical request examples.
assert.ok(hub.includes('initialize'), 'Hub must show initialize example');
assert.ok(hub.includes('tools/list'), 'Hub must show tools/list example');
assert.ok(hub.includes('tools/call'), 'Hub must show tools/call example');

// 4c. The server card must advertise protocol versions the SDK supports.
const serverCard = json('.well-known/mcp/server-card.json');
const supportedVersions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05', '2024-10-07'];
for (const version of supportedVersions) {
  assert.ok(serverCard.remotes[0].supportedProtocolVersions.includes(version), `server card must advertise ${version}`);
}

// 4d. The repository MCP tool manifest must list exactly 15 tools.
const manifest = json('mcp-tools.json');
assert.equal(manifest.tools.length, 15, 'Repository MCP tool manifest must list 15 tools');

// 4e. The quickstart must match the production manifest.
const quickstart = json('agent-quickstart.json');
assert.deepEqual(
  quickstart.mcp.tools.slice().sort(),
  manifest.tools.map(t => t.name).slice().sort(),
  'quickstart inventory must match the production manifest'
);

// === Step 5: Honest boundaries ===
// The onboarding path must never claim unavailable functionality as available.

// 5a. The staged Intelligence endpoint must never be presented as available.
assert.ok(llms.includes('staged') || llms.includes('Staged'), 'llms.txt must mark Intelligence as staged');
assert.ok(guide.includes('staged') || guide.includes('Staged'), 'guide must mark Intelligence as staged');
assert.ok(connect.servers.find(s => s.id === 'crytoedge-intelligence').staged === true, 'intelligence service must be marked staged');

// 5b. D3 verification must never be claimed.
assert.ok(llms.includes('Only Doma/D3') || llms.includes('D3 can determine'), 'llms.txt must state only D3 determines verified visits');
assert.ok(guide.includes('Only Doma/D3') || guide.includes('D3 can determine'), 'guide must state only D3 determines verified visits');

console.log('Agent onboarding test passed: discovery, installation, connection, first request, and honest boundaries all validated for the full agent path.');
