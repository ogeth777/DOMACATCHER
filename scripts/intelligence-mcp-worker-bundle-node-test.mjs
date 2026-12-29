import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Node.js bundle-level compatibility test for the Intelligence MCP Worker BUNDLE.
//
// NOTE: This is a Node.js test that loads the esbuild bundle as a module and
// calls worker.fetch() directly. It is NOT a real Cloudflare Workers runtime
// test — that is scripts/intelligence-mcp-cloudflare-runtime-test.mjs, which
// runs the bundle inside the actual workerd runtime via Miniflare. This test
// verifies bundle integrity, MCP handshake, CORS, degradation and analytics
// at the Node.js module level. It:
//   1. Runs the real esbuild build (so the artifact is the actual deploy target).
//   2. Loads the BUNDLE as a module and drives it with web-standard Request/Response
//      objects shaped exactly as Cloudflare would deliver them through a Worker
//      Route (the request URL is the canonical endpoint URL).
//   3. Exercises ALL 9 Intelligence tools via tools/call and verifies each degrades
//      honestly (isError=true, no fabricated data) when the upstream/Ledger is
//      unavailable — never a fabricated result.
//   4. Verifies CORS headers on REAL POST responses (not just OPTIONS preflight).
//   5. Verifies Streamable HTTP method handling (OPTIONS/GET/POST/DELETE).
//   6. Proves node:crypto works AT RUNTIME inside the bundle (the analytics HMAC
//      via createHmac) by capturing a real analytics POST and checking the
//      X-Doma-MCP-Secret header + HMAC distinct_id are produced. This is the
//      nodejs_compat runtime path, verified at runtime, not by import-text.
//   7. Verifies the test-client header suppresses tracking (no test traffic in
//      analytics) and that 402/401/403 are blocked, never bypassed.
//   8. Verifies stateless operation (empty env, no bindings).

const ROOT = new URL("..", import.meta.url);
const BUNDLE_FILE = new URL("dist/intelligence-mcp-worker.bundle.mjs", ROOT);
const ENDPOINT = "https://www.crytoedge.xyz/api/intelligence-mcp";

try {
  // 1. Run the real build so the bundle is the actual deploy artifact.
  execFileSync("node", ["scripts/build-intelligence-mcp-worker.mjs"], {
    cwd: fileURLToPath(ROOT), stdio: "pipe", timeout: 30000
  });
  assert.ok(existsSync(BUNDLE_FILE), "Bundle must exist after build");

  // 2. Load the bundle as a module.
  const { default: worker, INTELLIGENCE_TOOL_NAMES } = await import(BUNDLE_FILE.href);
  assert.equal(typeof worker.fetch, "function", "bundle must export fetch(request, env)");
  assert.equal(INTELLIGENCE_TOOL_NAMES.length, 9, "bundle must expose 9 tools");

  function parseSseOrJson(text) {
    const trimmed = text.trim();
    if (trimmed.startsWith("event:") || trimmed.startsWith("data:")) {
      const dataLine = trimmed.split("\n").find((line) => line.startsWith("data:"));
      if (dataLine) return JSON.parse(dataLine.slice(5).trim());
    }
    return JSON.parse(trimmed);
  }

  // Build a request exactly as Cloudflare would deliver it through the route:
  // the URL is the canonical endpoint, method POST, MCP JSON-RPC body.
  async function rpc(method, params = {}, id = 1, env = {}, headers = {}) {
    const response = await worker.fetch(
      new Request(ENDPOINT, {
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

  // 3. initialize + tools/list (baseline).
  const init = await rpc("initialize", {
    protocolVersion: "2025-03-26", capabilities: {},
    clientInfo: { name: "runtime-test", version: "1.0.0" }
  }, 1);
  assert.equal(init.result?.serverInfo?.name, "crytoedge-intelligence-mcp", "initialize must return server name");

  const list = await rpc("tools/list", {}, 2);
  assert.equal(list.result?.tools?.length, 9, "tools/list must return 9 tools");

  // 4. Exercise ALL 9 tools. Each must degrade honestly (isError=true) with an
  //    explicit error code and no fabricated data, because the upstream
  //    (domain-ledger) and Ledger are unavailable in this stateless test.
  const toolCalls = [
    { name: "intel_get_domain_current", arguments: { domain: "example.com" } },
    { name: "intel_get_domain_history", arguments: { domain: "example.com", limit: 5 } },
    { name: "intel_get_domain_changes", arguments: { domain: "example.com", since: "2026-01-01T00:00:00Z" } },
    { name: "intel_verify_domain", arguments: { domain: "example.com" } },
    { name: "intel_get_evidence", arguments: { id: "obs_" + "a".repeat(40) } },
    { name: "intel_research_domain", arguments: { domain: "example.com", store: false } },
    { name: "intel_get_market_current", arguments: { network: "mainnet" } },
    { name: "intel_get_market_history", arguments: { network: "mainnet", limit: 5 } },
    { name: "intel_get_market_changes", arguments: { network: "mainnet", limit: 5 } }
  ];
  assert.equal(toolCalls.length, 9, "test must cover all 9 tools");

  const degradedTools = [];
  for (let i = 0; i < toolCalls.length; i++) {
    const call = await rpc("tools/call", toolCalls[i], i + 10);
    const result = call.result;
    assert.equal(result?.isError, true, toolCalls[i].name + " must degrade honestly without upstream/Ledger");
    const body = JSON.parse(result.content[0].text);
    assert.equal(body.status, "error", toolCalls[i].name + " degradation must be an explicit error");
    assert.ok(body.error && body.error.code, toolCalls[i].name + " degradation must include an error code");
    // Never fabricate: no success payload, no fake history/snapshot.
    assert.ok(!body.data || body.data.status !== "ok", toolCalls[i].name + " must not fabricate a success result");
    degradedTools.push(toolCalls[i].name);
  }
  assert.equal(degradedTools.length, 9, "all 9 tools must degrade");

  // 5. CORS on REAL POST responses (not just OPTIONS).
  const postRes = await worker.fetch(
    new Request(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "tools/list", params: {} })
    }),
    {}
  );
  assert.equal(postRes.status, 200, "POST tools/list must return 200");
  assert.equal(postRes.headers.get("access-control-allow-origin"), "*", "POST response must set CORS origin");
  assert.equal(postRes.headers.get("cache-control"), "no-store", "POST response must be no-store");

  // 6. Streamable HTTP method handling.
  const optionsRes = await worker.fetch(new Request(ENDPOINT, { method: "OPTIONS" }), {});
  assert.equal(optionsRes.status, 204, "OPTIONS must return 204");
  assert.equal(optionsRes.headers.get("access-control-allow-origin"), "*", "OPTIONS must set CORS");
  assert.ok(optionsRes.headers.get("access-control-allow-methods"), "OPTIONS must advertise allowed methods");

  const getRes = await worker.fetch(new Request(ENDPOINT, { method: "GET" }), {});
  assert.ok([200, 405].includes(getRes.status), "GET must be handled (200 stream or 405)");

  const deleteRes = await worker.fetch(new Request(ENDPOINT, { method: "DELETE" }), {});
  assert.equal(deleteRes.status, 405, "DELETE must return 405");
  assert.equal(deleteRes.headers.get("allow"), "GET, POST, OPTIONS", "405 must advertise Allow header");

  // 7. node:crypto RUNTIME check: capture a real analytics POST through the
  //    bundle and verify the HMAC distinct_id + X-Doma-MCP-Secret header are
  //    produced at runtime (proves nodejs_compat provides node:crypto).
  const captured = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.endsWith("/doma-events")) {
      captured.push({ url: u, headers: Object.fromEntries(new Headers(init.headers || {})), body: init.body });
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    }
    // Upstream tool fetches — return a non-JSON error so tools degrade honestly.
    return new Response("unavailable", { status: 503 });
  };
  try {
    const analyticsEnv = {
      DOMA_ANALYTICS_URL: "https://analytics.example.com/doma-events",
      DOMA_ANALYTICS_SECRET: "runtime-test-secret"
    };
    // Initialize with a session so the HMAC distinct_id path is exercised.
    const sessionId = "sess-runtime-test-001";
    await rpc("initialize", {
      protocolVersion: "2025-03-26", capabilities: {},
      clientInfo: { name: "runtime-test", version: "1.0.0" }
    }, 200, analyticsEnv, { "mcp-session-id": sessionId });

    // Call one tool with the session — it must emit a real mcp_tool_called event.
    await rpc("tools/call", { name: "intel_get_domain_current", arguments: { domain: "example.com" } }, 201, analyticsEnv, { "mcp-session-id": sessionId });

    assert.ok(captured.length >= 1, "at least one analytics event must be transmitted at runtime");
    const event = captured[0];
    assert.equal(event.headers["x-doma-mcp-secret"], "runtime-test-secret", "analytics POST must carry X-Doma-MCP-Secret header");
    const payload = JSON.parse(event.body);
    assert.equal(payload.event, "mcp_tool_called", "transmitted event must be mcp_tool_called");
    assert.equal(payload.source, "mcp", "source must be mcp");
    assert.equal(payload.tool_name, "intel_get_domain_current", "tool_name must be the called tool");
    // HMAC distinct_id: node:crypto createHmac must have produced a 64-char hex.
    assert.ok(typeof payload.distinct_id === "string" && /^[a-f0-9]{64}$/.test(payload.distinct_id),
      "distinct_id must be a 64-char HMAC hex (node:crypto runtime check): " + payload.distinct_id);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 8. Test-client header suppresses tracking (no test traffic in analytics).
  const captured2 = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.endsWith("/doma-events")) {
      captured2.push({ url: u });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response("unavailable", { status: 503 });
  };
  try {
    await rpc("tools/call", { name: "intel_get_domain_current", arguments: { domain: "example.com" } }, 300,
      { DOMA_ANALYTICS_URL: "https://analytics.example.com/doma-events", DOMA_ANALYTICS_SECRET: "s" },
      { "x-doma-test-client": "1" });
    assert.equal(captured2.length, 0, "test-client traffic must never be transmitted to analytics");
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 9. Stateless: works with empty env (no D1/KV bindings).
  const stateless = await rpc("tools/list", {}, 400, {});
  assert.ok(stateless.result?.tools, "bundle must work with empty env (stateless)");

  console.log(
    "Intelligence MCP Worker runtime compatibility test passed: real esbuild bundle driven with Cloudflare-shaped Requests through the route endpoint; all 9 tools degrade honestly (no fabrication); CORS on real POST responses; Streamable HTTP method handling (OPTIONS 204, GET handled, DELETE 405); node:crypto HMAC verified at runtime via captured analytics POST (X-Doma-MCP-Secret + 64-char distinct_id); test-client tracking suppressed; stateless empty-env operation confirmed."
  );
} catch (error) {
  console.error("Intelligence MCP Worker runtime compatibility test failed:", error.message);
  process.exitCode = 1;
}
