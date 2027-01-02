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
let discoveryOriginHitCount = 0;
let navOriginHitCount = 0;
let pulseOriginHitCount = 0;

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
  // Local /api/domain-intel handler (after policy pass): DNS-over-HTTPS,
  // IANA bootstrap, and a failing CentralNic RDAP upstream for .xyz. The
  // upstream HTTP 503 must surface as an explicit partial RDAP result with
  // the DNS evidence intact — never as a whole-endpoint failure.
  if (urlStr.includes("cloudflare-dns.com/dns-query")) {
    const parsed = new URL(urlStr);
    const name = parsed.searchParams.get("name");
    const type = parsed.searchParams.get("type");
    const data = type === "A" ? "192.0.2.1" : "";
    return new Response(JSON.stringify({
      Status: 0,
      AD: true,
      Answer: data ? [{ name, type: 1, TTL: 300, data }] : []
    }), { headers: { "content-type": "application/json" } });
  }
  if (urlStr.includes("data.iana.org/rdap/dns.json")) {
    return new Response(JSON.stringify({
      version: "1.0",
      services: [
        [["com"], ["https://rdap.verisign.com/com/v1/"]],
        [["xyz"], ["https://rdap.centralnic.com/xyz/"]]
      ]
    }), { headers: { "content-type": "application/json" } });
  }
  if (urlStr.includes("rdap.centralnic.com/xyz/domain/")) {
    return new Response("upstream unavailable", { status: 503 });
  }
  // Should not reach here in normal flow — policy endpoint is the only fetch
  return new Response(JSON.stringify({ error: "unexpected fetch" }), { status: 500 });
};

function makeEnv() {
  return {
    DNA_API_KEY: "test-key",
    DNA_ENDPOINT: "http://policy.local/v1/decision",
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
    ORIGIN_DISCOVERY: {
      fetch: async (request) => {
        discoveryOriginHitCount++;
        return new Response(JSON.stringify({ ok: true, origin: "discovery-reached", path: new URL(request.url).pathname }), {
          headers: { "content-type": "application/json" }
        });
      }
    },
    ORIGIN_NAV: {
      fetch: async (request) => {
        navOriginHitCount++;
        return new Response(JSON.stringify({ ok: true, origin: "nav-reached", path: new URL(request.url).pathname }), {
          headers: { "content-type": "application/json" }
        });
      }
    },
    ORIGIN_PULSE: {
      fetch: async (request) => {
        pulseOriginHitCount++;
        return new Response(JSON.stringify({ ok: true, origin: "pulse-reached", path: new URL(request.url).pathname }), {
          headers: { "content-type": "application/json" }
        });
      }
    }
  };
}

function makeCtx() {
  return { waitUntil: (promise) => {
    // Swallow report-send rejections — reporting is best-effort and must
    // never fail the request. Await so we don't leave dangling promises.
    promise.then(() => {}, () => {});
  } };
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
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_domain_catalog", arguments: {} } })
    }),
    makeEnv(),
    makeCtx()
  );
  assert.equal(mcpRes.status, 200, "MCP tool call must pass and reach origin");
  assert.ok(lastPolicyPayload, "policy endpoint must receive the MCP request payload");
  assert.equal(lastPolicyPayload.mcp.method, "tools/call", "DNA must see the MCP method (tools/call)");
  assert.equal(lastPolicyPayload.mcp.tool, "search_domain_catalog", "DNA must see the MCP tool name");
  assert.equal(lastPolicyPayload.mcp.source, "body", "MCP facts must be extracted from the JSON-RPC body");

  // 4a. A client-supplied test header must NEVER bypass the D3 policy gate.
  policyMode = "block";
  policyCallCount = 0;
  const beforeSpoofedHeader = mainOriginHitCount;
  const spoofedHeaderRes = await worker.fetch(
    new Request("http://dna.local/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", "x-doma-test-client": "1" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_domain_catalog", arguments: {} } })
    }),
    makeEnv(),
    makeCtx()
  );
  assert.equal(spoofedHeaderRes.status, 403, "client-supplied test header must not bypass a D3 block");
  assert.ok(policyCallCount > 0, "client-supplied test header must still invoke the D3 policy endpoint");
  assert.equal(mainOriginHitCount, beforeSpoofedHeader, "blocked spoofed-header request must not reach the origin");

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

  // 4c. Agent-facing discovery paths must pass through DNA and retain their original Worker.
  for (const path of ["/agents.html", "/llms.txt", "/agent-sitemap.xml", "/.well-known/agentroot.json", "/.well-known/ai-catalog.json"]) {
    const response = await worker.fetch(new Request("https://dna.local" + path), makeEnv(), makeCtx());
    assert.equal(response.status, 200, path + " must reach discovery origin");
    const body = await response.json();
    assert.equal(body.origin, "discovery-reached", path + " must dispatch to ORIGIN_DISCOVERY");
  }
  assert.equal(discoveryOriginHitCount, 5, "all discovery routes must preserve the discovery origin");

  // Market manifests and the MCP server card must use the current static
  // nine-tool assets, not stale constants in the legacy discovery Worker.
  for (const path of ["/.well-known/mcp/market-server-card.json", "/market-agent.json", "/market-server.json", "/market-skill.md"]) {
    const response = await worker.fetch(new Request("https://dna.local" + path), makeEnv(), makeCtx());
    assert.equal(response.status, 200);
    assert.equal((await response.json()).origin, "reached", path + " must use the current static main-origin asset");
  }

  // 4d. Navigation, Market REST and Market Pulse paths must retain their original handlers behind DNA.
  for (const path of ["/", "/theme.js"]) {
    const response = await worker.fetch(new Request("https://www.crytoedge.xyz" + path), makeEnv(), makeCtx());
    assert.equal(response.status, 200);
    assert.equal((await response.json()).origin, "nav-reached", path + " must dispatch to ORIGIN_NAV");
  }
  assert.equal(navOriginHitCount, 2);
  const marketRest = await worker.fetch(new Request("https://www.crytoedge.xyz/api/market/domains"), makeEnv(), makeCtx());
  assert.equal((await marketRest.json()).origin, "market-reached", "Market REST must dispatch to ORIGIN_MARKET");
  const pulse = await worker.fetch(new Request("https://www.crytoedge.xyz/api/pulse"), makeEnv(), makeCtx());
  assert.equal((await pulse.json()).origin, "pulse-reached", "Market Pulse must dispatch to ORIGIN_PULSE");
  assert.equal(pulseOriginHitCount, 1);

  // 4e. /api/domain-intel is served locally after a policy pass: a failing
  // .xyz RDAP upstream (HTTP 503) returns DNS evidence with an explicit
  // partial RDAP result, and the legacy ORIGIN binding is not invoked.
  {
    const mainHitsBefore = mainOriginHitCount;
    const intelRes = await worker.fetch(
      new Request("https://www.crytoedge.xyz/api/domain-intel?domain=crytoedge.xyz&type=A"),
      makeEnv(),
      makeCtx()
    );
    assert.equal(intelRes.status, 200, "RDAP upstream failure must not fail the whole domain-intel snapshot");
    assert.equal(intelRes.headers.get("x-d3-edge"), "pass", "domain-intel must still pass through the D3 decision");
    assert.ok((intelRes.headers.get("content-type") || "").includes("application/json"), "domain-intel must return JSON");
    const intel = await intelRes.json();
    assert.equal(intel.ok, true);
    assert.equal(intel.domain, "crytoedge.xyz");
    assert.equal(intel.dns?.recordSets?.[0]?.records?.[0]?.data, "192.0.2.1", "DNS evidence must survive the RDAP failure");
    assert.equal(intel.rdap?.found, false, "failed RDAP lookup must be explicit partial data");
    assert.match(intel.rdap?.reason || "", /HTTP 503/, "partial RDAP must state the upstream HTTP failure");
    assert.ok(!("registeredName" in (intel.rdap || {})), "partial RDAP must not invent registration fields");
    assert.equal(mainOriginHitCount, mainHitsBefore, "domain-intel must be served locally, not via ORIGIN");

    const badRes = await worker.fetch(
      new Request("https://www.crytoedge.xyz/api/domain-intel?domain=localhost"),
      makeEnv(),
      makeCtx()
    );
    assert.equal(badRes.status, 400, "invalid domain must map to the REST 400 contract");
    assert.equal((await badRes.json()).ok, false);
    assert.equal(mainOriginHitCount, mainHitsBefore, "invalid domain-intel requests must not reach ORIGIN");
  }

  // Apex host follows the same D3 policy gate while retaining legacy handlers.
  const apexMarketPage = await worker.fetch(new Request("https://crytoedge.xyz/market"), makeEnv(), makeCtx());
  assert.equal((await apexMarketPage.json()).origin, "market-reached", "apex /market must dispatch to ORIGIN_MARKET");
  const apexMarketManifest = await worker.fetch(new Request("https://crytoedge.xyz/market-agent.json"), makeEnv(), makeCtx());
  assert.equal((await apexMarketManifest.json()).origin, "reached", "apex market-agent manifest must use the current static main-origin asset");
  const apexHome = await worker.fetch(new Request("https://crytoedge.xyz/?source=agent"), makeEnv(), makeCtx());
  assert.equal(apexHome.status, 301, "apex homepage must preserve canonical redirect after D3 policy");
  assert.equal(apexHome.headers.get("location"), "https://www.crytoedge.xyz/?source=agent", "apex redirect must preserve the query string");

  // 5. CORS preflight (OPTIONS) — passes through when policy allows.
  policyMode = "pass";
  const optionsRes = await worker.fetch(
    new Request("http://dna.local/api/mcp", { method: "OPTIONS" }),
    makeEnv(),
    makeCtx()
  );
  assert.equal(optionsRes.status, 200, "OPTIONS preflight must pass through to origin");

  // 6. Fail-open — when the policy endpoint is unreachable, traffic passes
  // AND emits one structured local log event for every fail-open response.
  const originalConsoleError = console.error;
  const failOpenLogs = [];
  console.error = (...args) => {
    if (String(args[0] || "").includes("d3_dna_fail_open")) failOpenLogs.push(args.join(" "));
    originalConsoleError(...args);
  };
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
  assert.equal(failOpenLogs.length, 1, "each fail-open response must emit one local structured error log");
  assert.ok(failOpenLogs[0].includes('"event":"d3_dna_fail_open"'), "fail-open log must include the event name");
  assert.ok(failOpenLogs[0].includes('"timeoutMs":5000'), "fail-open log must record the default D3 decision cutoff");
  console.error = originalConsoleError;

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
    "D3 DNA edge Worker runtime test passed (Node.js): pass→200 (x-d3-edge: pass), block→403, payment→402, MCP tool calls visible to DNA (method + tool from JSON-RPC body), CORS OPTIONS pass-through, Market MCP routing, fail-open, fail-closed, and no-op (DNA_API_KEY unset) all verified."
  );
  process.exit(0);
} catch (error) {
  try { unlinkSync(tmpBundlePath); } catch {}
  console.error("D3 DNA edge Worker runtime test failed:", error.message);
  process.exit(1);
}
