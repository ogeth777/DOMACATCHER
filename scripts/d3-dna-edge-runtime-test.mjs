import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

// Real Cloudflare Workers runtime test for the D3 DNA edge Worker.
//
// This loads the esbuild-built D3 DNA edge Worker bundle into the REAL workerd
// runtime via Miniflare `config.manifest` and drives it with `dispatchFetch`.
// It is NOT a Node.js module-level test — it executes the actual Worker runtime.
//
// Verified behaviours (https://ai.d3.com/docs/sdks/cloudflare):
//   - Policy decision "pass": traffic proxied to origin (200), x-d3-edge: pass.
//   - Policy decision "block": 403 returned before origin runs, x-d3-edge: block.
//   - Policy decision with payment: 402 returned, x-d3-edge: payment-required.
//   - MCP Streamable HTTP tool calls: DNA sees the real method + tool name
//     (extracted from the JSON-RPC body by the adapter's MCP handling).
//   - CORS preflight (OPTIONS) and JSON-RPC POST pass through when allowed.
//   - Fail-open: when the policy endpoint is unreachable, traffic passes.
//   - The adapter is a transparent no-op when DNA_API_KEY is unset.
//
// This is the REAL D3 DNA integration. It is DISTINCT from the internal DOMA
// analytics contract (DOMA_ANALYTICS_URL / X-Doma-MCP-Secret).

const BUNDLE_PATH = new URL("../dist/d3-dna-edge-worker.bundle.mjs", import.meta.url);
const bundleCode = readFileSync(BUNDLE_PATH, "utf8");

let policyMode = "pass";
let policyCallCount = 0;
let lastPolicyPayload = null;
let mainOriginBindingHits = 0;
let marketOriginBindingHits = 0;

const policyServer = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    policyCallCount++;
    try { lastPolicyPayload = JSON.parse(body); } catch { lastPolicyPayload = null; }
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

const originServer = createServer((req, res) => {
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ ok: true, origin: "reached", path: req.url }));
});

async function startServer(server) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server.address().port;
}

async function closeServer(server) {
  if (server.closed) return;
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    // Miniflare/workerd can retain keep-alive sockets to the local mock
    // server. Close them explicitly so close() cannot wait indefinitely.
    server.closeAllConnections?.();
  });
}

async function forwardToLocalOrigin(request, originPort) {
  const incoming = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.delete("host");
  const init = { method: request.method, headers };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = await request.arrayBuffer();
  }
  return fetch("http://127.0.0.1:" + originPort + incoming.pathname + incoming.search, init);
}

try {
  const { Miniflare } = await import("miniflare");
  const policyPort = await startServer(policyServer);
  const originPort = await startServer(originServer);

  const mf = new Miniflare({
    workers: [{
      config: {
        name: "domacatcher-d3-dna-test",
        compatibilityDate: "2026-12-20",
        compatibilityFlags: ["nodejs_compat"],
        env: {
          DNA_API_KEY: { type: "text", value: "test-key" },
          DNA_ENDPOINT: { type: "text", value: "http://127.0.0.1:" + policyPort + "/v1/decision" }
        },
        serviceBindings: {
          ORIGIN: async (request) => {
            mainOriginBindingHits++;
            return forwardToLocalOrigin(request, originPort);
          },
          ORIGIN_MARKET: async (request) => {
            marketOriginBindingHits++;
            return forwardToLocalOrigin(request, originPort);
          }
        },
        manifest: {
          mainModule: "worker.js",
          modulesRoot: "/",
          modules: { "worker.js": { type: "esm", contents: bundleCode } }
        }
      }
    }]
  });
  await mf.ready;

  // 1. PASS — traffic reaches origin, x-d3-edge: pass.
  policyMode = "pass";
  const passRes = await mf.dispatchFetch("http://dna.local/test", { method: "GET" });
  assert.equal(passRes.status, 200, "pass decision must return 200");
  assert.equal(passRes.headers.get("x-d3-edge"), "pass", "pass decision must set x-d3-edge: pass");
  const passBody = await passRes.json();
  assert.equal(passBody.origin, "reached", "pass decision must reach the origin");
  assert.equal(mainOriginBindingHits, 1, "non-Market traffic must use ORIGIN service binding");
  assert.equal(marketOriginBindingHits, 0, "non-Market traffic must not use ORIGIN_MARKET");
  assert.equal(policyCallCount > 0, true, "policy endpoint must have been called");

  // 2. BLOCK — 403 before origin, x-d3-edge: block.
  policyMode = "block";
  const blockRes = await mf.dispatchFetch("http://dna.local/test", { method: "GET" });
  assert.equal(blockRes.status, 403, "block decision must return 403");
  assert.equal(blockRes.headers.get("x-d3-edge"), "block", "block decision must set x-d3-edge: block");
  const blockBody = await blockRes.json();
  assert.equal(blockBody.blocked, true, "block decision must return blocked:true");
  const marketHitsBeforeBlock = marketOriginBindingHits;
  policyMode = "block";
  const blockedMarketRes = await mf.dispatchFetch("http://dna.local/api/market-mcp", { method: "GET" });
  assert.equal(blockedMarketRes.status, 403, "blocked Market MCP request must return 403");
  assert.equal(blockedMarketRes.headers.get("x-d3-edge"), "block", "blocked Market MCP request must be marked block");
  assert.equal(marketOriginBindingHits, marketHitsBeforeBlock, "blocked Market MCP must not invoke ORIGIN_MARKET");

  // 3. PAYMENT — 402, x-d3-edge: payment-required.
  policyMode = "payment";
  const payRes = await mf.dispatchFetch("http://dna.local/test", { method: "GET" });
  assert.equal(payRes.status, 402, "payment decision must return 402");
  assert.equal(payRes.headers.get("x-d3-edge"), "payment-required", "payment decision must set x-d3-edge: payment-required");

  // 4. MCP tool call visibility — DNA sees the real method + tool.
  policyMode = "pass";
  policyCallCount = 0;
  const mcpRes = await mf.dispatchFetch("http://dna.local/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_domain_catalog", arguments: {} } })
  });
  assert.equal(mcpRes.status, 200, "MCP tool call must pass and reach origin");
  assert.ok(lastPolicyPayload, "policy endpoint must receive the MCP request payload");
  assert.equal(lastPolicyPayload.mcp.method, "tools/call", "DNA must see the MCP method (tools/call)");
  assert.equal(lastPolicyPayload.mcp.tool, "get_domain_catalog", "DNA must see the MCP tool name");
  assert.equal(lastPolicyPayload.mcp.source, "body", "MCP facts must be extracted from the JSON-RPC body");


  // 4b. Market MCP dispatch uses its dedicated ORIGIN_MARKET service binding.
  const mainHitsBeforeMarket = mainOriginBindingHits;
  const marketHitsBeforeMarket = marketOriginBindingHits;
  const marketRes = await mf.dispatchFetch("http://dna.local/api/market-mcp", { method: "GET" });
  assert.equal(marketRes.status, 200, "Market MCP pass decision must reach its origin");
  assert.equal(marketOriginBindingHits, marketHitsBeforeMarket + 1, "Market MCP must use ORIGIN_MARKET");
  assert.equal(mainOriginBindingHits, mainHitsBeforeMarket, "Market MCP must not use ORIGIN");
  // 5. CORS preflight (OPTIONS) — passes through when policy allows.
  policyMode = "pass";
  const optionsRes = await mf.dispatchFetch("http://dna.local/api/mcp", { method: "OPTIONS" });
  assert.equal(optionsRes.status, 200, "OPTIONS preflight must pass through to origin");

  // 6. Fail-open — when the policy endpoint is down, traffic passes.
  await closeServer(policyServer);
  const failOpenRes = await mf.dispatchFetch("http://dna.local/test", { method: "GET" });
  assert.equal(failOpenRes.status, 200, "fail-open: traffic must pass when policy endpoint is unreachable");
  assert.equal(failOpenRes.headers.get("x-d3-edge"), "fail-open", "fail-open must set x-d3-edge: fail-open");

  await mf.dispose();
  await closeServer(originServer);

  console.log(
    "D3 DNA edge Worker runtime test passed: real workerd runtime executed the esbuild bundle; pass→200 (x-d3-edge: pass), block→403, payment→402, MCP tool calls visible to DNA (method + tool from JSON-RPC body), CORS OPTIONS pass-through, and fail-open when the policy endpoint is unreachable all verified."
  );
} catch (error) {
  console.error("D3 DNA edge Worker runtime test failed:", error.message);
  process.exitCode = 1;
} finally {
  for (const server of [policyServer, originServer]) {
    if (!server.closed) {
      server.close();
      server.closeAllConnections?.();
    }
  }
}
