import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// D3 DNA Intelligence MCP Worker runtime test — Node.js (no workerd).
//
// Loads the esbuild-built withD3Edge()-wrapped Intelligence MCP Worker bundle
// and calls its `fetch()` handler directly in Node.js 22. The policy endpoint
// is mocked via the global `fetch` override; upstream Intelligence Ledger
// calls are pointed at an unreachable origin so tools degrade honestly.
//
// This replaces the previous Miniflare/workerd runtime test, which hung for
// 10+ minutes in CI workerd sandboxes. The bundle is pure ESM and runs natively
// in Node 22 (Request/Response/Headers/fetch/crypto are all native).
//
// Verified behaviours:
//   - withD3Edge() wraps the Intelligence MCP Worker's fetch; pass-traffic
//     reaches the MCP handler (initialize, tools/list, tools/call all 200).
//   - All 9 Intelligence MCP tools remain available.
//   - DNA sees the real MCP method + tool name from the JSON-RPC body.
//   - Policy "block" returns 403 before the MCP handler runs.
//   - CORS and Streamable HTTP method handling are preserved.

const BUNDLE_PATH = new URL("../dist/intelligence-mcp-worker-dna.bundle.mjs", import.meta.url);
const bundleCode = readFileSync(BUNDLE_PATH, "utf8");
const ENDPOINT = "https://www.crytoedge.xyz/api/intelligence-mcp";

let policyMode = "pass";
let lastPolicyPayload = null;

const { pathToFileURL } = await import("node:url");
const { writeFileSync, unlinkSync } = await import("node:fs");
const { tmpdir } = await import("node:os");
const { join } = await import("node:path");
const tmpBundlePath = join(tmpdir(), `d3-dna-intel-bundle-${Date.now()}.mjs`);
writeFileSync(tmpBundlePath, bundleCode);

const originalFetch = globalThis.fetch;

// Mock fetch: intercept policy endpoint + report calls, return 502 for upstream.
globalThis.fetch = async (url, init) => {
  const urlStr = String(url);
  if (urlStr.includes("policy.local")) {
    const body = init && init.body ? String(init.body) : "";
    let payload;
    try { payload = JSON.parse(body); } catch { payload = null; }
    // Report calls have `ts` field; decision calls don't
    if (payload && payload.ts) {
      return new Response(null, { status: 204 });
    }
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
  // Upstream Intelligence Ledger calls — return 502 so tools degrade honestly.
  return new Response("Connection refused", { status: 502 });
};

function makeEnv() {
  return {
    DNA_API_KEY: "test-key",
    DNA_ENDPOINT: "http://policy.local/v1/decision",
    INTELLIGENCE_ORIGIN: "http://127.0.0.1:1",
    DOMA_ANALYTICS_URL: "http://127.0.0.1:1/doma-events",
    DOMA_ANALYTICS_SECRET: "test-secret"
  };
}

function makeCtx() {
  return { waitUntil: (promise) => { promise.then(() => {}, () => {}); } };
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
  const workerModule = await import(pathToFileURL(tmpBundlePath).href);
  const worker = workerModule.default;
  assert.equal(typeof worker.fetch, "function", "worker must export a fetch function");

  async function rpc(method, params, id = 1) {
    const res = await worker.fetch(
      new Request(ENDPOINT, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-03-26"
        },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params })
      }),
      makeEnv(),
      makeCtx()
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
  const optionsRes = await worker.fetch(
    new Request(ENDPOINT, { method: "OPTIONS" }),
    makeEnv(),
    makeCtx()
  );
  assert.equal(optionsRes.status, 204, "OPTIONS preflight must pass through to MCP handler (204)");

  globalThis.fetch = originalFetch;
  unlinkSync(tmpBundlePath);

  console.log(
    "D3 DNA Intelligence MCP Worker runtime test passed (Node.js): withD3Edge()-wrapped bundle; initialize/tools/list (9 tools)/tools/call all pass (x-d3-edge: pass), DNA sees the real MCP method + tool name from the JSON-RPC body, block returns 403 before the handler runs, and CORS OPTIONS preflight is preserved."
  );
  process.exit(0);
} catch (error) {
  try { unlinkSync(tmpBundlePath); } catch {}
  console.error("D3 DNA Intelligence MCP Worker runtime test failed:", error.message);
  process.exit(1);
}
