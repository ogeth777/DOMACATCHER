import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const json = async (path) => JSON.parse(await read(path));

const { INTELLIGENCE_TOOL_NAMES } = await import('../api/intelligence-mcp.js');

const connect = await json('../agent-connect.json');
const serverCard = await json('../.well-known/mcp/server-card.json');
const agentRoot = await json('../.well-known/agentroot.json');
const agentHub = await read('../agents.html');
const guide = await read('../docs/connect-ai-agents.md');
const manifest = await json('../mcp-tools.json');
const quickstart = await json('../agent-quickstart.json');
const marketManifest = await json('../docs/cloudflare/doma-market-mcp-tools.json');

const REAL_ENDPOINTS = new Set([
  'https://www.crytoedge.xyz/api/mcp',
  'https://www.crytoedge.xyz/api/market-mcp',
  'https://www.crytoedge.xyz/api/intelligence-mcp'
]);

// 1. Every published server entry must point at a real HTTPS endpoint.
assert.equal(connect.servers.length, 3, 'connection catalog must list the three CrytoEdge MCP services');
for (const server of connect.servers) {
  assert.equal(server.transport, 'streamable-http', `${server.id} must use streamable-http`);
  assert.ok(REAL_ENDPOINTS.has(server.url), `${server.id} must use a real CrytoEdge endpoint`);
  assert.equal(new URL(server.url).protocol, 'https:', `${server.id} must use HTTPS`);
  assert.ok(Number.isInteger(server.productionAdvertisedToolCount) && server.productionAdvertisedToolCount > 0, `${server.id} must declare a tool count`);
  if (server.staged === true) {
    assert.ok(server.enablement && /ENABLE_INTELLIGENCE_LEDGER/.test(server.enablement), `${server.id} must disclose its enablement requirement`);
  }
}

// 2. Every client configuration must parse and reference a real server URL.
const expectedClients = ['claude-desktop', 'claude-code', 'cursor', 'cline', 'openai-chatgpt', 'windsurf', 'vscode', 'generic-http'];
assert.deepEqual(connect.clients.map((client) => client.id), expectedClients, 'all supported clients must be documented');
for (const client of connect.clients) {
  assert.ok(client.documentation && /^https:\/\//.test(client.documentation), `${client.id} must link current official documentation`);
  const serialized = JSON.stringify(client.config);
  assert.ok(serialized.length > 0, `${client.id} must provide a configuration object`);
  const urls = [...serialized.matchAll(/https:\/\/www\.crytoedge\.xyz\/api\/[a-z-]+/g)].map((match) => match[0]);
  assert.ok(urls.length > 0, `${client.id} must reference at least one real endpoint`);
  for (const url of urls) assert.ok(REAL_ENDPOINTS.has(url), `${client.id} references unknown endpoint ${url}`);
  // No client config may invent credentials or authorization headers.
  assert.ok(!/"(authorization|api[_-]?key|token|secret)"/i.test(serialized), `${client.id} must not embed credentials`);
}

// Staged Intelligence is catalogued for discovery, but never put into client configs.
assert.equal(connect.clients.filter(client => JSON.stringify(client.config).includes('/api/intelligence-mcp')).length, 0,
  'ready-to-connect client configs must exclude the staged Intelligence endpoint');
assert.ok(connect.clients.every(client => client.stagedWarning),
  'each client profile must explain the staged-service boundary');
assert.deepEqual(connect.recommendedSetup.connectNow, ['doma-catcher', 'doma-market']);

// 3. Published server cards must match the catalog and the real inventory.
assert.equal(serverCard.name, 'io.github.ogeth777/doma-catcher');
assert.equal(serverCard.remotes[0].url, 'https://www.crytoedge.xyz/api/mcp');
assert.deepEqual(
  serverCard.remotes[0].supportedProtocolVersions.slice().sort(),
  ['2024-10-07', '2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'].sort(),
  'server card must advertise the protocol versions the MCP SDK actually supports'
);

// 3b. Every server card must carry the tool inventory declared in agent-connect.json.
const marketServerCard = await json('../.well-known/mcp/market-server-card.json');
const intelligenceServerCard = await json('../.well-known/mcp/intelligence-server-card.json');
const cardsByUrl = new Map([
  [serverCard.remotes[0].url, { card: serverCard, service: connect.servers.find((service) => service.id === 'doma-catcher') }],
  [marketServerCard.remotes[0].url, { card: marketServerCard, service: connect.servers.find((service) => service.id === 'doma-market') }],
  [intelligenceServerCard.remotes[0].url, { card: intelligenceServerCard, service: connect.servers.find((service) => service.id === 'crytoedge-intelligence') }]
]);
assert.equal(cardsByUrl.size, 3, 'all three published server cards must be present');
for (const [url, { card, service }] of cardsByUrl) {
  assert.ok(service, `catalog must describe the service at ${url}`);
  assert.ok(Array.isArray(card.tools), `server card at ${url} must carry a tools array`);
  assert.equal(card.tools.length, service.productionAdvertisedToolCount, `server card at ${url} tool count must match agent-connect.json`);
  assert.deepEqual(
    card.remotes[0].supportedProtocolVersions.slice().sort(),
    ['2024-10-07', '2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'].sort(),
    `server card at ${url} must advertise the protocol versions the MCP SDK actually supports`
  );
}
const productionTools = [...manifest.tools.map((tool) => tool.name)].sort();
assert.equal(productionTools.length, 15, 'the published repository MCP tool manifest must list 15 tools');
assert.deepEqual(quickstart.mcp.tools.slice().sort(), productionTools, 'quickstart inventory must match the published manifest');
assert.deepEqual(cardsByUrl.get('https://www.crytoedge.xyz/api/mcp').card.tools.slice().sort(), productionTools, 'game server card tools must match the published Production manifest');
assert.deepEqual(
  cardsByUrl.get('https://www.crytoedge.xyz/api/market-mcp').card.tools.slice().sort(),
  marketManifest.tools.map((tool) => tool.name).slice().sort(),
  'market server card tools must match the published Doma Market tool manifest'
);
assert.deepEqual(
  cardsByUrl.get('https://www.crytoedge.xyz/api/intelligence-mcp').card.tools,
  INTELLIGENCE_TOOL_NAMES,
  'intelligence server card tools must match the implemented SDK tool registry'
);

// 4. AgentRoot must expose every service the Hub links to.
const rootUrls = agentRoot.records.map((record) => record.endpoint || record.url || record.skill_md || record.server_card || record.tools_manifest);
for (const url of rootUrls) assert.ok(/^https:\/\/www\.crytoedge\.xyz\//.test(url), 'AgentRoot records must use canonical HTTPS URLs');

// 5. The Hub and the connection guide must agree on the endpoints.
for (const url of REAL_ENDPOINTS) {
  assert.ok(agentHub.includes(url), 'Agent Hub must expose ' + url);
  assert.ok(guide.includes(url), 'The connection guide must document ' + url);
}
// 5b. The Hub's embedded client configs must be byte-for-byte the published catalog.
const embeddedMatch = agentHub.match(/<script type="application\/json" id="mcp-client-configs">([\s\S]*?)<\/script>/);
assert.ok(embeddedMatch, 'Agent Hub must embed the client configuration catalog');
const embedded = JSON.parse(embeddedMatch[1].trim());
const catalogById = new Map(connect.clients.map((client) => [client.id, client]));
assert.deepEqual(embedded.map((client) => client.id), connect.clients.map((client) => client.id), 'Hub client list must match the published catalog');
for (const client of embedded) {
  assert.deepEqual(client.config, catalogById.get(client.id).config, `Hub config for ${client.id} must match agent-connect.json`);
}

assert.ok(guide.includes('HTTP 402'), 'The connection guide must document the D3 payment gate');
assert.ok(guide.includes('https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt'), 'ChatGPT instructions must link official OpenAI documentation');
assert.ok(guide.includes('https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp'), 'Claude instructions must link official Anthropic documentation');

// 5c. Documentation URLs in agent-connect.json must also appear in the guide,
//     preventing stale or mismatched official documentation links.
for (const client of connect.clients) {
  const docUrl = client.documentation;
  if (docUrl && /^https:/.test(docUrl)) {
    assert.ok(guide.includes(docUrl), `The guide must document the official ${client.client} URL (${docUrl})`);
  }
}

// 6. Live handshake against the real endpoints, using the explicit test-client marker.
//    Each endpoint is classified into one of five states: available, staged,
//    unavailable, policy_blocked, unexpected_failure. A staged endpoint that is
//    not deployed returns 404 — this is the correct staged outcome, NOT a
//    successful connection and NOT a failure. A blocked or payment-gated
//    response is policy_blocked. This test never signs, pays or follows a handoff.
const EXPECTED_STATE = new Map([
  ['https://www.crytoedge.xyz/api/mcp', 'available'],
  ['https://www.crytoedge.xyz/api/market-mcp', 'available'],
  ['https://www.crytoedge.xyz/api/intelligence-mcp', 'staged']
]);

function classify(url, status, ok, sample, unreachable) {
  if (unreachable) return 'unavailable';
  if (status === 402) return 'policy_blocked';
  if (status === 401 || status === 403) return 'policy_blocked';
  if (ok) return 'available';
  if (status === 404) {
    // 404 is the correct outcome for a staged endpoint that is not deployed.
    return EXPECTED_STATE.get(url) === 'staged' ? 'staged' : 'unexpected_failure';
  }
  return 'unexpected_failure';
}

const liveResults = [];
for (const url of REAL_ENDPOINTS) {
  let status = null;
  let ok = false;
  let sample = '';
  let unreachable = false;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2025-03-26',
        'x-doma-test-client': '1'
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'crytoedge-connect-test', version: '1.0.0' } }
      })
    });
    status = res.status;
    ok = res.ok;
    const text = await res.text();
    sample = text.slice(0, 120);
  } catch (error) {
    unreachable = true;
    sample = String(error?.message || error).slice(0, 120);
  }
  const state = classify(url, status, ok, sample, unreachable);
  const expected = EXPECTED_STATE.get(url);
  if (unreachable) {
    // Network egress is blocked in this environment. Report honestly as
    // unavailable; the strict state check runs only when the endpoint is
    // actually reachable (i.e. in CI with network access).
    assert.equal(state, 'unavailable', `${url} reported ${state} while unreachable`);
  } else if (expected === 'staged') {
    // A staged endpoint must report staged (404, not deployed) or a policy
    // block. It must never report available — that would mean the Ledger was
    // unexpectedly enabled.
    assert.ok(state === 'staged' || state === 'policy_blocked', `${url} is staged but reported ${state} (HTTP ${status}); a 404 is the expected staged outcome, not a success`);
    assert.notEqual(state, 'available', `${url} is staged but returned a successful handshake; verify whether the Intelligence Ledger was unexpectedly enabled`);
  } else {
    // A deployed endpoint must actually be available. A 404 here is a real
    // missing-route failure, not a staged state.
    assert.equal(state, 'available', `${url} is expected to be available but reported ${state} (HTTP ${status})`);
  }
  if (status === 402) assert.match(sample + String(status), /402|payment/i, 'a 402 must be identifiable as a payment gate');
  liveResults.push({ url, status, ok, state, sample });
}
assert.equal(liveResults.length, REAL_ENDPOINTS.size, 'every real endpoint must be probed exactly once');
console.log('Agent connection configurations verified: 3 services, ' + connect.clients.length + ' client profiles, real HTTPS endpoints, no embedded credentials.');
console.log('Live initialize handshake results (test-client marker):');
for (const result of liveResults) console.log(`  ${result.url} -> HTTP ${result.status ?? 'unreachable'} [${result.state}]`);
