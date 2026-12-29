import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";

// Local route-semantics test for the D3 DNA integration.
//
// IMPORTANT — this is a LOCAL route-semantics test, NOT a real Cloudflare
// routing test. It evaluates the route PATTERN strings with the real
// matching logic in workers/intelligence-mcp/route-config.js
// (routePatternCapturesPath / doesRouteCapturePath). It does NOT contact the
// Cloudflare API and does NOT verify live zone routes — for that read-only
// live check use scripts/d3-dna-route-audit.mjs.
//
// What this proves (behaviorally, through the matching functions):
//   1. /api/intelligence-mcp (+ nested) is captured by the Intelligence
//      routes. Those routes are more specific than the edge route, so
//      Cloudflare most-specific-first matching sends them to the
//      withD3Edge-wrapped Worker — exactly one DNA check. (That the wrapped
//      bundle actually wraps is proven by the workerd runtime tests, not by
//      reading source text here.)
//   2. /api/mcp, /api/market-mcp and every other www path are captured by
//      the edge pattern www.crytoedge.xyz/* and NOT by the Intelligence
//      routes — exactly one DNA check at the edge.
//   3. No protected/sibling path is captured by the Intelligence routes.
//   4. Worker names / hosts in the shared configs are the intended ones.
//
// NOT asserted here (covered where they belong):
//   - Bundle contents / adapter presence: enforced by the builder
//     (scripts/build-d3-dna-workers.mjs) and proven at runtime by
//     d3-dna-edge-runtime-test.mjs + d3-dna-intelligence-mcp-runtime-test.mjs.
//   - Live zone routes: scripts/d3-dna-route-audit.mjs.

try {
  const routeConfig = await import("../workers/intelligence-mcp/route-config.js");
  const d3Config = await import("../workers/d3-dna/config.js");

  const {
    INTELLIGENCE_MCP_WORKER_NAME,
    INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT,
    INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD,
    INTELLIGENCE_MCP_PROTECTED_PATHS,
    INTELLIGENCE_MCP_PATH,
    doesRouteCapturePath,
    routePatternCapturesPath
  } = routeConfig;

  const { D3_DNA_WORKER_NAME, D3_DNA_ROUTE_PATTERN, D3_DNA_HOST, D3_DNA_APEX_HOST } = d3Config;

  const results = [];

  // The edge pattern captures a pathname iff the real matcher says so.
  // (The pattern pins the www host; doesRouteCapturePath additionally checks
  // host for the Intelligence patterns.)
  const edgeCaptures = (pathname) => routePatternCapturesPath(D3_DNA_ROUTE_PATTERN, pathname);
  const intelCaptures = (pathname) => doesRouteCapturePath(pathname);

  // === 1: Intelligence paths → intel wrapper (most specific wins) ===
  for (const path of [INTELLIGENCE_MCP_PATH, INTELLIGENCE_MCP_PATH + "/", INTELLIGENCE_MCP_PATH + "/nested/deep"]) {
    assert.equal(intelCaptures(path), true, path + " must be captured by Intelligence routes");
    assert.equal(edgeCaptures(path), true, path + " is also matched by the broader edge pattern (most-specific-first decides)");
    results.push(path + " → Intelligence wrapper (more specific than edge /*) — exactly one DNA check");
  }

  // === 2: everything else → edge Worker, exactly one DNA check ===
  const edgePaths = [
    "/api/mcp",
    "/api/market-mcp",
    "/",
    "/api/pulse",
    "/api/domain-catalog",
    "/api/intelligence-mcp-other",
    "/game.js",
    "/knowledge/mcp-architecture.html"
  ];
  for (const path of edgePaths) {
    assert.equal(intelCaptures(path), false, path + " must NOT be captured by Intelligence routes");
    assert.equal(edgeCaptures(path), true, path + " must be captured by the DNA edge pattern " + D3_DNA_ROUTE_PATTERN);
    results.push(path + " → D3 DNA edge Worker — exactly one DNA check");
  }

  // === 3: protected + sibling paths never captured by Intelligence routes ===
  for (const protectedPath of INTELLIGENCE_MCP_PROTECTED_PATHS) {
    assert.equal(intelCaptures(protectedPath), false,
      "Protected path " + protectedPath + " must NOT be captured by Intelligence routes");
  }
  assert.equal(intelCaptures(INTELLIGENCE_MCP_PATH + "-other"), false,
    "Sibling path /api/intelligence-mcp-other must NOT be captured by Intelligence routes");
  results.push("All " + INTELLIGENCE_MCP_PROTECTED_PATHS.length + " protected paths + the -other sibling are NOT captured by Intelligence routes");

  // Host is part of the contract: Intelligence capture requires the www host,
  // and the apex host is a distinct (unrouted-by-default) hostname.
  assert.equal(doesRouteCapturePath(INTELLIGENCE_MCP_PATH, D3_DNA_APEX_HOST), false,
    "Intelligence routes must not capture on the apex host");
  assert.equal(D3_DNA_HOST, "www.crytoedge.xyz");
  assert.equal(D3_DNA_APEX_HOST, "crytoedge.xyz");
  results.push("Host contract: Intelligence capture requires www; apex is reported separately by the route audit");

  // === 4: config identity (names/hosts/patterns are the deployment contract) ===
  assert.equal(INTELLIGENCE_MCP_WORKER_NAME, "domacatcher-intelligence-mcp");
  assert.equal(D3_DNA_WORKER_NAME, "domacatcher-d3-dna");
  assert.equal(INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT, "www.crytoedge.xyz/api/intelligence-mcp");
  assert.equal(INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD, "www.crytoedge.xyz/api/intelligence-mcp/*");
  assert.equal(D3_DNA_ROUTE_PATTERN, "www.crytoedge.xyz/*");
  results.push("Worker names and route patterns match the deployment contract");

  // === 5: built artifacts exist (content/behavior proven by builder + runtime tests) ===
  for (const bundle of ["../dist/d3-dna-edge-worker.bundle.mjs", "../dist/intelligence-mcp-worker-dna.bundle.mjs"]) {
    const url = new URL(bundle, import.meta.url);
    assert.ok(existsSync(url), "built bundle must exist (run scripts/build-d3-dna-workers.mjs first): " + bundle);
    assert.ok(statSync(url).size > 0, "built bundle must be non-empty: " + bundle);
  }
  results.push("Both built bundles exist (adapter presence enforced by builder; wrapping proven by workerd runtime tests)");

  console.log("D3 DNA local route-semantics test passed. All scenarios:");
  for (const line of results) {
    console.log("  ✓ " + line);
  }
  console.log(`\nTotal scenarios passed: ${results.length}`);
} catch (error) {
  console.error("D3 DNA real routing test failed:", error.message);
  if (error.stack) console.error(error.stack.split("\n").slice(1, 4).join("\n"));
  process.exitCode = 1;
}
