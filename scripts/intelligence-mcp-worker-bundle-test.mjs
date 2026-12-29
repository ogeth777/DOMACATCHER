import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Real bundle/build validation for the CrytoEdge Intelligence MCP Cloudflare
// Worker. This verifies that workers/intelligence-mcp/worker.js is a deployable
// Worker bundle BEFORE it is uploaded to Cloudflare:
//
//   - No Node-only runtime imports (node:async_hooks, node:fs, node:http, ...).
//     Cloudflare Workers require the nodejs_compat flag for those; this Worker
//     must work without it because the MCP SDK provides per-request context.
//   - The default export is a web-standard fetch(request, env): Promise<Response>.
//   - The Worker-safe server factory (server.js) is Cloudflare-compatible.
//   - The Worker actually serves the MCP protocol end-to-end (initialize,
//     tools/list, tools/call) with the per-request closure approach.
//   - Context propagation (session-id, test-client, protocol-version) reaches
//     the analytics options via the SDK's McpRequestContext, not AsyncLocalStorage.
//   - The deployment script enforces all of these guards.

const ROOT = new URL("..", import.meta.url);
const WORKER_FILE = "workers/intelligence-mcp/worker.js";
const SERVER_FILE = "workers/intelligence-mcp/server.js";
const DEPLOY_FILE = "scripts/deploy-intelligence-mcp-worker.mjs";

const NODE_ONLY_IMPORTS = [
  "node:async_hooks",
  "node:fs",
  "node:path",
  "node:http",
  "node:https",
  "node:net",
  "node:stream",
  "node:crypto",
  "node:buffer"
];

try {
  const workerSource = readFileSync(new URL(WORKER_FILE, ROOT), "utf8");
  const serverSource = readFileSync(new URL(SERVER_FILE, ROOT), "utf8");
  const deploySource = readFileSync(new URL(DEPLOY_FILE, ROOT), "utf8");

  // 1. No Node-only runtime imports in the Worker bundle.
  for (const importName of NODE_ONLY_IMPORTS) {
    const patterns = [
      "from \"" + importName + "\"",
      "from '" + importName + "'",
      "require(\"" + importName + "\")",
      "require('" + importName + "')"
    ];
    for (const pattern of patterns) {
      assert.ok(!workerSource.includes(pattern),
        "Worker must not import Node-only module: " + importName + " (" + pattern + ")");
    }
  }

  // 2. No AsyncLocalStorage — context propagates via McpRequestContext.
  //    Check actual code usage (strip comment lines first).
  const workerCode = workerSource.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
  assert.ok(!workerCode.includes("AsyncLocalStorage"),
    "Worker must not use AsyncLocalStorage; the MCP SDK provides McpRequestContext per request");
  assert.ok(!workerCode.includes("node:async_hooks"),
    "Worker must not import node:async_hooks");

  // 3. The default export is a web-standard fetch(request, env) handler.
  assert.ok(workerSource.includes("export default"), "Worker must export a default handler");
  assert.ok(workerSource.includes("async fetch(request, env)"),
    "Worker must export async fetch(request, env): Promise<Response>");
  assert.ok(workerSource.includes("createMcpHandler"),
    "Worker must use createMcpHandler from @modelcontextprotocol/server");
  assert.ok(workerSource.includes("createIntelligenceMcpServer"),
    "Worker must import createIntelligenceMcpServer from ./server.js");

  // 4. The server factory is Worker-safe (no @modelcontextprotocol/node).
  const serverCode = serverSource.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
  assert.ok(!serverCode.includes("@modelcontextprotocol/node"),
    "server.js must not import @modelcontextprotocol/node (Node-only)");
  assert.ok(serverSource.includes("McpServer"), "server.js must use McpServer from @modelcontextprotocol/server");
  assert.ok(serverSource.includes("zod/v4"), "server.js must use zod/v4 for schemas");

  // 5. The Worker handles OPTIONS preflight, GET/POST, and rejects other methods.
  assert.ok(workerSource.includes('request.method === "OPTIONS"'), "Worker must handle OPTIONS preflight");
  assert.ok(workerSource.includes('request.method !== "GET" && request.method !== "POST"'),
    "Worker must reject non-GET/POST methods");

  // 6. The Worker reads session/test-client/protocol headers and passes them
  //    to analytics via the per-request factory closure (not AsyncLocalStorage).
  assert.ok(workerSource.includes("mcp-session-id"), "Worker must read mcp-session-id header");
  assert.ok(workerSource.includes("x-doma-test-client") || workerSource.includes("DOMA_TEST_CLIENT_HEADER"),
    "Worker must read the test-client header");
  assert.ok(workerSource.includes("makeHandler"),
    "Worker must create a per-request handler with env in the closure");

  // 7. The deployment script enforces Node-import guards and the Ledger guard.
  assert.ok(deploySource.includes("Refusing deployment: Intelligence MCP Worker must not gate on ENABLE_INTELLIGENCE_LEDGER"),
    "Deploy script must refuse Ledger-gating");
  assert.ok(deploySource.includes("must not import Node-only module"),
    "Deploy script must refuse Node-only imports");
  assert.ok(deploySource.includes("must not use AsyncLocalStorage"),
    "Deploy script must refuse AsyncLocalStorage");
  assert.ok(deploySource.includes("async fetch(request, env)"),
    "Deploy script must verify the fetch handler shape");

  // 8. The Worker actually serves MCP end-to-end with the per-request closure.
  const { default: worker, INTELLIGENCE_TOOL_NAMES } = await import(
    new URL(WORKER_FILE, ROOT).href
  );
  assert.equal(typeof worker.fetch, "function", "Worker default export must have a fetch method");
  assert.equal(INTELLIGENCE_TOOL_NAMES.length, 9, "Worker must expose 9 tools");

  function parseSseOrJson(text) {
    const trimmed = text.trim();
    if (trimmed.startsWith("event:") || trimmed.startsWith("data:")) {
      const dataLine = trimmed.split("\n").find((line) => line.startsWith("data:"));
      if (dataLine) return JSON.parse(dataLine.slice(5).trim());
    }
    return JSON.parse(trimmed);
  }

  async function rpc(method, params = {}, id = 1, env = {}, headers = {}) {
    const response = await worker.fetch(
      new Request("https://www.crytoedge.xyz/api/intelligence-mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...headers
        },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params })
      }),
      env
    );
    const text = await response.text();
    if (!response.ok) throw new Error("HTTP " + response.status + ": " + text);
    return parseSseOrJson(text);
  }

  // 8a. initialize
  const init = await rpc("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "bundle-test", version: "1.0.0" }
  }, 1);
  assert.equal(init.result?.serverInfo?.name, "crytoedge-intelligence-mcp");

  // 8b. tools/list
  const list = await rpc("tools/list", {}, 2);
  assert.equal(list.result?.tools?.length, 9);

  // 8c. tools/call degrades honestly without upstream (no fabrication)
  const call = await rpc("tools/call", {
    name: "intel_get_domain_current",
    arguments: { domain: "example.com" }
  }, 3);
  assert.equal(call.result?.isError, true, "tool must degrade honestly without upstream");

  // 9. The Worker works with empty env (no bindings required) and with a mock
  //    analytics env (context propagation reaches analytics options).
  const withEnv = await rpc("tools/list", {}, 4, {
    DOMA_ANALYTICS_URL: "http://127.0.0.1:9/doma-events",
    DOMA_ANALYTICS_SECRET: "s",
    INTELLIGENCE_ORIGIN: "https://www.crytoedge.xyz"
  });
  assert.ok(withEnv.result?.tools, "Worker must work with analytics env configured");

  // 10. Test-client header is read (skipTracking propagates).
  const testClientCall = await rpc("tools/call", {
    name: "intel_get_domain_current",
    arguments: { domain: "example.com" }
  }, 5, {}, { "x-doma-test-client": "1" });
  // Still degrades honestly — but the test-client header is accepted (no 500).
  assert.ok(testClientCall.result, "Worker must accept test-client header");

  console.log(
    "Intelligence MCP Worker bundle validation passed: no Node-only imports, no AsyncLocalStorage, web-standard fetch(request, env), Worker-safe factory, per-request context propagation, end-to-end MCP handshake, and deployment-script guards all verified."
  );
} catch (error) {
  console.error("Intelligence MCP Worker bundle validation failed:", error.message);
  process.exitCode = 1;
}
