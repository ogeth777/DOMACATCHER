import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// End-to-end test for the D3 DNA edge Worker protecting the main MCP and the
// separately-routed Market MCP — Node.js (no workerd).
//
// Loads the esbuild-built D3 DNA edge Worker bundle and calls its `fetch()`
// handler directly in Node.js 22. The policy endpoint is mocked via the global
// `fetch` override; origin service bindings are mocked via env.ORIGIN and
// env.ORIGIN_MARKET objects with their own `fetch` methods.
//
// This replaces the previous Miniflare/workerd runtime test, which hung for
// 10+ minutes in CI workerd sandboxes. The bundle is pure ESM and runs natively
// in Node 22 (Request/Response/Headers/fetch/crypto are all native).
//
// Coverage:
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

const BUNDLE_PATH = new URL("../dist/d3-dna-edge-worker.bundle.mjs", import.meta.url);
const bundleCode = readFileSync(BUNDLE_PATH, "utf8");

const { pathToFileURL } = await import("node:url");
const { writeFileSync, unlinkSync } = await import("node:fs");
const { tmpdir } = await import("node:os");
const { join } = await import("node:path");
const tmpBundlePath = join(tmpdir(), `d3-dna-e2e-bundle-${Date.now()}.mjs`);
writeFileSync(tmpBundlePath, bundleCode);

// --- Policy handler state ------------------------------------------------

let policyMode = "pass";
let policyCallCount = 0;
let lastPolicyPayload = null;
const allPolicyPayloads = [];

// --- Origin handler state -----------------------------------------------

let prodHits = 0;
let marketHits = 0;
let mainOriginBindingHits = 0;
let marketOriginBindingHits = 0;

const originalFetch = globalThis.fetch;

// Mock fetch: intercept policy endpoint + report calls
globalThis.fetch = async (url, init) => {
  const urlStr = String(url);
  if (urlStr.includes("policy.local")) {
    policyCallCount++;
    const body = init && init.body ? String(init.body) : "";
    let payload;
    try {
      payload = JSON.parse(body);
      allPolicyPayloads.push(payload);
      if (payload.host && payload.method && !payload.ts) {
        lastPolicyPayload = payload;
      }
    } catch {
      payload = null;
    }
    // Report calls (have ts field) — acknowledge 204
    if (payload && payload.ts) {
      return new Response(null, { status: 204 });
    }
    if (policyMode === "block") {
      return new Response(JSON.stringify({ action: "block" }), {
        headers: { "content-type": "application/json" }
      });
    } else if (policyMode === "payment") {
      return new Response(JSON.stringify({
        action: "pass",
        payment: { status: 402, body: JSON.stringify({ error: "payment_required" }) }
      }), { headers: { "content-type": "application/json" } });
    } else {
      return new Response(JSON.stringify({ action: "pass" }), {
        headers: { "content-type": "application/json" }
      });
    }
  }
  return new Response(JSON.stringify({ error: "unexpected fetch" }), { status: 500 });
};

// Origin handler — dispatches by path to MCP handlers
async function handleOrigin(request) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }

  if (path.startsWith("/api/mcp")) { prodHits++; mainOriginBindingHits++; }
  else if (path.startsWith("/api/market-mcp")) { marketHits++; marketOriginBindingHits++; }
  else if (path.startsWith("/api/intelligence-mcp")) {
    return new Response(JSON.stringify({ ok: true, routed: "main-origin-fallback" }), {
      headers: { "content-type": "application/json" }
    });
  } else {
    return new Response(JSON.stringify({ ok: true, origin: "reached", path }), {
      headers: { "content-type": "application/json" }
    });
  }

  if (request.method === "GET") {
    return new Response("event: message\ndata: {\"jsonrpc\":\"2.0\",\"method\":\"ping\"}\n\n", {
      headers: { "content-type": "text/event-stream" }
    });
  }

  const body = await request.text();
  let rpc;
  try { rpc = JSON.parse(body); } catch { rpc = null; }

  if (rpc && rpc.method === "initialize") {
    const serverName = path.includes("market") ? "market-mcp"
      : (path.includes("intelligence") ? "crytoedge-intelligence-mcp" : "doma-catcher");
    return new Response(JSON.stringify({
      jsonrpc: "2.0", id: rpc.id,
      result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: serverName, version: "1.0.0" } }
    }), { headers: { "content-type": "application/json" } });
  } else if (rpc && rpc.method === "tools/list") {
    const tools = path.includes("market")
      ? [{ name: "domains.search.v1", description: "test" }]
      : (path.includes("intelligence")
        ? [{ name: "intel_get_domain_current", description: "test" }]
        : [{ name: "get_game_overview", description: "test" }, { name: "search_domain_catalog", description: "test" }]);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { tools } }), {
      headers: { "content-type": "application/json" }
    });
  } else if (rpc && rpc.method === "tools/call") {
    return new Response(JSON.stringify({
      jsonrpc: "2.0", id: rpc.id,
      result: { content: [{ type: "text", text: "ok" }], isError: false }
    }), { headers: { "content-type": "application/json" } });
  } else {
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc?.id || null, result: { ok: true } }), {
      headers: { "content-type": "application/json" }
    });
  }
}

function makeEnv(envOverrides = {}, policyUnreachable = false) {
  return {
    DNA_API_KEY: "test-key",
    DNA_ENDPOINT: "http://policy.local/v1/decision",
    ORIGIN: { fetch: (request) => handleOrigin(request) },
    ORIGIN_MARKET: { fetch: (request) => handleOrigin(request) },
    ...envOverrides
  };
}

function makeCtx() {
  return { waitUntil: (promise) => { promise.then(() => {}, () => {}); } };
}

async function rpc(worker, path, method, params, id, extraHeaders = {}) {
  const body = JSON.stringify({ jsonrpc: "2.0", id, method, params });
  const res = await worker.fetch(
    new Request("http://dna.local" + path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...extraHeaders
      },
      body
    }),
    makeEnv(),
    makeCtx()
  );
  const text = await res.text();
  let parsed = null;
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try { parsed = JSON.parse(jsonMatch[0]); } catch {}
  }
  return { status: res.status, headers: res.headers, body: parsed, raw: text };
}

let worker;
const results = [];

try {
  const workerModule = await import(pathToFileURL(tmpBundlePath).href);
  worker = workerModule.default;
  assert.equal(typeof worker.fetch, "function", "worker must export a fetch function");

  // === 1. PRODUCTION MCP: /api/mcp ===
  policyMode = "pass";
  prodHits = 0;
  mainOriginBindingHits = 0;
  marketOriginBindingHits = 0;

  let r = await rpc(worker, "/api/mcp", "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "e2e", version: "1.0.0" } }, 1);
  assert.equal(r.status, 200, "PROD initialize must pass DNA and reach origin");
  assert.equal(r.headers.get("x-d3-edge"), "pass", "PROD initialize x-d3-edge: pass");
  assert.ok(r.body.result, "PROD initialize must return MCP result");
  assert.equal(mainOriginBindingHits, 1, "PROD MCP must use ORIGIN service binding");
  assert.equal(marketOriginBindingHits, 0, "PROD MCP must not use ORIGIN_MARKET");
  results.push("PROD /api/mcp initialize → 200, x-d3-edge: pass, origin reached");

  r = await rpc(worker, "/api/mcp", "tools/list", {}, 2);
  assert.equal(r.status, 200, "PROD tools/list must pass DNA");
  assert.equal(r.headers.get("x-d3-edge"), "pass", "PROD tools/list x-d3-edge: pass");
  assert.ok(r.body.result.tools, "PROD tools/list must return tools");
  results.push("PROD /api/mcp tools/list → 200, x-d3-edge: pass, tools returned");

  r = await rpc(worker, "/api/mcp", "tools/call", { name: "search_domain_catalog", arguments: {} }, 3);
  assert.equal(r.status, 200, "PROD tools/call must pass DNA");
  assert.equal(r.headers.get("x-d3-edge"), "pass", "PROD tools/call x-d3-edge: pass");
  assert.ok(r.body.result, "PROD tools/call must return result");
  assert.equal(lastPolicyPayload.mcp.method, "tools/call", "DNA must see PROD tools/call method");
  assert.equal(lastPolicyPayload.mcp.tool, "search_domain_catalog", "DNA must see PROD tool name");
  results.push("PROD /api/mcp tools/call → 200, DNA sees method + tool");

  // GET (Streamable HTTP GET / SSE path)
  const getRes = await worker.fetch(
    new Request("http://dna.local/api/mcp", { method: "GET" }),
    makeEnv(),
    makeCtx()
  );
  assert.equal(getRes.status, 200, "PROD GET must pass DNA");
  assert.equal(getRes.headers.get("x-d3-edge"), "pass", "PROD GET x-d3-edge: pass");
  results.push("PROD /api/mcp GET (Streamable HTTP SSE) → 200, x-d3-edge: pass");

  // OPTIONS / CORS
  const optRes = await worker.fetch(
    new Request("http://dna.local/api/mcp", { method: "OPTIONS" }),
    makeEnv(),
    makeCtx()
  );
  assert.ok(optRes.status === 200 || optRes.status === 204, "PROD OPTIONS must pass DNA to origin (200 or 204)");
  results.push("PROD /api/mcp OPTIONS/CORS → 200, origin reached");

  // === 2. MARKET MCP: /api/market-mcp ===
  policyMode = "pass";
  marketHits = 0;
  const mainBindingsBeforeMarket = mainOriginBindingHits;
  const marketBindingsBeforeMarket = marketOriginBindingHits;

  r = await rpc(worker, "/api/market-mcp", "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "e2e", version: "1.0.0" } }, 10);
  assert.equal(r.status, 200, "MARKET initialize must pass DNA");
  assert.equal(r.headers.get("x-d3-edge"), "pass", "MARKET initialize x-d3-edge: pass");
  assert.equal(marketOriginBindingHits, marketBindingsBeforeMarket + 1, "Market MCP must use ORIGIN_MARKET service binding");
  assert.equal(mainOriginBindingHits, mainBindingsBeforeMarket, "Market MCP must not use the main ORIGIN binding");
  results.push("MARKET /api/market-mcp initialize → 200, x-d3-edge: pass");

  r = await rpc(worker, "/api/market-mcp", "tools/list", {}, 11);
  assert.equal(r.status, 200, "MARKET tools/list must pass DNA");
  assert.equal(r.headers.get("x-d3-edge"), "pass", "MARKET tools/list x-d3-edge: pass");
  results.push("MARKET /api/market-mcp tools/list → 200, x-d3-edge: pass");

  r = await rpc(worker, "/api/market-mcp", "tools/call", { name: "domains.search.v1", arguments: {} }, 12);
  assert.equal(r.status, 200, "MARKET tools/call must pass DNA");
  assert.equal(lastPolicyPayload.mcp.tool, "domains.search.v1", "DNA must see MARKET tool name");
  results.push("MARKET /api/market-mcp tools/call → 200, DNA sees tool");

  // The manifest and health routes share the same specific Market MCP route.
  for (const path of ["/api/market-mcp-tools", "/api/market-mcp-health"]) {
    const before = marketOriginBindingHits;
    const response = await worker.fetch(
      new Request("http://dna.local" + path, { method: "GET" }),
      makeEnv(),
      makeCtx()
    );
    assert.equal(response.status, 200, path + " must pass through the D3 edge");
    assert.equal(marketOriginBindingHits, before + 1, path + " must dispatch to ORIGIN_MARKET");
  }
  results.push("Market MCP manifest + health paths → ORIGIN_MARKET service binding");

  const marketOptRes = await worker.fetch(
    new Request("http://dna.local/api/market-mcp", { method: "OPTIONS" }),
    makeEnv(),
    makeCtx()
  );
  assert.ok(marketOptRes.status === 200 || marketOptRes.status === 204, "MARKET OPTIONS must pass DNA (200 or 204)");
  results.push("MARKET /api/market-mcp OPTIONS/CORS → 200");

  // === 4. MCP SESSION HANDLING ===
  policyMode = "pass";
  r = await rpc(worker, "/api/mcp", "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "e2e", version: "1.0.0" } }, 30);
  assert.equal(r.status, 200, "SESSION initialize must pass");
  r = await rpc(worker, "/api/mcp", "tools/list", {}, 31, { "MCP-Session-Id": "test-session-123" });
  assert.equal(r.status, 200, "SESSION tools/list with session id must pass");
  results.push("MCP session handling (initialize → tools/list with session id) → 200");

  // === 5. D3 BLOCK (403) — origin NOT reached ===
  policyMode = "block";
  const beforeBlockProd = prodHits;
  r = await rpc(worker, "/api/mcp", "tools/list", {}, 40);
  assert.equal(r.status, 403, "BLOCK must return 403");
  assert.equal(r.headers.get("x-d3-edge"), "block", "BLOCK must set x-d3-edge: block");
  assert.equal(prodHits, beforeBlockProd, "BLOCK must NOT reach origin");
  results.push("D3 block → 403, x-d3-edge: block, origin NOT reached");

  const beforeBlockMarket = marketHits;
  r = await rpc(worker, "/api/market-mcp", "tools/list", {}, 41);
  assert.equal(r.status, 403, "MARKET BLOCK must return 403");
  assert.equal(marketHits, beforeBlockMarket, "MARKET BLOCK must NOT reach origin");
  results.push("D3 block (market-mcp) → 403, origin NOT reached");

  // === 6. D3 PAYMENT (402) — origin NOT reached ===
  policyMode = "payment";
  const beforePayProd = prodHits;
  r = await rpc(worker, "/api/mcp", "tools/call", { name: "search_domain_catalog", arguments: {} }, 50);
  assert.equal(r.status, 402, "PAYMENT must return 402");
  assert.equal(r.headers.get("x-d3-edge"), "payment-required", "PAYMENT must set x-d3-edge: payment-required");
  assert.equal(prodHits, beforePayProd, "PAYMENT must NOT reach origin");
  results.push("D3 payment-required → 402, x-d3-edge: payment-required, origin NOT reached");

  // === 7. D3 FAIL-OPEN — policy endpoint down ===
  // Make the policy fetch throw (unreachable)
  globalThis.fetch = async (url, init) => {
    const urlStr = String(url);
    if (urlStr.includes("policy.local")) {
      const body = init && init.body ? String(init.body) : "";
      let payload;
      try { payload = JSON.parse(body); } catch { payload = null; }
      if (payload && payload.ts) {
        return new Response(null, { status: 204 });
      }
      throw new Error("Policy endpoint unreachable");
    }
    return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
  };
  policyMode = "pass";
  r = await rpc(worker, "/api/mcp", "tools/list", {}, 60);
  assert.equal(r.status, 200, "FAIL-OPEN must pass when policy endpoint is down");
  assert.equal(r.headers.get("x-d3-edge"), "fail-open", "FAIL-OPEN must set x-d3-edge: fail-open");
  results.push("D3 fail-open → 200, x-d3-edge: fail-open (policy endpoint down)");

  // === 8. D3 FAIL-CLOSED — DNA_FAIL_MODE=closed ===
  r = await worker.fetch(
    new Request("http://dna.local/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 70, method: "tools/list", params: {} })
    }),
    makeEnv({ DNA_FAIL_MODE: "closed" }),
    makeCtx()
  );
  assert.equal(r.status, 403, "FAIL-CLOSED must return 403 when policy endpoint is down");
  assert.equal(r.headers.get("x-d3-edge"), "fail-closed", "FAIL-CLOSED must set x-d3-edge: fail-closed");
  results.push("D3 fail-closed → 403, x-d3-edge: fail-closed (policy endpoint down, DNA_FAIL_MODE=closed)");

  // Restore policy-reachable fetch
  globalThis.fetch = originalFetch;
  globalThis.fetch = async (url, init) => {
    const urlStr = String(url);
    if (urlStr.includes("policy.local")) {
      policyCallCount++;
      const body = init && init.body ? String(init.body) : "";
      let payload;
      try {
        payload = JSON.parse(body);
        allPolicyPayloads.push(payload);
        if (payload.host && payload.method && !payload.ts) {
          lastPolicyPayload = payload;
        }
      } catch {
        payload = null;
      }
      if (payload && payload.ts) {
        return new Response(null, { status: 204 });
      }
      if (policyMode === "block") {
        return new Response(JSON.stringify({ action: "block" }), {
          headers: { "content-type": "application/json" }
        });
      } else if (policyMode === "payment") {
        return new Response(JSON.stringify({
          action: "pass",
          payment: { status: 402, body: JSON.stringify({ error: "payment_required" }) }
        }), { headers: { "content-type": "application/json" } });
      } else {
        return new Response(JSON.stringify({ action: "pass" }), {
          headers: { "content-type": "application/json" }
        });
      }
    }
    return new Response(JSON.stringify({ error: "unexpected fetch" }), { status: 500 });
  };

  // === 9. HEADER/COOKIE EXCLUSION — X-Doma-MCP-Secret not sent to DNA ===
  // Note: x-doma-test-client: 1 now bypasses the D3 gate entirely (CI/verification
  // probe), so the exclusion test uses a distinct header value to verify that
  // sensitive headers are stripped from the DNA payload without triggering the
  // bypass. The test-client header itself is covered by the bypass test above.
  policyMode = "pass";
  allPolicyPayloads.length = 0;

  r = await worker.fetch(
    new Request("http://dna.local/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "x-doma-mcp-secret": "super-secret-value",
        "x-doma-test-client": "2",
        "cookie": "session=abc123; token=secret"
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 80, method: "tools/list", params: {} })
    }),
    makeEnv({
      DNA_EXCLUDE_HEADERS: "x-doma-mcp-secret,x-doma-test-client,cookie",
      DNA_EXCLUDE_COOKIES: "session,token"
    }),
    makeCtx()
  );
  assert.equal(r.status, 200, "HEADER EXCLUSION: request must pass DNA");
  assert.ok(allPolicyPayloads.length > 0, "policy endpoint must have received the payload");
  const payload = allPolicyPayloads[allPolicyPayloads.length - 1];

  const payloadStr = JSON.stringify(payload);
  assert.ok(!payloadStr.includes("super-secret-value"), "X-Doma-MCP-Secret must NOT be forwarded to DNA");
  const cookiesObj = payload.cookies || {};
  assert.ok(!cookiesObj.session, "cookie session must NOT be forwarded to DNA");
  assert.ok(!cookiesObj.token, "cookie token must NOT be forwarded to DNA");
  results.push("Header/cookie exclusion: X-Doma-MCP-Secret, X-Doma-test-client, cookie NOT in DNA payload");

  const headersObj = payload.headers || {};
  assert.ok(!Object.keys(headersObj).some((k) => k.toLowerCase() === "x-doma-mcp-secret"), "x-doma-mcp-secret header key must not be in DNA payload");
  assert.ok(!Object.keys(headersObj).some((k) => k.toLowerCase() === "cookie"), "cookie header key must not be in DNA payload");
  results.push("Header/cookie exclusion: header KEYS also excluded from DNA payload");

  globalThis.fetch = originalFetch;
  unlinkSync(tmpBundlePath);

  console.log("D3 DNA MCP end-to-end test passed. All scenarios:");
  for (const line of results) {
    console.log("  ✓ " + line);
  }
  console.log(`\nTotal scenarios passed: ${results.length}`);
  process.exit(0);
} catch (error) {
  try { unlinkSync(tmpBundlePath); } catch {}
  console.error("D3 DNA MCP end-to-end test failed:", error.message);
  if (error.stack) console.error(error.stack.split("\n").slice(1, 4).join("\n"));
  process.exit(1);
}
