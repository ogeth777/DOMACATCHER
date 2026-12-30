import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// D3 DNA edge Worker runtime test — Node.js (no workerd).
//
// This loads the esbuild-built D3 DNA edge Worker bundle and calls its `fetch()`
// handler directly in Node.js 22 (native Request/Response/fetch/crypto). The
// policy endpoint is mocked via the global `fetch` override; the origin service
// bindings are mocked via the `env.ORIGIN` / `env.ORIGIN_MARKET` objects.
//
// This replaces the previous Miniflare/workerd runtime test, which hung for
// 10+ minutes in CI workerd sandboxes. The Worker bundle is pure ESM with no
// Cloudflare-only globals beyond Request/Response/Headers/fetch/crypto (all
// native in Node 22) and ctx.waitUntil (mocked here).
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

const BUNDLE_PATH = new URL("../dist/d3-dna-edge-worker.bundle.mjs", import.meta.url);
const bundleCode = readFileSync(BUNDLE_PATH, "utf8");

// Write bundle to a temp file and import it (ESM dynamic import needs a file URL)
const { pathToFileURL } = await import("node:url");
const { writeFileSync, unlinkSync } = await import("node:fs");
const { tmpdir } = await import("node:os");
const { join } = await import("node:path");
const tmpBundlePath = join(tmpdir(), `d3-dna-edge-bundle-${Date.now()}.mjs`);
writeFileSync(tmpBundlePath, bundleCode);

let policyMode = "pass";
let policyCallCount = 0;
let lastPolicyPayload = null;
let mainOriginHitCount = 0;
let marketOriginHitCount = 0;
let agentFeedHitCount = 0;
let agentFeedLastBody = null;
let agentFeedLastSecret = null;

// Override global fetch to intercept policy endpoint and report calls
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const urlStr = String(url);
  if (urlStr.includes("policy.local")) {
    policyCallCount++;
    const body = init && init.body ? String(init.body) : "";
    let payload;
    try { payload = JSON.parse(body); } catch { payload = null; }
    // Report calls have a `ts` field; decision calls don't
    if (payload && payload.host && payload.method && !payload.ts) {
      lastPolicyPayload = payload;
    }
    // Report calls: just acknowledge 204
    if (payload && payload.ts) {
      return new Response(null, { status: 204 });
    }
    if (policyMode === "payment") {
      return new Response(JSON.stringify({
        action: "pass",
        payment: { status: 402, body: JSON.stringify({ error: "payment_required" }) }
      }), { headers: { "content-type": "application/json" } });
    }
    const action = policyMode === "block" ? "block" : "pass";
    return new Response(JSON.stringify({ action }), {
      headers: { "content-type": "application/json" }
    });
  }
  // Should not reach here in normal flow — policy endpoint is the only fetch
  return new Response(JSON.stringify({ error: "unexpected fetch" }), { status: 500 });
};

function makeEnv() {
  return {
    DNA_API_KEY: "test-key",
    DNA_ENDPOINT: "http://policy.local/v1/decision",
    VERIFIED_VISIT_SECRET: "test-verified-secret",
    ORIGIN: {
      fetch: async (request) => {
        mainOriginHitCount++;
        return new Response(JSON.stringify({ ok: true, origin: "reached", path: new URL(request.url).pathname }), {
          headers: { "content-type": "application/json" }
        });
      }
    },
    ORIGIN_MARKET: {
      fetch: async (request) => {
        marketOriginHitCount++;
        return new Response(JSON.stringify({ ok: true, origin: "market-reached", path: new URL(request.url).pathname }), {
          headers: { "content-type": "application/json" }
        });
      }
    },
    AGENT_FEED: {
      fetch: async (request) => {
        agentFeedHitCount++;
        agentFeedLastSecret = request.headers.get("x-doma-verified-secret");
        agentFeedLastBody = JSON.parse(await request.text());
        return new Response(JSON.stringify({ ok: true, id: "test-id" }), {
          headers: { "content-type": "application/json" }
        });
      }
    }
  };
}

function makeCtx() {
  const waiters = [];
  return {
    waitUntil: (promise) => {
      // Swallow report-send rejections — reporting is best-effort and must
      // never fail the request. Track the promise so tests can await it.
      const tracked = promise.then(() => {}, () => {});
      waiters.push(tracked);
    },
    _waiters: waiters,
    // Await tracked waitUntil promises, but race against a timeout: the
    // adapter's report-send body-byte counter can hang in Node.js (stream
    // reading), and we only need the verified-visit write to have completed.
    _asyncAll: async () => {
      await Promise.race([
        Promise.allSettled(waiters),
        new Promise((resolve) => setTimeout(resolve, 5000))
      ]);
    }
  };
}

try {
  const workerModule = await import(pathToFileURL(tmpBundlePath).href);
  const worker = workerModule.default;
  assert.equal(typeof worker.fetch, "function", "worker must export a fetch function");

  // 1. PASS — traffic reaches origin, x-d3-edge: pass.
  policyMode = "pass";
  const passRes = await worker.fetch(
    new Request("http://dna.local/test", { method: "GET" }),
    makeEnv(),
    makeCtx()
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
  const blockRes = await worker.fetch(
    new Request("http://dna.local/test", { method: "GET" }),
    makeEnv(),
    makeCtx()
  );
  assert.equal(blockRes.status, 403, "block decision must return 403");
  assert.equal(blockRes.headers.get("x-d3-edge"), "block", "block decision must set x-d3-edge: block");
  const blockBody = await blockRes.json();
  assert.equal(blockBody.blocked, true, "block decision must return blocked:true");

  // 2b. Blocked Market MCP — origin NOT reached.
  const marketHitsBeforeBlock = marketOriginHitCount;
  policyMode = "block";
  const blockedMarketRes = await worker.fetch(
    new Request("http://dna.local/api/market-mcp", { method: "GET" }),
    makeEnv(),
    makeCtx()
  );
  assert.equal(blockedMarketRes.status, 403, "blocked Market MCP request must return 403");
  assert.equal(blockedMarketRes.headers.get("x-d3-edge"), "block", "blocked Market MCP request must be marked block");
  assert.equal(marketOriginHitCount, marketHitsBeforeBlock, "blocked Market MCP must not invoke origin");

  // 3. PAYMENT — 402, x-d3-edge: payment-required.
  policyMode = "payment";
  const payRes = await worker.fetch(
    new Request("http://dna.local/test", { method: "GET" }),
    makeEnv(),
    makeCtx()
  );
  assert.equal(payRes.status, 402, "payment decision must return 402");
  assert.equal(payRes.headers.get("x-d3-edge"), "payment-required", "payment decision must set x-d3-edge: payment-required");

  // 4. MCP tool call visibility — DNA sees the real method + tool.
  policyMode = "pass";
  policyCallCount = 0;
  const mcpRes = await worker.fetch(
    new Request("http://dna.local/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_domain_catalog", arguments: {} } })
    }),
    makeEnv(),
    makeCtx()
  );
  assert.equal(mcpRes.status, 200, "MCP tool call must pass and reach origin");
  assert.ok(lastPolicyPayload, "policy endpoint must receive the MCP request payload");
  assert.equal(lastPolicyPayload.mcp.method, "tools/call", "DNA must see the MCP method (tools/call)");
  assert.equal(lastPolicyPayload.mcp.tool, "get_domain_catalog", "DNA must see the MCP tool name");
  assert.equal(lastPolicyPayload.mcp.source, "body", "MCP facts must be extracted from the JSON-RPC body");

  // 4b. Market MCP dispatch reaches origin.
  const marketHitsBeforeMarket = marketOriginHitCount;
  policyMode = "pass";
  const marketRes = await worker.fetch(
    new Request("http://dna.local/api/market-mcp", { method: "GET" }),
    makeEnv(),
    makeCtx()
  );
  assert.equal(marketRes.status, 200, "Market MCP pass decision must reach its origin");
  assert.equal(marketOriginHitCount, marketHitsBeforeMarket + 1, "Market MCP must hit the Market origin path");

  // 4c. Verified-visit bridge: on pass, AGENT_FEED is called with the secret
  // and the request identity. On block, AGENT_FEED is NOT called.
  const agentFeedHitsBeforePass = agentFeedHitCount;
  policyMode = "pass";
  agentFeedHitCount = 0;
  agentFeedLastBody = null;
  agentFeedLastSecret = null;
  const bridgeCtx = makeCtx();
  const bridgePassRes = await worker.fetch(
    new Request("http://dna.local/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-doma-agent-id": "agent-123",
        "mcp-session-id": "session-456"
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "test_tool", arguments: {} } })
    }),
    makeEnv(),
    bridgeCtx
  );
  await bridgeCtx._asyncAll();
  assert.equal(bridgePassRes.status, 200, "bridge pass request must reach origin");
  assert.equal(agentFeedHitCount, 1, "on pass, AGENT_FEED must be called exactly once");
  assert.equal(agentFeedLastSecret, "test-verified-secret", "AGENT_FEED call must carry the verified-visit secret header");
  assert.equal(agentFeedLastBody.agent_id, "agent-123", "verified-visit body must include the agent id");
  assert.equal(agentFeedLastBody.session_id, "session-456", "verified-visit body must include the session id");
  assert.equal(agentFeedLastBody.path, "/api/mcp", "verified-visit body must include the request path");

  // 4d. On block, AGENT_FEED is NOT called.
  agentFeedHitCount = 0;
  policyMode = "block";
  const bridgeBlockCtx = makeCtx();
  const bridgeBlockRes = await worker.fetch(
    new Request("http://dna.local/api/mcp", { method: "GET" }),
    makeEnv(),
    bridgeBlockCtx
  );
  await bridgeBlockCtx._asyncAll();
  assert.equal(bridgeBlockRes.status, 403, "bridge block request must return 403");
  assert.equal(agentFeedHitCount, 0, "on block, AGENT_FEED must NOT be called");

  // 4e. On no-op (DNA_API_KEY unset), AGENT_FEED is NOT called.
  agentFeedHitCount = 0;
  const noKeyBridgeEnv = makeEnv();
  delete noKeyBridgeEnv.DNA_API_KEY;
  delete noKeyBridgeEnv.DNA_ENDPOINT;
  const bridgeNoOpCtx = makeCtx();
  const bridgeNoOpRes = await worker.fetch(
    new Request("http://dna.local/api/mcp", { method: "GET" }),
    noKeyBridgeEnv,
    bridgeNoOpCtx
  );
  await bridgeNoOpCtx._asyncAll();
  assert.equal(bridgeNoOpRes.headers.get("x-d3-edge"), "disabled", "bridge no-op must set x-d3-edge: disabled");
  assert.equal(agentFeedHitCount, 0, "on no-op, AGENT_FEED must NOT be called");


  // 5. CORS preflight (OPTIONS) — passes through when policy allows.
  policyMode = "pass";
  const optionsRes = await worker.fetch(
    new Request("http://dna.local/api/mcp", { method: "OPTIONS" }),
    makeEnv(),
    makeCtx()
  );
  assert.equal(optionsRes.status, 200, "OPTIONS preflight must pass through to origin");

  // 6. Fail-open — when the policy endpoint is unreachable, traffic passes.
  // Make the policy fetch throw. Report calls also go to policy.local — handle them.
  globalThis.fetch = async (url, init) => {
    const urlStr = String(url);
    if (urlStr.includes("policy.local")) {
      const body = init && init.body ? String(init.body) : "";
      let payload;
      try { payload = JSON.parse(body); } catch { payload = null; }
      // Report calls: acknowledge 204
      if (payload && payload.ts) {
        return new Response(null, { status: 204 });
      }
      throw new Error("Policy endpoint unreachable");
    }
    return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
  };
  policyMode = "pass";
  const failOpenRes = await worker.fetch(
    new Request("http://dna.local/test", { method: "GET" }),
    makeEnv(),
    makeCtx()
  );
  assert.equal(failOpenRes.status, 200, "fail-open: traffic must pass when policy endpoint is unreachable");
  assert.equal(failOpenRes.headers.get("x-d3-edge"), "fail-open", "fail-open must set x-d3-edge: fail-open");

  // 7. Fail-closed — when DNA_FAIL_MODE=closed and policy unreachable, traffic is blocked.
  const failClosedEnv = makeEnv();
  failClosedEnv.DNA_FAIL_MODE = "closed";
  const failClosedRes = await worker.fetch(
    new Request("http://dna.local/test", { method: "GET" }),
    failClosedEnv,
    makeCtx()
  );
  assert.equal(failClosedRes.status, 403, "fail-closed: traffic must be blocked when policy endpoint is unreachable");
  assert.equal(failClosedRes.headers.get("x-d3-edge"), "fail-closed", "fail-closed must set x-d3-edge: fail-closed");

  // 8. No-op — without DNA_API_KEY (and without DNA_ENDPOINT), the adapter is transparent.
  globalThis.fetch = originalFetch;
  policyCallCount = 0;
  const noKeyEnv = {
    ORIGIN: {
      fetch: async (request) => {
        mainOriginHitCount++;
        return new Response(JSON.stringify({ ok: true, origin: "reached" }), {
          headers: { "content-type": "application/json" }
        });
      }
    },
    ORIGIN_MARKET: {
      fetch: async (request) => {
        marketOriginHitCount++;
        return new Response(JSON.stringify({ ok: true, origin: "market-reached" }), {
          headers: { "content-type": "application/json" }
        });
      }
    }
  };
  const noKeyRes = await worker.fetch(
    new Request("http://dna.local/test", { method: "GET" }),
    noKeyEnv,
    makeCtx()
  );
  assert.equal(noKeyRes.status, 200, "no-op: traffic must pass when DNA_API_KEY is unset");
  assert.equal(noKeyRes.headers.get("x-d3-edge"), "disabled", "no-op must set x-d3-edge: disabled");
  assert.equal(policyCallCount, 0, "no-op must not call the policy endpoint");

  // Restore global fetch
  globalThis.fetch = originalFetch;
  unlinkSync(tmpBundlePath);

  console.log(
    "D3 DNA edge Worker runtime test passed (Node.js): pass→200 (x-d3-edge: pass), block→403, payment→402, MCP tool calls visible to DNA (method + tool from JSON-RPC body), CORS OPTIONS pass-through, Market MCP routing, fail-open, fail-closed, no-op (DNA_API_KEY unset), and verified-visit bridge (AGENT_FEED written on pass, not on block/no-op) all verified."
  );
  process.exit(0);
} catch (error) {
  try { unlinkSync(tmpBundlePath); } catch {}
  console.error("D3 DNA edge Worker runtime test failed:", error.message);
  process.exit(1);
}
