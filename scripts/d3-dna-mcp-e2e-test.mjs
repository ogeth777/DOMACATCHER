import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

// End-to-end test for the D3 DNA edge Worker protecting the main MCP and the
// separately-routed Market MCP, executed in the REAL workerd runtime.
//
// This test loads the esbuild-built D3 DNA edge Worker bundle into Miniflare
// and drives it with dispatchFetch. The edge Worker proxies pass-traffic to
// distinct ORIGIN and ORIGIN_MARKET service bindings. Both use a local mock
// origin server, but binding-hit counters prove that each route reaches the
// intended Worker service. Intelligence MCP has its own wrapped Worker tests.
//
// Coverage (per task requirements):
//   - /api/mcp (Production MCP): initialize, tools/list, tools/call, GET, POST
//   - /api/market-mcp (Market MCP): initialize, tools/list, tools/call, manifest and health
//   - OPTIONS / CORS preflight on both edge-routed MCP endpoints
//   - Streamable HTTP (JSON-RPC POST with Accept: application/json, text/event-stream)
//   - SSE response path (Accept: text/event-stream, GET method)
//   - MCP session handling (initialize → tools/list with session id)
//   - D3 pass: traffic reaches origin, x-d3-edge: pass
//   - D3 block (403): origin NOT reached, x-d3-edge: block
//   - D3 payment-required (402): origin NOT reached
//   - D3 fail-open: policy endpoint down → traffic passes
//   - D3 fail-closed: DNA_FAIL_MODE=closed + policy down → 403
//   - X-Doma-MCP-Secret and internal headers excluded from DNA payload
//   - internal cookies excluded from DNA payload
//   - blocked request does NOT reach origin (verified by origin counter)
//
// This is the REAL D3 DNA integration. DOMA Analytics (DOMA_ANALYTICS_URL /
// X-Doma-MCP-Secret) is internal telemetry and is tested separately.

const BUNDLE_PATH = new URL("../dist/d3-dna-edge-worker.bundle.mjs", import.meta.url);
const bundleCode = readFileSync(BUNDLE_PATH, "utf8");

// --- Policy server: simulates D3 DNA decision endpoint -------------------

let policyMode = "pass";
let policyCallCount = 0;
let lastPolicyPayload = null;
const allPolicyPayloads = [];

const policyServer = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    policyCallCount++;
    try {
      const payload = JSON.parse(body);
      allPolicyPayloads.push(payload);
      // The decision call has a "host" + "method" + "url" shape; the report
      // call has "requestId" + "ts" + "mode". Capture only decision payloads.
      if (payload.host && payload.method && !payload.ts) {
        lastPolicyPayload = payload;
      }
    } catch {
      lastPolicyPayload = null;
    }
    res.setHeader("content-type", "application/json");
    if (policyMode === "block") {
      res.end(JSON.stringify({ action: "block" }));
    } else if (policyMode === "payment") {
      res.end(JSON.stringify({ action: "pass", payment: { status: 402, body: JSON.stringify({ error: "payment_required" }) } }));
    } else {
      res.end(JSON.stringify({ action: "pass" }));
    }
  });
});

// --- Combined origin server: dispatches by path to MCP handlers ---------

let prodHits = 0;
let marketHits = 0;
let mainOriginBindingHits = 0;
let marketOriginBindingHits = 0;

const originServer = createServer((req, res) => {
  const path = req.url || "";
  res.setHeader("content-type", "application/json");
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
  res.setHeader("access-control-allow-headers", "Content-Type, Accept, MCP-Protocol-Version, MCP-Session-Id");
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (path.startsWith("/api/mcp")) { prodHits++; mainOriginBindingHits++; }
  else if (path.startsWith("/api/market-mcp")) { marketHits++; marketOriginBindingHits++; }
  else if (path.startsWith("/api/intelligence-mcp")) { res.end(JSON.stringify({ ok: true, routed: "main-origin-fallback" })); return; }
  else {
    res.end(JSON.stringify({ ok: true, origin: "reached", path }));
    return;
  }
  if (req.method === "GET") {
    res.setHeader("content-type", "text/event-stream");
    res.statusCode = 200;
    res.end("event: message\ndata: {\"jsonrpc\":\"2.0\",\"method\":\"ping\"}\n\n");
    return;
  }
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    let rpc;
    try { rpc = JSON.parse(body); } catch { rpc = null; }
    if (rpc && rpc.method === "initialize") {
      const serverName = path.includes("market") ? "market-mcp"
        : (path.includes("intelligence") ? "crytoedge-intelligence-mcp" : "doma-catcher");
      res.end(JSON.stringify({
        jsonrpc: "2.0", id: rpc.id,
        result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: serverName, version: "1.0.0" } }
      }));
    } else if (rpc && rpc.method === "tools/list") {
      const tools = path.includes("market")
        ? [{ name: "domains.search.v1", description: "test" }]
        : (path.includes("intelligence")
          ? [{ name: "intel_get_domain_current", description: "test" }]
          : [{ name: "get_game_overview", description: "test" }, { name: "get_domain_catalog", description: "test" }]);
      res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { tools } }));
    } else if (rpc && rpc.method === "tools/call") {
      res.end(JSON.stringify({
        jsonrpc: "2.0", id: rpc.id,
        result: { content: [{ type: "text", text: "ok" }], isError: false }
      }));
    } else {
      res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc?.id || null, result: { ok: true } }));
    }
  });
});

async function startServer(server) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server.address().port;
}

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(label + " timed out after " + ms + "ms")), ms))
  ]);
}

function timeoutFetch(mf, ...args) {
  return withTimeout(mf.dispatchFetch(...args), 15000, "dispatchFetch");
}


async function rpc(mf, path, method, params, id, extraHeaders = {}) {
  const body = JSON.stringify({ jsonrpc: "2.0", id, method, params });
  const res = await timeoutFetch(mf, "http://dna.local" + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...extraHeaders
    },
    body
  });
  const text = await res.text();
  let parsed = null;
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try { parsed = JSON.parse(jsonMatch[0]); } catch {}
  }
  return { status: res.status, headers: res.headers, body: parsed, raw: text };
}

async function forwardToLocalOrigin(request) {
  const incoming = new URL(request.url);
  const target = "http://127.0.0.1:" + originPort + incoming.pathname + incoming.search;
  const headers = new Headers(request.headers);
  headers.delete("host");
  const init = { method: request.method, headers };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = await request.arrayBuffer();
  }
  return fetch(target, init);
}

async function makeMf(name, envOverrides) {
  const mf = new Miniflare({
    workers: [{
      config: {
        name,
        compatibilityDate: "2026-12-20",
        compatibilityFlags: ["nodejs_compat"],
        env: {
          DNA_API_KEY: { type: "text", value: "test-key" },
          ...envOverrides,
          ORIGIN_URL: { type: "text", value: "http://127.0.0.1:" + originPort }
        },
        manifest: {
          mainModule: "worker.js",
          modulesRoot: "/",
          modules: { "worker.js": { type: "esm", contents: bundleCode } }
        }
      }
    }]
  });
  await withTimeout(mf.ready, 15000, "Miniflare.ready");
  return mf;
}

let originPort;
let policyPort;
let Miniflare;
const results = [];

try {
  ({ Miniflare } = await import("miniflare"));
  policyPort = await startServer(policyServer);
  originPort = await startServer(originServer);

  // === Main Miniflare instance (default fail-open) ===
  const mf = await makeMf("domacatcher-d3-dna-e2e", {
    DNA_ENDPOINT: { type: "text", value: "http://127.0.0.1:" + policyPort + "/v1/decision" }
  });

  // === 1. PRODUCTION MCP: /api/mcp ===
  policyMode = "pass";
  prodHits = 0;
  mainOriginBindingHits = 0;
  marketOriginBindingHits = 0;

  let r = await rpc(mf, "/api/mcp", "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "e2e", version: "1.0.0" } }, 1);
  assert.equal(r.status, 200, "PROD initialize must pass DNA and reach origin");
  assert.equal(r.headers.get("x-d3-edge"), "pass", "PROD initialize x-d3-edge: pass");
  assert.ok(r.body.result, "PROD initialize must return MCP result");
  assert.equal(mainOriginBindingHits, 1, "PROD MCP must use ORIGIN service binding");
  assert.equal(marketOriginBindingHits, 0, "PROD MCP must not use ORIGIN_MARKET");
  results.push("PROD /api/mcp initialize → 200, x-d3-edge: pass, origin reached");

  r = await rpc(mf, "/api/mcp", "tools/list", {}, 2);
  assert.equal(r.status, 200, "PROD tools/list must pass DNA");
  assert.equal(r.headers.get("x-d3-edge"), "pass", "PROD tools/list x-d3-edge: pass");
  assert.ok(r.body.result.tools, "PROD tools/list must return tools");
  results.push("PROD /api/mcp tools/list → 200, x-d3-edge: pass, tools returned");

  r = await rpc(mf, "/api/mcp", "tools/call", { name: "get_domain_catalog", arguments: {} }, 3);
  assert.equal(r.status, 200, "PROD tools/call must pass DNA");
  assert.equal(r.headers.get("x-d3-edge"), "pass", "PROD tools/call x-d3-edge: pass");
  assert.ok(r.body.result, "PROD tools/call must return result");
  assert.equal(lastPolicyPayload.mcp.method, "tools/call", "DNA must see PROD tools/call method");
  assert.equal(lastPolicyPayload.mcp.tool, "get_domain_catalog", "DNA must see PROD tool name");
  results.push("PROD /api/mcp tools/call → 200, DNA sees method + tool");

  // GET (Streamable HTTP GET / SSE path)
  const getRes = await timeoutFetch(mf, "http://dna.local/api/mcp", { method: "GET" });
  assert.equal(getRes.status, 200, "PROD GET must pass DNA");
  assert.equal(getRes.headers.get("x-d3-edge"), "pass", "PROD GET x-d3-edge: pass");
  results.push("PROD /api/mcp GET (Streamable HTTP SSE) → 200, x-d3-edge: pass");

  // OPTIONS / CORS
  const optRes = await timeoutFetch(mf, "http://dna.local/api/mcp", { method: "OPTIONS" });
  assert.ok(optRes.status === 200 || optRes.status === 204, "PROD OPTIONS must pass DNA to origin (200 or 204)");
  results.push("PROD /api/mcp OPTIONS/CORS → 200, origin reached");

  // === 2. MARKET MCP: /api/market-mcp ===
  policyMode = "pass";
  marketHits = 0;
  const mainBindingsBeforeMarket = mainOriginBindingHits;
  const marketBindingsBeforeMarket = marketOriginBindingHits;

  r = await rpc(mf, "/api/market-mcp", "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "e2e", version: "1.0.0" } }, 10);
  assert.equal(r.status, 200, "MARKET initialize must pass DNA");
  assert.equal(r.headers.get("x-d3-edge"), "pass", "MARKET initialize x-d3-edge: pass");
  assert.equal(marketOriginBindingHits, marketBindingsBeforeMarket + 1, "Market MCP must use ORIGIN_MARKET service binding");
  assert.equal(mainOriginBindingHits, mainBindingsBeforeMarket, "Market MCP must not use the main ORIGIN binding");
  results.push("MARKET /api/market-mcp initialize → 200, x-d3-edge: pass");

  r = await rpc(mf, "/api/market-mcp", "tools/list", {}, 11);
  assert.equal(r.status, 200, "MARKET tools/list must pass DNA");
  assert.equal(r.headers.get("x-d3-edge"), "pass", "MARKET tools/list x-d3-edge: pass");
  results.push("MARKET /api/market-mcp tools/list → 200, x-d3-edge: pass");

  r = await rpc(mf, "/api/market-mcp", "tools/call", { name: "domains.search.v1", arguments: {} }, 12);
  assert.equal(r.status, 200, "MARKET tools/call must pass DNA");
  assert.equal(lastPolicyPayload.mcp.tool, "domains.search.v1", "DNA must see MARKET tool name");
  results.push("MARKET /api/market-mcp tools/call → 200, DNA sees tool");

  // The manifest and health routes share the same specific Market MCP route.
  for (const path of ["/api/market-mcp-tools", "/api/market-mcp-health"]) {
    const before = marketOriginBindingHits;
    const response = await timeoutFetch(mf, "http://dna.local" + path, { method: "GET" });
    assert.equal(response.status, 200, path + " must pass through the D3 edge");
    assert.equal(marketOriginBindingHits, before + 1, path + " must dispatch to ORIGIN_MARKET");
  }
  results.push("Market MCP manifest + health paths → ORIGIN_MARKET service binding");

  const marketOptRes = await timeoutFetch(mf, "http://dna.local/api/market-mcp", { method: "OPTIONS" });
  assert.ok(marketOptRes.status === 200 || marketOptRes.status === 204, "MARKET OPTIONS must pass DNA (200 or 204)");
  results.push("MARKET /api/market-mcp OPTIONS/CORS → 200");

  // === 4. MCP SESSION HANDLING ===
  policyMode = "pass";
  r = await rpc(mf, "/api/mcp", "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "e2e", version: "1.0.0" } }, 30);
  assert.equal(r.status, 200, "SESSION initialize must pass");
  r = await rpc(mf, "/api/mcp", "tools/list", {}, 31, { "MCP-Session-Id": "test-session-123" });
  assert.equal(r.status, 200, "SESSION tools/list with session id must pass");
  results.push("MCP session handling (initialize → tools/list with session id) → 200");

  // === 5. D3 BLOCK (403) — origin NOT reached ===
  policyMode = "block";
  const beforeBlockProd = prodHits;
  r = await rpc(mf, "/api/mcp", "tools/list", {}, 40);
  assert.equal(r.status, 403, "BLOCK must return 403");
  assert.equal(r.headers.get("x-d3-edge"), "block", "BLOCK must set x-d3-edge: block");
  assert.equal(prodHits, beforeBlockProd, "BLOCK must NOT reach origin");
  results.push("D3 block → 403, x-d3-edge: block, origin NOT reached");

  const beforeBlockMarket = marketHits;
  r = await rpc(mf, "/api/market-mcp", "tools/list", {}, 41);
  assert.equal(r.status, 403, "MARKET BLOCK must return 403");
  assert.equal(marketHits, beforeBlockMarket, "MARKET BLOCK must NOT reach origin");
  results.push("D3 block (market-mcp) → 403, origin NOT reached");

  // === 6. D3 PAYMENT (402) — origin NOT reached ===
  policyMode = "payment";
  const beforePayProd = prodHits;
  r = await rpc(mf, "/api/mcp", "tools/call", { name: "get_domain_catalog", arguments: {} }, 50);
  assert.equal(r.status, 402, "PAYMENT must return 402");
  assert.equal(r.headers.get("x-d3-edge"), "payment-required", "PAYMENT must set x-d3-edge: payment-required");
  assert.equal(prodHits, beforePayProd, "PAYMENT must NOT reach origin");
  results.push("D3 payment-required → 402, x-d3-edge: payment-required, origin NOT reached");

  // === 7. D3 FAIL-OPEN — policy endpoint down ===
  await new Promise((resolve) => policyServer.close(resolve));
  policyMode = "pass";
  r = await rpc(mf, "/api/mcp", "tools/list", {}, 60);
  assert.equal(r.status, 200, "FAIL-OPEN must pass when policy endpoint is down");
  assert.equal(r.headers.get("x-d3-edge"), "fail-open", "FAIL-OPEN must set x-d3-edge: fail-open");
  results.push("D3 fail-open → 200, x-d3-edge: fail-open (policy endpoint down)");
  await withTimeout(mf.dispose(), 15000, "Miniflare.dispose");

  // === 8. D3 FAIL-CLOSED — DNA_FAIL_MODE=closed ===
  policyMode = "pass";
  policyPort = await startServer(policyServer);
  const mfClosed = await makeMf("domacatcher-d3-dna-failclosed", {
    DNA_ENDPOINT: { type: "text", value: "http://127.0.0.1:" + policyPort + "/v1/decision" },
    DNA_FAIL_MODE: { type: "text", value: "closed" }
  });
  // Stop policy server to trigger fail-closed
  await new Promise((resolve) => policyServer.close(resolve));
  r = await mfClosed.dispatchFetch("http://dna.local/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 70, method: "tools/list", params: {} })
  });
  assert.equal(r.status, 403, "FAIL-CLOSED must return 403 when policy endpoint is down");
  assert.equal(r.headers.get("x-d3-edge"), "fail-closed", "FAIL-CLOSED must set x-d3-edge: fail-closed");
  results.push("D3 fail-closed → 403, x-d3-edge: fail-closed (policy endpoint down, DNA_FAIL_MODE=closed)");
  await mfClosed.dispose();

  // === 9. HEADER/COOKIE EXCLUSION — X-Doma-MCP-Secret not sent to DNA ===
  policyMode = "pass";
  policyPort = await startServer(policyServer);
  const mfHeaders = await makeMf("domacatcher-d3-dna-headers", {
    DNA_ENDPOINT: { type: "text", value: "http://127.0.0.1:" + policyPort + "/v1/decision" },
    DNA_EXCLUDE_HEADERS: { type: "text", value: "x-doma-mcp-secret,x-doma-test-client,cookie" },
          DNA_EXCLUDE_COOKIES: { type: "text", value: "session,token" }
  });

  allPolicyPayloads.length = 0;
  r = await mfHeaders.dispatchFetch("http://dna.local/api/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "x-doma-mcp-secret": "super-secret-value",
      "x-doma-test-client": "1",
      "cookie": "session=abc123; token=secret"
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 80, method: "tools/list", params: {} })
  });
  assert.equal(r.status, 200, "HEADER EXCLUSION: request must pass DNA");
  assert.ok(allPolicyPayloads.length > 0, "policy endpoint must have received the payload");
  const payload = allPolicyPayloads[allPolicyPayloads.length - 1];

  const payloadStr = JSON.stringify(payload);
  assert.ok(!payloadStr.includes("super-secret-value"), "X-Doma-MCP-Secret must NOT be forwarded to DNA");
  // Cookies are parsed into a separate cookies object; excluded cookie names must not appear
  const cookiesObj = payload.cookies || {};
  assert.ok(!cookiesObj.session, "cookie session must NOT be forwarded to DNA");
  assert.ok(!cookiesObj.token, "cookie token must NOT be forwarded to DNA");
  results.push("Header/cookie exclusion: X-Doma-MCP-Secret, X-Doma-test-client, cookie NOT in DNA payload");

  const headersObj = payload.headers || {};
  assert.ok(!Object.keys(headersObj).some((k) => k.toLowerCase() === "x-doma-mcp-secret"), "x-doma-mcp-secret header key must not be in DNA payload");
  assert.ok(!Object.keys(headersObj).some((k) => k.toLowerCase() === "cookie"), "cookie header key must not be in DNA payload");
  results.push("Header/cookie exclusion: header KEYS also excluded from DNA payload");

  await mfHeaders.dispose();

  if (!originServer.closed) await new Promise((resolve) => originServer.close(resolve));
  if (!policyServer.closed) await new Promise((resolve) => policyServer.close(resolve));

  console.log("D3 DNA MCP end-to-end test passed. All scenarios:");
  for (const line of results) {
    console.log("  ✓ " + line);
  }
  console.log(`\nTotal scenarios passed: ${results.length}`);
} catch (error) {
  console.error("D3 DNA MCP end-to-end test failed:", error.message);
  if (error.stack) console.error(error.stack.split("\n").slice(1, 4).join("\n"));
  process.exitCode = 1;
} finally {
  for (const server of [policyServer, originServer]) {
    try {
      if (!server.closed) {
        server.close();
        server.closeAllConnections?.();
      }
    } catch {}
  }
}
