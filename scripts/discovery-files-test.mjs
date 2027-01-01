import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');
const json = async (path) => JSON.parse(await read(path));

const HOST = 'https://www.crytoedge.xyz';

// Every file the Agent Acquisition surface publishes. sitemap.xml is generated
// by the Agent Discovery Worker and validated separately.
const PUBLIC_FILES = [
  'agents.html',
  'docs/connect-ai-agents.md',
  'agent-connect.json',
  '.well-known/agentroot.json',
  '.well-known/ai-catalog.json',
  '.well-known/poppy.json',
  '.well-known/mcp/server-card.json',
  '.well-known/mcp/market-server-card.json',
  '.well-known/mcp/intelligence-server-card.json',
  'llms.txt',
  'agent-sitemap.xml',
  'market-skill.md',
  'market-agent.json',
  'market-server.json',
  'market.html',
  'agent-workflows.json',
  'agent-quickstart.json',
  'agent-activity.json',
  'agent.json',
  'server.json',
  'mcp-tools.json',
  'domain-api.json',
  'openapi.json'
];

// 1. Every published file must exist and be non-empty.
for (const path of PUBLIC_FILES) {
  assert.ok(existsSync(path), `published discovery file must exist: ${path}`);
  const text = await read(path);
  assert.ok(text.trim().length > 0, `${path} must not be empty`);
}

// 2. JSON files must parse and reference a known CrytoEdge host. Connection-
//    critical files must use the canonical www host; the Agent Activity Feed
//    manifest legitimately points at its separate Worker origin.
const KNOWN_HOSTS = [HOST, 'https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev'];
for (const path of PUBLIC_FILES.filter((p) => p.endsWith('.json'))) {
  const data = await json(path);
  const serialized = JSON.stringify(data);
  assert.ok(KNOWN_HOSTS.some((host) => serialized.includes(host)), `${path} must reference a known CrytoEdge host`);
}
for (const path of PUBLIC_FILES.filter((p) => p.endsWith('.json') && p !== 'agent-activity.json')) {
  const serialized = JSON.stringify(await json(path));
  assert.ok(serialized.includes(HOST), `${path} must reference the canonical production host`);
}

// 3. server.json and agent.json must agree with the live inventory.
const server = await json('server.json');
const agent = await json('agent.json');
const manifest = await json('mcp-tools.json');
const quickstart = await json('agent-quickstart.json');
const productionTools = manifest.tools.map((tool) => tool.name).sort();
assert.equal(productionTools.length, 20, 'production manifest must list 20 tools');
assert.equal(server.description, 'Free read-only MCP: DOMA CATCHER game, daily challenge, DNS/RDAP and security audit tools.', 'server.json must retain the requested concise registry description');
assert.equal(agent.mcp_tool_count, 20, 'agent.json must advertise 20 production tools');
assert.deepEqual(quickstart.mcp.tools.slice().sort(), productionTools, 'quickstart must match the production inventory');
assert.equal(server.remotes[0].url, HOST + '/api/mcp', 'server.json remote URL must be the canonical MCP URL');
assert.equal(server.remotes[0].type, 'streamable-http', 'server.json must declare streamable-http transport');

// 4. agent-connect.json: three real services, real endpoints, no credentials.
const connect = await json('agent-connect.json');
assert.equal(connect.servers.length, 3, 'connection catalog must list three services');
const endpoints = new Set(connect.servers.map((s) => s.url));
for (const service of connect.servers) {
  assert.ok(service.url.startsWith(HOST + '/api/'), `${service.id} must use a real canonical endpoint`);
  assert.equal(service.transport, 'streamable-http', `${service.id} must use streamable-http`);
}
assert.deepEqual([...endpoints].sort(), [
  HOST + '/api/mcp',
  HOST + '/api/market-mcp',
  HOST + '/api/intelligence-mcp'
].sort(), 'connection catalog endpoints must be exactly the three canonical MCP URLs');
assert.ok(JSON.stringify(connect).includes('402'), 'connection catalog must document the D3 payment gate');
assert.ok(!/(secret|token|api[_-]?key|password)/i.test(JSON.stringify(connect.clients)), 'client profiles must not embed credentials');

// 5. The three server cards must agree with the connection catalog and the tool inventories.
const { INTELLIGENCE_TOOL_NAMES } = await import('../api/intelligence-mcp.js');
const gameCard = await json('.well-known/mcp/server-card.json');
const marketCard = await json('.well-known/mcp/market-server-card.json');
const intelligenceCard = await json('.well-known/mcp/intelligence-server-card.json');
const marketManifest = await json('docs/cloudflare/doma-market-mcp-tools.json');

const gameService = connect.servers.find((s) => s.id === 'doma-catcher');
const marketService = connect.servers.find((s) => s.id === 'doma-market');
const intelligenceService = connect.servers.find((s) => s.id === 'crytoedge-intelligence');
assert.deepEqual(gameCard.tools.slice().sort(), productionTools, 'game server card tools must match the production manifest');
assert.deepEqual(marketCard.tools.slice().sort(), marketManifest.tools.map((t) => t.name).slice().sort(), 'market server card must match the market manifest');
assert.deepEqual(intelligenceCard.tools, INTELLIGENCE_TOOL_NAMES, 'intelligence server card must match the implemented tool registry');
assert.equal(gameCard.remotes[0].url, gameService.url, 'game card URL must match the catalog');
assert.equal(marketCard.remotes[0].url, marketService.url, 'market card URL must match the catalog');
assert.equal(intelligenceCard.remotes[0].url, intelligenceService.url, 'intelligence card URL must match the catalog');

// 6. Protocol versions on all three cards must be the SDK-supported set.
const SUPPORTED = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05', '2024-10-07'];
for (const [label, card] of [['game', gameCard], ['market', marketCard], ['intelligence', intelligenceCard]]) {
  assert.deepEqual(card.remotes[0].supportedProtocolVersions.slice().sort(), SUPPORTED.slice().sort(), `${label} server card must advertise the SDK-supported protocol versions`);
}

// 7. AgentRoot must expose every published skill and the connection guide.
const agentRoot = await json('.well-known/agentroot.json');
const skillUrls = new Set();
const { readdirSync } = await import('node:fs');
for (const dir of readdirSync('skills')) {
  const file = `skills/${dir}/SKILL.md`;
  assert.ok(existsSync(file), `skill must exist: ${file}`);
  skillUrls.add(HOST + '/' + file);
}
skillUrls.add(HOST + '/market-skill.md');
const rootUrls = new Set(agentRoot.records.flatMap((r) => [r.skill_md, r.url, r.endpoint].filter(Boolean)));
for (const skillUrl of skillUrls) {
  assert.ok(rootUrls.has(skillUrl), `AgentRoot must discover ${skillUrl}`);
}
assert.ok(rootUrls.has(HOST + '/docs/connect-ai-agents.md'), 'AgentRoot must discover the connection guide');
assert.ok(rootUrls.has(HOST + '/api/market-mcp'), 'AgentRoot must discover the market MCP');
const marketRootRecord = agentRoot.records.find((r) => r.id === 'doma-market-mcp');
assert.equal(marketRootRecord.d3_verification_guide, HOST + '/d3-verified-agent-requests.md', 'AgentRoot must link the D3 Verified guide');
assert.ok(rootUrls.has(HOST + '/api/intelligence-mcp') || agentRoot.records.some(r => r.id === 'domain-intelligence'), 'AgentRoot must discover domain intelligence');

// 8. AI Catalog must discover every skill and the connection catalog.
const aiCatalog = await json('.well-known/ai-catalog.json');
const catalogUrls = new Set(aiCatalog.entries.map((e) => e.url));
for (const skillUrl of skillUrls) {
  assert.ok(catalogUrls.has(skillUrl), `AI Catalog must discover ${skillUrl}`);
}
assert.ok(catalogUrls.has(HOST + '/agent-connect.json'), 'AI Catalog must discover the connection catalog');
assert.ok(catalogUrls.has(HOST + '/market-agent.json'), 'AI Catalog must discover the market machine guide');
assert.ok(catalogUrls.has(HOST + '/market-server.json'), 'AI Catalog must discover the current server manifest');
assert.ok(catalogUrls.has(HOST + '/d3-verified-agent-requests.md'), 'AI Catalog must discover the D3 Verified guide');

// ARD 1.0: all discoverable entries need natural-language query coverage.
for (const entry of aiCatalog.entries) {
  const queries = entry.representativeQueries || [];
  assert.ok(queries.length >= 2 && queries.length <= 5, `${entry.identifier} must provide 2–5 representative queries for ARD search`);
}
const skillEntries = aiCatalog.entries.filter((entry) => entry.identifier.startsWith('urn:air:crytoedge.xyz:skill:'));
for (const entry of skillEntries) assert.equal(entry.type, 'application/agent-skills+md', `${entry.identifier} must use the ARD Agent Skill media type`);
const gameMcpEntry = aiCatalog.entries.find((entry) => entry.identifier === 'urn:air:crytoedge.xyz:mcp:doma-catcher');
const marketMcpEntry = aiCatalog.entries.find((entry) => entry.identifier === 'urn:air:crytoedge.xyz:mcp:doma-market');
assert.ok(gameMcpEntry.capabilities?.includes('lookup_domain_dns') && gameMcpEntry.capabilities.includes('audit_domain_dns_security'), 'DOMA CATCHER ARD entry must expose DNS research and security capability filters');
assert.ok(marketMcpEntry.capabilities?.includes('domains.search.v1') && marketMcpEntry.capabilities.includes('marketplace.listings.v1'), 'Doma Market ARD entry must expose registry and marketplace capability filters');
const robotsTxt = await read('robots.txt');
assert.ok(robotsTxt.includes('Agentmap: ' + HOST + '/.well-known/ai-catalog.json'), 'robots.txt Agentmap must point at the primary AI Catalog 1.0 manifest');
for (const path of ['agents.html', 'market.html']) {
  const html = await read(path);
  assert.ok(html.includes('rel="ai-catalog"') && html.includes('href="/.well-known/ai-catalog.json"'), `${path} must link the primary AI Catalog for ARD discovery`);
  assert.ok(html.includes('rel="ard"') && html.includes('href="/.well-known/ard.json"'), `${path} must link the ARD manifest for discovery compatibility`);
}

// 9. llms.txt must link every installable skill and the three MCP endpoints.
const llms = await read('llms.txt');
for (const skillUrl of skillUrls) {
  assert.ok(llms.includes(skillUrl), `llms.txt must link ${skillUrl}`);
}
for (const url of [HOST + '/api/mcp', HOST + '/api/market-mcp', HOST + '/api/intelligence-mcp']) {
  assert.ok(llms.includes(url), `llms.txt must document ${url}`);
}
assert.ok(llms.includes('HTTP 402'), 'llms.txt must document the D3 payment gate');
assert.ok(llms.includes(HOST + '/d3-verified-agent-requests.md'), 'llms.txt must link the D3 Verified guide');

// 10. agent-sitemap.xml must include the new public files.
const agentSitemap = await read('agent-sitemap.xml');
for (const path of ['agents.html', 'agent-connect.json', 'market-skill.md', 'market-agent.json', 'market-server.json', 'd3-verified-agent-requests.md', 'docs/D3-VERIFIED-ANALYTICS-SETUP.md',
  '.well-known/agentroot.json', '.well-known/ai-catalog.json', '.well-known/mcp/server-card.json',
  '.well-known/mcp/market-server-card.json', '.well-known/mcp/intelligence-server-card.json']) {
  assert.ok(agentSitemap.includes(HOST + '/' + path), `agent-sitemap.xml must include /${path}`);
}
for (const skillUrl of skillUrls) {
  assert.ok(agentSitemap.includes(skillUrl), `agent-sitemap.xml must include ${skillUrl}`);
}
const publicSitemap = await read('sitemap.xml');
assert.ok(publicSitemap.includes(HOST + '/d3-verified-agent-requests.md'), 'sitemap.xml must include the D3 Verified guide');

// 11. market-skill.md and market-agent.json must agree with each other and the market manifest.
const marketSkill = await read('market-skill.md');
const marketAgent = await json('market-agent.json');
const marketServer = await json('market-server.json');
const discoveryWorker = await read('workers/agent-discovery/worker.js');
const agentHubHtml = await read('agents.html');
assert.ok(agentHubHtml.includes('<section class="grid" aria-label="Tool capabilities">'), 'Agent Hub must expose the capability grid for live discovery injection');
assert.ok(agentHubHtml.includes('d3-verified-agent-requests.md'), 'Agent Hub must link the D3 Verified request guide');
const analyticsHtml = await read('agent-analytics.html');
assert.ok(analyticsHtml.includes('metric-d3-verified'), 'Agent Analytics must expose a separate D3 Verified requests metric');
assert.ok(analyticsHtml.includes('/docs/D3-VERIFIED-ANALYTICS-SETUP.md'), 'Agent Analytics must link the read-only D3 reporting setup guide');
const d3AnalyticsGuide = await read('docs/D3-VERIFIED-ANALYTICS-SETUP.md');
assert.ok(d3AnalyticsGuide.includes('Usage: Read'), 'D3 analytics setup must request least-privilege Usage read access');
assert.ok(d3AnalyticsGuide.includes('D3_REPORTING_API_KEY'), 'D3 analytics setup must document the Worker secret name');
assert.ok(discoveryWorker.includes('9 read-only MCP tools'), 'Agent Discovery card must advertise the current nine read-only tools');
for (const tool of marketManifest.tools) {
  assert.ok(discoveryWorker.includes(tool.name), 'Agent Discovery Worker must publish live tool ' + tool.name);
}
assert.equal(marketServer.version, '1.1.0', 'server manifest version must match the published server card');
assert.equal(marketAgent.resources.d3VerificationGuide, HOST + '/d3-verified-agent-requests.md', 'machine guide must link D3 Verified requirements');
assert.ok(marketServer.documentation.some((x) => x.url === HOST + '/d3-verified-agent-requests.md'), 'server manifest must link the D3 Verified guide');
assert.ok(discoveryWorker.includes('"version":"1.1.0"'), 'Agent Discovery Worker JSON cards must use the current 1.1.0 market server version');
assert.ok(!discoveryWorker.includes('currently exposes these three tools'), 'Agent Discovery Skill must not publish the stale three-tool inventory');
assert.ok(discoveryWorker.includes('https://www.crytoedge.xyz/market-server.json'), 'Agent Discovery resources must link the server manifest');
assert.ok(discoveryWorker.includes('https://www.crytoedge.xyz/d3-verified-agent-requests.md'), 'Agent Discovery resources must link the D3 Verified guide');
assert.ok(!discoveryWorker.includes('verifiable research missions'), 'Market Pulse card must not imply mission submissions are verified visits');
assert.ok(marketSkill.includes(HOST + '/api/market-mcp'), 'market-skill.md must document the market MCP endpoint');
assert.ok(marketSkill.includes(HOST + '/market-server.json'), 'market-skill.md must link the server manifest');
assert.ok(marketSkill.includes(HOST + '/d3-verified-agent-requests.md'), 'market-skill.md must link D3 Verified requirements');
assert.equal(marketAgent.resources.serverManifest, HOST + '/market-server.json', 'market-agent.json must link the server manifest');
assert.ok(marketSkill.includes('domains.search.v1') && marketSkill.includes('intelligence.health.v1'), 'market-skill.md must document market tools');
assert.ok(marketSkill.includes('HTTP 402'), 'market-skill.md must document the D3 payment gate');
assert.equal(marketAgent.mcp.endpoint, HOST + '/api/market-mcp', 'market-agent.json must point at the market MCP');
assert.deepEqual(marketAgent.mcp.tools.slice().sort(), marketManifest.tools.map((t) => t.name).slice().sort(), 'market-agent.json tools must match the market manifest');
assert.equal(marketAgent.readOnly, true, 'market-agent.json must declare read-only access');
assert.equal(marketServer.endpoint, HOST + '/api/market-mcp', 'market-server.json must point at the canonical market MCP');
assert.deepEqual(marketServer.tools.slice().sort(), marketManifest.tools.map((t) => t.name).slice().sort(), 'market-server.json tools must match the live manifest');
assert.equal(marketServer.access.readOnly, true, 'market-server.json must declare read-only access');
assert.ok(llms.includes(HOST + '/market-server.json'), 'llms.txt must link the current market server manifest');

// 12. robots.txt must allow the discovery surfaces.
const robots = await read('robots.txt');
assert.ok(robots.includes('Sitemap: ' + HOST + '/sitemap.xml'), 'robots.txt must declare the main sitemap');
assert.ok(robots.includes('Sitemap: ' + HOST + '/agent-sitemap.xml'), 'robots.txt must declare the agent sitemap');

// 13. The deployment asset allowlist must include every published file (except sitemap.xml).
// Mirrors scripts/deploy-cloudflare-assets.mjs isPublicAsset().
const ROOT_EXCLUDED = new Set(['README.md', 'AGENTS.md', 'PUBLISH-MCP.md', 'DEPLOY-CLOUDFLARE.md', 'package.json']);
function isPublicAsset(path) {
  const lower = path.toLowerCase();
  if (path === 'sitemap.xml') return false;
  if (path === 'docs/connect-ai-agents.md') return true;
  if (lower.startsWith('.well-known/')) return ['.json', '.txt', '.xml'].some((ext) => lower.endsWith(ext));
  if (lower.startsWith('knowledge/')) return lower.endsWith('.html');
  if (lower.startsWith('skills/')) return lower.endsWith('.md');
  if (path.includes('/') || ROOT_EXCLUDED.has(path)) return false;
  return ['.html', '.css', '.js', '.json', '.xml', '.txt', '.svg', '.jpg', '.jpeg', '.png', '.md'].some((ext) => lower.endsWith(ext));
}
for (const path of [...PUBLIC_FILES, ...[...skillUrls].map((u) => u.replace(HOST + '/', ''))]) {
  if (path === 'sitemap.xml') continue;
  assert.ok(isPublicAsset(path), `deploy asset allowlist must include ${path}`);
}

// 14. Every URL in both sitemaps must map to a real repo file or a known
//     worker/API route. Catches broken links (e.g. phantom files) before they
//     are published.
const { readFileSync } = await import('node:fs');
for (const sitemapFile of ['sitemap.xml', 'agent-sitemap.xml']) {
  const sm = await read(sitemapFile);
  const urls = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  for (const url of urls) {
    const path = url.replace(HOST + '/', '').replace(/[?#].*$/, '');
    if (path === '') continue;
    // Skip worker/API routes (served dynamically, not static files).
    if (path.startsWith('api/')) continue;
    assert.ok(existsSync(path), `${sitemapFile} references ${url} but no file ${path} exists in the repo`);
  }
}

console.log(`Public discovery validation passed: ${PUBLIC_FILES.length} files, ${skillUrls.size} skills, 3 server cards, connection catalog, AgentRoot and AI Catalog consistent.`);
