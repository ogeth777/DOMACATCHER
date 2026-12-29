import assert from "node:assert/strict";

// Validates that the CrytoEdge Intelligence MCP Cloudflare Worker bundle
// (workers/intelligence-mcp/worker.js) serves the MCP Streamable HTTP protocol
// using the web-standard fetch(Request): Promise<Response> shape that Cloudflare
// Workers expect. This is the deployment target that resolves the
// /api/intelligence-mcp 404: the main domacatcher-preview Worker deliberately
// does not deploy runtime API code, so the Intelligence MCP service is served
// by this separate, stateless Worker instead.
//
// The Worker is stateless (no D1/KV bindings) and never enables
// ENABLE_INTELLIGENCE_LEDGER. History/changes tools degrade to upstream_unavailable
// when the Ledger is not enabled; they never fabricate history.

const { default: worker, INTELLIGENCE_TOOL_NAMES, createIntelligenceMcpServer } = await import(
  "../workers/intelligence-mcp/worker.js"
);

const WORKER_ENDPOINT = "https://www.crytoedge.xyz/api/intelligence-mcp";

function parseSseOrJson(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith("event:") || trimmed.startsWith("data:")) {
    const lines = trimmed.split("\n");
    const dataLine = lines.find((line) => line.startsWith("data:"));
    if (dataLine) return JSON.parse(dataLine.slice(5).trim());
  }
  return JSON.parse(trimmed);
}

async function rpc(method, params = {}, id = 1, env = {}) {
  const response = await worker.fetch(
    new Request(WORKER_ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream"
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params })
    }),
    env
  );
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text}`);
  return parseSseOrJson(text);
}

try {
  // 1. Worker default export has a web-standard fetch(Request, env) method.
  assert.equal(typeof worker.fetch, "function", "Worker must export a fetch(Request, env) method");

  // 2. The factory and tool list are re-exported for bundle inspection.
  assert.equal(INTELLIGENCE_TOOL_NAMES.length, 9, "Intelligence MCP must expose 9 tools");
  assert.equal(typeof createIntelligenceMcpServer, "function", "Worker must re-export createIntelligenceMcpServer");

  // 3. initialize handshake (stateless, no env bindings needed).
  const initRes = await rpc("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "intelligence-mcp-worker-test", version: "1.0.0" }
  }, 1);
  assert.equal(initRes.result?.serverInfo?.name, "crytoedge-intelligence-mcp");

  // 4. tools/list returns all 9 Intelligence tools.
  const listRes = await rpc("tools/list", {}, 2);
  const toolNames = (listRes.result?.tools || []).map((t) => t.name).sort();
  assert.deepEqual(toolNames, [...INTELLIGENCE_TOOL_NAMES].sort());

  // 5. tools/call intel_get_domain_current (read-only, no Ledger needed).
  const currentCall = await rpc("tools/call", {
    name: "intel_get_domain_current",
    arguments: { domain: "example.com" }
  }, 3);
  // Without a real upstream the tool returns an upstream_unavailable error,
  // which is the honest degradation path — never a fabricated result.
  assert.equal(currentCall.result?.isError, true, "intel_get_domain_current must degrade honestly without upstream");
  const currentBody = JSON.parse(currentCall.result.content[0].text);
  assert.equal(currentBody.status, "error");
  assert.ok(currentBody.error.code, "Degradation must include an error code");

  // 6. tools/call intel_get_domain_history degrades to no_baseline/unavailable
  //    without the Ledger — it must NOT fabricate history.
  const histCall = await rpc("tools/call", {
    name: "intel_get_domain_history",
    arguments: { domain: "example.com", limit: 5 }
  }, 4);
  assert.equal(histCall.result?.isError, true, "intel_get_domain_history must not fabricate history without Ledger");

  // 7. OPTIONS preflight returns 204 with CORS headers.
  const optionsRes = await worker.fetch(
    new Request(WORKER_ENDPOINT, { method: "OPTIONS" }),
    {}
  );
  assert.equal(optionsRes.status, 204);
  assert.equal(optionsRes.headers.get("access-control-allow-origin"), "*");

  // 8. Invalid method returns 405.
  const badMethodRes = await worker.fetch(
    new Request(WORKER_ENDPOINT, { method: "DELETE" }),
    {}
  );
  assert.equal(badMethodRes.status, 405);

  // 9. Worker remains stateless: it accepts an empty env and does not require bindings.
  const statelessRes = await rpc("tools/list", {}, 9, {});
  assert.ok(statelessRes.result?.tools, "Worker must work with empty env (no bindings required)");

  // 10. Safety: the Worker source must not enable the Intelligence Ledger.
  const fs = await import("node:fs");
  const source = fs.readFileSync(new URL("../workers/intelligence-mcp/worker.js", import.meta.url), "utf8");
  assert.ok(!source.includes("ENABLE_INTELLIGENCE_LEDGER === \"true\""), "Worker must not enable ENABLE_INTELLIGENCE_LEDGER");

  console.log(
    "Intelligence MCP Worker test passed: web-standard fetch, initialize, tools/list (9 tools), read-only degradation, CORS preflight, stateless env, and Ledger-disabled guard all verified."
  );
} catch (error) {
  console.error("Intelligence MCP Worker test failed:", error.message);
  process.exitCode = 1;
}
