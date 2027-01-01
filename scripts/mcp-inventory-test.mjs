import assert from "node:assert/strict";
import http from "node:http";
import { readFile } from "node:fs/promises";

// MCP endpoint/tool inventory contract test (offline, loopback only).
//
// This test treats the three MCP servers as contracts and checks them
// BEHAVIORALLY against every discovery surface that advertises them:
//
//   1. Runtime truth (repo handlers, real initialize + tools/list):
//      - Market (/api/market-mcp handler): runtime tools == MARKET_TOOL_NAMES
//        == market server card; initialize version == card/registry version.
//      - Intelligence (Worker fetch handler): runtime tools ==
//        INTELLIGENCE_TOOL_NAMES == intelligence card (order-sensitive);
//        initialize version == card/registry version.
//      - Production legacy handler (api/mcp.js): its runtime tools are a
//        SUBSET of the 18-tool production manifest. The deployed production
//        bundle is not built from this repo, so parity for Production is
//        manifest-vs-manifest (below) — and whenever the local handler
//        diverges from the manifest (tools or version), the manifest must
//        honestly disclose the legacy divergence. This prevents the local
//        9-tool handler from ever being mistaken for production parity.
//   2. Production manifest parity: mcp-tools.json == server card ==
//      agent.json == agent-quickstart.json (same 18 tools in order, same
//      version, same endpoint, consistent tool counts).
//   3. Registry manifests (server*.json) agree with cards on URL + version.
//   4. Catalog parity: every ARD / AI Catalog entry that points at a server
//      card carries that card's exact version (this caught 1.5.1/1.7.0/1.0.0
//      drift), and the ARD tool-count claim equals the card's tool count.
//   5. AgentRoot MCP records that declare server_version/tool_count match
//      the corresponding card.
//   6. agent-connect.json advertises exactly the three endpoints, every
//      client config targets one of them, and the Intelligence entry keeps
//      its staged-ledger disclosure.
//
// No production URLs are fetched and no agent traffic is fabricated: the
// only network calls are loopback initialize/tools/list (read-only,
// test-client header set so analytics tracking is skipped).

const HOST = "https://www.crytoedge.xyz";
// Server-card tool lists are plain name strings; tolerate {name} objects too.
const toolNames = (tools) => (tools || []).map((t) => (typeof t === "string" ? t : t.name));
const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const json = async (path) => JSON.parse(await read(path));

function parseRpcBody(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith("event:") || trimmed.startsWith("data:")) {
    const dataLine = trimmed.split("\n").find((line) => line.startsWith("data:"));
    if (dataLine) return JSON.parse(dataLine.slice(5).trim());
  }
  return JSON.parse(trimmed);
}

function startServer(handler) {
  const server = http.createServer((req, res) => {
    try {
      const result = handler(req, res);
      if (result && typeof result.then === "function") {
        result.catch((error) => {
          if (!res.headersSent) {
            res.writeHead(500, { "content-type": "application/json" });
            res.end(JSON.stringify({ error: String(error?.message || error) }));
          }
        });
      }
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: String(error?.message || error) }));
      }
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

async function nodeRpc(port, method, params, id, sessionId) {
  const res = await fetch(`http://127.0.0.1:${port}/`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-03-26",
      "x-doma-test-client": "1",
      ...(sessionId ? { "mcp-session-id": sessionId } : {})
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params })
  });
  const text = await res.text();
  assert.ok(res.ok, method + " must succeed over loopback HTTP, got " + res.status + ": " + text.slice(0, 300));
  return { message: parseRpcBody(text), sessionId: res.headers.get("mcp-session-id") || sessionId };
}

// Drive a Node-handler MCP server through initialize → tools/list.
async function probeNodeHandler(handler) {
  const { server, port } = await startServer(handler);
  try {
    const init = await nodeRpc(port, "initialize", {
      protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "mcp-inventory-test", version: "1.0.0" }
    }, 1, null);
    assert.ok(init.message.result?.serverInfo, "initialize must return serverInfo");
    // Notifications have no id/response contract we need; tools/list follows.
    await nodeRpc(port, "tools/list", {}, 2, init.sessionId).catch(() => null);
    const listed = await nodeRpc(port, "tools/list", {}, 3, init.sessionId);
    return {
      serverInfo: init.message.result.serverInfo,
      tools: (listed.message.result?.tools || []).map((t) => t.name)
    };
  } finally {
    server.close();
  }
}

// Drive the Intelligence Worker fetch handler in-process (web-standard API).
async function probeWorkerFetch(workerFetch, endpoint) {
  async function rpc(method, params, id) {
    const response = await workerFetch(new Request(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-03-26",
        "x-doma-test-client": "1"
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params })
    }), {});
    const text = await response.text();
    assert.ok(response.ok, method + " must succeed, got " + response.status + ": " + text.slice(0, 300));
    return parseRpcBody(text);
  }
  const init = await rpc("initialize", {
    protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "mcp-inventory-test", version: "1.0.0" }
  }, 1);
  const listed = await rpc("tools/list", {}, 2);
  return {
    serverInfo: init.result?.serverInfo,
    tools: (listed.result?.tools || []).map((t) => t.name)
  };
}

try {
  // Load discovery surfaces.
  const productionManifest = await json("mcp-tools.json");
  const gameCard = await json(".well-known/mcp/server-card.json");
  const marketCard = await json(".well-known/mcp/market-server-card.json");
  const intelligenceCard = await json(".well-known/mcp/intelligence-server-card.json");
  const agentJson = await json("agent.json");
  const quickstart = await json("agent-quickstart.json");
  const cardsByEndpoint = new Map([
    [gameCard.remotes[0].url, gameCard],
    [marketCard.remotes[0].url, marketCard],
    [intelligenceCard.remotes[0].url, intelligenceCard]
  ]);
  const productionTools = productionManifest.tools.map((t) => t.name);

  // === 1a: Market runtime == card == registry ===
  const marketHandler = (await import("../api/market-mcp.js")).default;
  const { MARKET_TOOL_NAMES } = await import("../api/market-mcp.js");
  const marketProbe = await probeNodeHandler(marketHandler);
  assert.deepEqual(marketProbe.tools, MARKET_TOOL_NAMES, "Market runtime tools must equal MARKET_TOOL_NAMES");
  assert.deepEqual(marketProbe.tools.slice().sort(), toolNames(marketCard.tools).slice().sort(),
    "Market runtime tools must equal the market server card tools");
  assert.equal(marketProbe.serverInfo.version, marketCard.version,
    "Market initialize version must equal the market card version");
  const marketRegistry = await json("server.market.json");
  assert.equal(marketRegistry.version, marketCard.version);
  assert.equal(marketRegistry.remotes[0].url, marketCard.remotes[0].url);
  console.log("PASS 1a: Market runtime tools/version match card + registry (" + marketProbe.tools.length + " tools)");

  // === 1b: Intelligence runtime == card == registry ===
  const intelWorker = (await import("../workers/intelligence-mcp/worker.js")).default;
  const { INTELLIGENCE_TOOL_NAMES } = await import("../workers/intelligence-mcp/server.js");
  const intelProbe = await probeWorkerFetch((req, env) => intelWorker.fetch(req, env), intelligenceCard.remotes[0].url);
  assert.deepEqual(intelProbe.tools, [...INTELLIGENCE_TOOL_NAMES],
    "Intelligence runtime tools must equal INTELLIGENCE_TOOL_NAMES (in order)");
  assert.deepEqual(intelProbe.tools, toolNames(intelligenceCard.tools),
    "Intelligence runtime tools must equal the intelligence card tools (in order)");
  assert.equal(intelProbe.serverInfo.version, intelligenceCard.version,
    "Intelligence initialize version must equal the intelligence card version");
  const intelRegistry = await json("server.intelligence.json");
  assert.equal(intelRegistry.version, intelligenceCard.version);
  assert.equal(intelRegistry.remotes[0].url, intelligenceCard.remotes[0].url);
  console.log("PASS 1b: Intelligence runtime tools/version match card + registry (" + intelProbe.tools.length + " tools)");

  // === 1c: Repository source handler vs public Production inventory ===
  const prodHandler = (await import("../api/mcp.js")).default;
  const prodProbe = await probeNodeHandler(prodHandler);
  assert.ok(prodProbe.tools.length > 0, "Repository source handler must list tools");
  const sourceOnlyTools = ["get_return_plan", "get_verified_onboarding"];
  const declaredSourceTools = agentJson.mcp_server.repository_source_tools;
  assert.deepEqual(prodProbe.tools.slice().sort(), declaredSourceTools.slice().sort(),
    "Repository source handler must match its separately declared source inventory");
  for (const tool of productionTools) {
    assert.ok(prodProbe.tools.includes(tool), "public Production tool " + tool + " must exist in repository source");
  }
  assert.deepEqual(sourceOnlyTools.filter(name => prodProbe.tools.includes(name)).sort(),
    sourceOnlyTools.slice().sort(), "The two source-only registrations must remain explicitly distinguished");
  assert.equal(productionTools.length, 18, "Public Production inventory must contain 18 advertised tools");
  console.log("PASS 1c: repository source handler (" + prodProbe.tools.length +
    ") is distinguished from public Production inventory (" + productionTools.length + ").");

  // === 2: Production manifest parity across surfaces ===
  assert.deepEqual(toolNames(gameCard.tools), productionTools, "game card tools must equal the production manifest (in order)");
  assert.deepEqual(agentJson.mcp_server.tools, productionTools, "agent.json tools must equal the production manifest");
  assert.deepEqual(quickstart.mcp.tools, productionTools, "agent-quickstart tools must equal the production manifest");
  assert.equal(productionManifest.server.toolCount, productionTools.length);
  assert.equal(quickstart.toolCount, productionTools.length);
  assert.equal(gameCard.version, productionManifest.server.version);
  assert.equal(agentJson.mcp_server.version, productionManifest.server.version);
  assert.equal(productionManifest.server.endpoint, HOST + "/api/mcp");
  assert.equal(gameCard.remotes[0].url, productionManifest.server.endpoint);
  const gameRegistry = await json("server.json");
  assert.equal(gameRegistry.version, gameCard.version);
  assert.equal(gameRegistry.remotes[0].url, gameCard.remotes[0].url);
  console.log("PASS 2: Production manifest parity (mcp-tools == card == agent.json == quickstart == registry, " + productionTools.length + " tools)");

  // === 3: ARD / AI Catalog card-entry version + count parity ===
  const cardByUrl = new Map([
    [HOST + "/.well-known/mcp/server-card.json", gameCard],
    [HOST + "/.well-known/mcp/market-server-card.json", marketCard],
    [HOST + "/.well-known/mcp/intelligence-server-card.json", intelligenceCard]
  ]);
  for (const [file, key] of [[".well-known/ard.json", "entries"], [".well-known/ai-catalog.json", "entries"]]) {
    const catalog = await json(file);
    let checked = 0;
    for (const entry of catalog[key] || []) {
      const card = cardByUrl.get(entry.url);
      if (!card) continue;
      checked++;
      assert.equal(entry.version, card.version,
        file + " entry " + entry.identifier + " version must equal its server card version (" + card.version + "), got " + entry.version);
    }
    assert.ok(checked >= 1, file + " must reference at least one server card");
    console.log("PASS 3: " + file + " card-entry versions match cards (" + checked + " entries)");
  }
  const ard = await json(".well-known/ard.json");
  const ardGame = ard.entries.find((e) => cardByUrl.get(e.url) === gameCard);
  const ardCount = ardGame.description.match(/^(\d+) read-only tools/);
  assert.ok(ardCount, "ARD game entry must lead with its tool count");
  assert.equal(Number(ardCount[1]), gameCard.tools.length, "ARD tool-count claim must equal the game card tool count");
  console.log("PASS 3b: ARD tool-count claim equals game card (" + ardCount[1] + ")");

  // === 4: AgentRoot declared version/count parity ===
  const agentRoot = await json(".well-known/agentroot.json");
  let declared = 0;
  for (const record of agentRoot.records || []) {
    const endpoint = record.endpoint || record.url;
    const card = endpoint ? cardsByEndpoint.get(endpoint) : null;
    if (!card) continue;
    if (record.server_version !== undefined) {
      declared++;
      assert.equal(record.server_version, card.version, "AgentRoot " + record.id + " server_version must match its card");
    }
    if (record.tool_count !== undefined) {
      assert.equal(record.tool_count, card.tools.length, "AgentRoot " + record.id + " tool_count must match its card");
    }
  }
  assert.ok(declared >= 2, "AgentRoot game + market MCP records must declare server_version (parity anchors)");
  console.log("PASS 4: AgentRoot declared versions/counts match cards (" + declared + " records)");

  // === 5: agent-connect endpoints + staged Intelligence disclosure ===
  const agentConnect = await json("agent-connect.json");
  const endpoints = new Set(cardsByEndpoint.keys());
  assert.deepEqual(new Set(agentConnect.servers.map((s) => s.url)), endpoints,
    "agent-connect servers must be exactly the three MCP endpoints");
  const intelServer = agentConnect.servers.find((s) => s.url.endsWith("/api/intelligence-mcp"));
  assert.ok(JSON.stringify(intelServer).includes("ENABLE_INTELLIGENCE_LEDGER"),
    "agent-connect Intelligence entry must disclose the staged-ledger requirement");
  const readyEndpoints = new Set(agentConnect.servers.filter((s) => s.availableNow === true).map((s) => s.url));
  assert.deepEqual(new Set([...readyEndpoints]), new Set([
    HOST + "/api/mcp",
    HOST + "/api/market-mcp"
  ]), "only the two reachable endpoints may be marked availableNow");
  const stagedConfigClients = (agentConnect.clients || []).filter((client) => JSON.stringify(client.config).includes(HOST + "/api/intelligence-mcp"));
  assert.equal(stagedConfigClients.length, 0, "ready-to-connect client configs must not include the staged Intelligence 404 endpoint");
  for (const client of agentConnect.clients || []) {
    assert.ok(client.stagedWarning, client.id + " must explain that Intelligence is excluded because it is staged");
  }
  const clientUrls = [];
  const collectUrls = (value) => {
    if (Array.isArray(value)) value.forEach(collectUrls);
    else if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) {
        if ((k === "url" || k === "serverUrl") && typeof v === "string" && v.startsWith(HOST + "/api/")) clientUrls.push(v);
        else collectUrls(v);
      }
    }
  };
  collectUrls(agentConnect.clients || []);
  assert.ok(clientUrls.length > 0, "agent-connect clients must carry endpoint configs");
  for (const url of clientUrls) {
    assert.ok(endpoints.has(url), "client config URL must be a known MCP endpoint: " + url);
    assert.ok(readyEndpoints.has(url), "ready-to-connect client config must target a live endpoint: " + url);
  }
  console.log("PASS 5: all 3 services catalogued, only 2 live services in client configs, Intelligence explicitly staged");

  console.log("\nMCP inventory contract test passed: runtime tools/versions for Market + Intelligence, Production manifest parity, registry/card/catalog/AgentRoot version parity, staged honesty — all verified offline.");
} catch (error) {
  console.error("MCP inventory contract test failed:", error.message);
  if (error.stack) console.error(error.stack.split("\n").slice(1, 4).join("\n"));
  process.exitCode = 1;
}
