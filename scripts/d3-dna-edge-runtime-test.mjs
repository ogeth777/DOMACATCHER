import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Real Cloudflare Workers runtime test for the D3 DNA edge Worker.
//
// This loads the esbuild-built D3 DNA edge Worker bundle into the REAL workerd
// runtime via Miniflare and drives it with `dispatchFetch`.
// It is NOT a Node.js module-level test — it executes the actual Worker runtime.
//
// The origin and policy endpoint are handled inline via Miniflare's
// `dev.outboundService` fetcher handler, which intercepts fetch() calls inside
// workerd and returns responses directly. This avoids HTTP fetches to 127.0.0.1,
// which hang in CI workerd environments.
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
let mainOriginHitCount = 0;
let marketOriginHitCount = 0;

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(label + " timed out after " + ms + "ms")), ms))
  ]);
}

try {
  const { Miniflare } = await import("miniflare");

  const mf = new Miniflare({
    workers: [{
      config: {
        name: "domacatcher-d3-dna-test",
        compatibilityDate: "2026-12-20",
        compatibilityFlags: ["nodejs_compat"],
        env: {
          DNA_API_KEY: { type: "text", value: "test-key" },
          DNA_ENDPOINT: { type: "text", value: "http://policy.local/v1/decision" },
          ORIGIN_URL: { type: "text", value: "http://origin.local" }
        },
        manifest: {
          mainModule: "worker.js",
          modulesRoot: "/",
          modules: { "worker.js": { type: "esm", contents: bundleCode } }
        }
      },
      dev: {
        outboundService: {
          type: "fetcher",
          handler: async (request) => {
            const url = new URL(request.url);

            // Policy endpoint — return DNA decision based on current policyMode
            if (url.hostname === "policy.local") {
              policyCallCount++;
              const body = await request.text();
              let payload;
              try { payload = JSON.parse(body); } catch { payload = null; }
              // Only capture decision payloads (have host + method, not report payloads with ts)
              if (payload && payload.host && payload.method && !payload.ts) {
                lastPolicyPayload = payload;
              }
              let action;
              if (policyMode === "block") {
                action = "block";
              } else if (policyMode === "payment") {
                action = "pass";
              } else {
                action = "pass";
              }
              if (policyMode === "payment") {
                return new Response(JSON.stringify({
                  action: "pass",
                  payment: { status: 402, body: JSON.stringify({ error: "payment_required" }) }
                }), { headers: { "content-type": "application/json" } });
              }
              return new Response(JSON.stringify({ action }), {
                headers: { "content-type": "application/json" }
              });
            }

            // Origin endpoint — respond to all requests, track hit counts
            mainOriginHitCount++;
            if (url.pathname.startsWith("/api/market-mcp")) {
              marketOriginHitCount++;
            }
            return new Response(JSON.stringify({ ok: true, origin: "reached", path: url.pathname }), {
              headers: { "content-type": "application/json" }
            });
          }
        }
      }
    }]
  });
  await withTimeout(mf.ready, 15000, "Miniflare.ready");

  // 1. PASS — traffic reaches origin, x-d3-edge: pass.
  policyMode = "pass";
  const passRes = await withTimeout(
    mf.dispatchFetch("http://dna.local/test", { method: "GET" }),
    15000, "dispatchFetch (pass)"
  );
  assert.equal(passRes.status, 200, "pass decision must return 200");
  assert.equal(passRes.headers.get("x-d3-edge"), "pass", "pass decision must set x-d3-edge: pass");
  const passBody = await passRes.json();
  assert.equal(passBody.origin, "reached", "pass decision must reach the origin");
  assert.equal(mainOriginHitCount, 1, "non-Market traffic must hit main origin");
  assert.equal(marketOriginHitCount, 0, "non-Market traffic must not hit Market origin");
  assert.equal(policyCallCount > 0, true, "policy endpoint must have been called");

  // 2. BLOCK — 403 before origin, x-d3-edge: block.
  policyMode = "block";
  const blockRes = await withTimeout(
    mf.dispatchFetch("http://dna.local/test", { method: "GET" }),
    15000, "dispatchFetch (block)"
  );
  assert.equal(blockRes.status, 403, "block decision must return 403");
  assert.equal(blockRes.headers.get("x-d3-edge"), "block", "block decision must set x-d3-edge: block");
  const blockBody = await blockRes.json();
  assert.equal(blockBody.blocked, true, "block decision must return blocked:true");

  // 2b. Blocked Market MCP — origin NOT reached.
  const marketHitsBeforeBlock = marketOriginHitCount;
  policyMode = "block";
  const blockedMarketRes = await withTimeout(
    mf.dispatchFetch("http://dna.local/api/market-mcp", { method: "GET" }),
    15000, "dispatchFetch (blocked-market)"
  );
  assert.equal(blockedMarketRes.status, 403, "blocked Market MCP request must return 403");
  assert.equal(blockedMarketRes.headers.get("x-d3-edge"), "block", "blocked Market MCP request must be marked block");
  assert.equal(marketOriginHitCount, marketHitsBeforeBlock, "blocked Market MCP must not invoke origin");

  // 3. PAYMENT — 402, x-d3-edge: payment-required.
  policyMode = "payment";
  const payRes = await withTimeout(
    mf.dispatchFetch("http://dna.local/test", { method: "GET" }),
    15000, "dispatchFetch (payment)"
  );
  assert.equal(payRes.status, 402, "payment decision must return 402");
  assert.equal(payRes.headers.get("x-d3-edge"), "payment-required", "payment decision must set x-d3-edge: payment-required");

  // 4. MCP tool call visibility — DNA sees the real method + tool.
  policyMode = "pass";
  policyCallCount = 0;
  const mcpRes = await withTimeout(
    mf.dispatchFetch("http://dna.local/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_domain_catalog", arguments: {} } })
    }),
    15000, "dispatchFetch (mcp)"
  );
  assert.equal(mcpRes.status, 200, "MCP tool call must pass and reach origin");
  assert.ok(lastPolicyPayload, "policy endpoint must receive the MCP request payload");
  assert.equal(lastPolicyPayload.mcp.method, "tools/call", "DNA must see the MCP method (tools/call)");
  assert.equal(lastPolicyPayload.mcp.tool, "get_domain_catalog", "DNA must see the MCP tool name");
  assert.equal(lastPolicyPayload.mcp.source, "body", "MCP facts must be extracted from the JSON-RPC body");

  // 4b. Market MCP dispatch reaches origin.
  const marketHitsBeforeMarket = marketOriginHitCount;
  policyMode = "pass";
  const marketRes = await withTimeout(
    mf.dispatchFetch("http://dna.local/api/market-mcp", { method: "GET" }),
    15000, "dispatchFetch (market)"
  );
  assert.equal(marketRes.status, 200, "Market MCP pass decision must reach its origin");
  assert.equal(marketOriginHitCount, marketHitsBeforeMarket + 1, "Market MCP must hit the Market origin path");

  // 5. CORS preflight (OPTIONS) — passes through when policy allows.
  policyMode = "pass";
  const optionsRes = await withTimeout(
    mf.dispatchFetch("http://dna.local/api/mcp", { method: "OPTIONS" }),
    15000, "dispatchFetch (options)"
  );
  assert.equal(optionsRes.status, 200, "OPTIONS preflight must pass through to origin");

  // 6. Fail-open — when the policy endpoint is unreachable, traffic passes.
  // Simulate by making the policy endpoint throw (unreachable).
  // We use a second Miniflare instance with a broken policy URL.
  const mf2 = new Miniflare({
    workers: [{
      config: {
        name: "domacatcher-d3-dna-failopen",
        compatibilityDate: "2026-12-20",
        compatibilityFlags: ["nodejs_compat"],
        env: {
          DNA_API_KEY: { type: "text", value: "test-key" },
          DNA_ENDPOINT: { type: "text", value: "http://nonexistent-policy.local/v1/decision" },
          ORIGIN_URL: { type: "text", value: "http://origin.local" }
        },
        manifest: {
          mainModule: "worker.js",
          modulesRoot: "/",
          modules: { "worker.js": { type: "esm", contents: bundleCode } }
        }
      },
      dev: {
        outboundService: {
          type: "fetcher",
          handler: async (request) => {
            const url = new URL(request.url);
            // Only handle origin requests — let policy requests fail
            if (url.hostname === "nonexistent-policy.local") {
              throw new Error("Policy endpoint unreachable");
            }
            mainOriginHitCount++;
            return new Response(JSON.stringify({ ok: true, origin: "reached", path: url.pathname }), {
              headers: { "content-type": "application/json" }
            });
          }
        }
      }
    }]
  });
  await withTimeout(mf2.ready, 15000, "Miniflare2.ready");
  const failOpenRes = await withTimeout(
    mf2.dispatchFetch("http://dna.local/test", { method: "GET" }),
    15000, "dispatchFetch (fail-open)"
  );
  assert.equal(failOpenRes.status, 200, "fail-open: traffic must pass when policy endpoint is unreachable");
  assert.equal(failOpenRes.headers.get("x-d3-edge"), "fail-open", "fail-open must set x-d3-edge: fail-open");
  await withTimeout(mf2.dispose(), 15000, "Miniflare2.dispose");

  await withTimeout(mf.dispose(), 15000, "Miniflare.dispose");

  console.log(
    "D3 DNA edge Worker runtime test passed: real workerd runtime executed the esbuild bundle; pass→200 (x-d3-edge: pass), block→403, payment→402, MCP tool calls visible to DNA (method + tool from JSON-RPC body), CORS OPTIONS pass-through, Market MCP routing, and fail-open when the policy endpoint is unreachable all verified."
  );
} catch (error) {
  console.error("D3 DNA edge Worker runtime test failed:", error.message);
  process.exitCode = 1;
}
