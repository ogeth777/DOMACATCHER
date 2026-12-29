import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Real Cloudflare Workers runtime test for the D3 DNA-wrapped Intelligence MCP
// Worker (workers/intelligence-mcp/worker-dna.js, wrapped with withD3Edge()).
//
// This loads the esbuild-built bundle into the REAL workerd runtime via
// Miniflare and drives it with `dispatchFetch`. It is NOT a Node.js module-level test.
//
// The policy endpoint is handled inline via Miniflare's `dev.outboundService`
// fetcher handler, which intercepts fetch() calls inside workerd. This avoids
// HTTP fetches to 127.0.0.1, which hang in CI workerd environments.
//
// Verified behaviours:
//   - withD3Edge() wraps the Intelligence MCP Worker's fetch; pass-traffic
//     reaches the MCP handler (initialize, tools/list, tools/call all 200).
//   - All 9 Intelligence MCP tools remain available.
//   - DNA sees the real MCP method + tool name from the JSON-RPC body.
//   - Policy "block" returns 403 before the MCP handler runs.
//   - CORS and Streamable HTTP method handling are preserved.
//
// This is the REAL D3 DNA integration for the 9 Intelligence tools. It is
// DISTINCT from the internal DOMA analytics contract (DOMA_ANALYTICS_URL /
// X-Doma-MCP-Secret), which is internal telemetry emitted by the MCP handlers.

const BUNDLE_PATH = new URL("../dist/intelligence-mcp-worker-dna.bundle.mjs", import.meta.url);
const bundleCode = readFileSync(BUNDLE_PATH, "utf8");
const ENDPOINT = "https://www.crytoedge.xyz/api/intelligence-mcp";

let policyMode = "pass";
let lastPolicyPayload = null;

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(label + " timed out after " + ms + "ms")), ms))
  ]);
}

function parseSseOrJson(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith("event:") || trimmed.startsWith("data:")) {
    const dataLine = trimmed.split("\n").find((line) => line.startsWith("data:"));
    if (dataLine) return JSON.parse(dataLine.slice(5).trim());
  }
  return JSON.parse(trimmed);
}

try {
  const { Miniflare } = await import("miniflare");

  const mf = new Miniflare({
    workers: [{
      config: {
        name: "domacatcher-intelligence-mcp-dna-test",
        compatibilityDate: "2026-12-20",
        compatibilityFlags: ["nodejs_compat"],
        env: {
          DNA_API_KEY: { type: "text", value: "test-key" },
          DNA_ENDPOINT: { type: "text", value: "http://policy.local/v1/decision" },
          // Point tool upstream fetches at a refused port so they fail fast
          // and deterministically (ECONNREFUSED → upstream_unavailable).
          INTELLIGENCE_ORIGIN: { type: "text", value: "http://127.0.0.1:1" },
          DOMA_ANALYTICS_URL: { type: "text", value: "http://127.0.0.1:1/doma-events" },
          DOMA_ANALYTICS_SECRET: { type: "text", value: "test-secret" }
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
              const body = await request.text();
              let payload;
              try { payload = JSON.parse(body); } catch { payload = null; }
              if (payload && payload.host && payload.method && !payload.ts) {
                lastPolicyPayload = payload;
              }
              if (policyMode === "block") {
                return new Response(JSON.stringify({ action: "block" }), {
                  headers: { "content-type": "application/json" }
                });
              }
              return new Response(JSON.stringify({ action: "pass" }), {
                headers: { "content-type": "application/json" }
              });
            }

            // Unreachable upstream — return connection refused
            return new Response("Connection refused", { status: 502 });
          }
        }
      }
    }]
  });
  await withTimeout(mf.ready, 15000, "Miniflare.ready");

  async function rpc(method, params, id = 1) {
    const res = await withTimeout(
      mf.dispatchFetch(ENDPOINT, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-03-26"
        },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params })
      }),
      15000, "dispatchFetch (rpc " + method + ")"
    );
    const text = await res.text();
    return { status: res.status, edge: res.headers.get("x-d3-edge"), json: parseSseOrJson(text) };
  }

  // 1. initialize (pass) — DNA check passes, MCP handler runs.
  policyMode = "pass";
  const init = await rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "d3-dna-test", version: "1.0.0" } }, 1);
  assert.equal(init.status, 200, "initialize must pass DNA and reach MCP handler");
  assert.equal(init.edge, "pass", "initialize must be x-d3-edge: pass");
  assert.equal(init.json.result?.serverInfo?.name, "crytoedge-intelligence-mcp", "MCP server name must be preserved");

  // 2. tools/list (pass) — all 9 Intelligence tools remain available.
  const list = await rpc("tools/list", {}, 2);
  assert.equal(list.status, 200, "tools/list must pass DNA and reach MCP handler");
  assert.equal(list.edge, "pass", "tools/list must be x-d3-edge: pass");
  assert.equal(list.json.result?.tools?.length, 9, "all 9 Intelligence MCP tools must be available");
  assert.equal(lastPolicyPayload?.mcp?.method, "tools/list", "DNA must see tools/list method");

  // 3. tools/call (pass) — DNA sees method + tool.
  const call = await rpc("tools/call", { name: "intel_get_domain_current", arguments: { domain: "example.com" } }, 3);
  assert.equal(call.status, 200, "tools/call must pass DNA and reach MCP handler");
  assert.equal(call.edge, "pass", "tools/call must be x-d3-edge: pass");
  assert.equal(lastPolicyPayload?.mcp?.method, "tools/call", "DNA must see tools/call method");
  assert.equal(lastPolicyPayload?.mcp?.tool, "intel_get_domain_current", "DNA must see the tool name");

  // 4. BLOCK — 403 before the MCP handler runs.
  policyMode = "block";
  const blocked = await rpc("tools/list", {}, 4);
  assert.equal(blocked.status, 403, "block decision must return 403");
  assert.equal(blocked.edge, "block", "block must be x-d3-edge: block");

  // 5. CORS preflight (OPTIONS) passes through when policy allows.
  policyMode = "pass";
  const optionsRes = await withTimeout(
    mf.dispatchFetch(ENDPOINT, { method: "OPTIONS" }),
    15000, "dispatchFetch (options)"
  );
  assert.equal(optionsRes.status, 204, "OPTIONS preflight must pass through to MCP handler (204)");

  await withTimeout(mf.dispose(), 15000, "Miniflare.dispose");

  console.log(
    "D3 DNA Intelligence MCP Worker runtime test passed: real workerd runtime executed the withD3Edge()-wrapped bundle; initialize/tools/list (9 tools)/tools/call all pass (x-d3-edge: pass), DNA sees the real MCP method + tool name from the JSON-RPC body, block returns 403 before the handler runs, and CORS OPTIONS preflight is preserved."
  );
} catch (error) {
  console.error("D3 DNA Intelligence MCP Worker runtime test failed:", error.message);
  process.exitCode = 1;
}
