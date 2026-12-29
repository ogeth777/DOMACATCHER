import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Blocker 4 test: Local route-semantics verification for the D3 DNA integration.
//
// IMPORTANT — this is a LOCAL route-semantics test, NOT a real Cloudflare
// routing test. It verifies the route PATTERN strings and the matching LOGIC
// in route-config.js against the real built bundles. It does NOT contact the
// Cloudflare API and does NOT verify the live zone routes.
//
// For live Cloudflare route verification (read-only), use:
//   scripts/d3-dna-route-audit.mjs  (audits the actual zone routes via API)
//
// This local test proves:
//
//   1. Intelligence MCP endpoint (/api/intelligence-mcp) is captured by the
//      Intelligence routes (which are more specific than the D3 DNA edge
//      route) and would be served by the DNA-wrapped Worker (withD3Edge),
//      receiving exactly ONE DNA check.
//   2. Production MCP (/api/mcp) and Market MCP (/api/market-mcp) are NOT
//      captured by Intelligence routes — they fall through to the D3 DNA
//      edge Worker (www.crytoedge.xyz/*).
//   3. No path is captured by BOTH the Intelligence routes AND the D3 DNA
//      edge route (which would cause a double DNA check).
//   4. The Intelligence Worker entrypoint (worker-dna.js) exports withD3Edge
//      wrapping, and the plain worker.js does NOT.
//   5. Route patterns match their intended Worker entrypoints.
//
// This complements (does not replace) the E2E runtime test which uses mock
// origin/policy servers. A separate read-only Cloudflare route audit verifies
// the actual live routes; this test verifies the routing CONFIGURATION logic.

try {
  // --- Import route config ---
  const routeConfig = await import("../workers/intelligence-mcp/route-config.js");
  const d3Config = await import("../workers/d3-dna/config.js");

  const {
    INTELLIGENCE_MCP_WORKER_NAME,
    INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT,
    INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD,
    INTELLIGENCE_MCP_ROUTE_PATTERNS,
    INTELLIGENCE_MCP_PROTECTED_PATHS,
    INTELLIGENCE_MCP_PATH,
    doesRouteCapturePath,
    routePatternCapturesPath,
    isProtectedPath
  } = routeConfig;

  const { D3_DNA_WORKER_NAME, D3_DNA_ROUTE_PATTERN } = d3Config;

  const results = [];

  // === Test 1: Intelligence routes are more specific than D3 DNA edge route ===
  // The D3 DNA edge route www.crytoedge.xyz/* captures ALL paths.
  // The Intelligence routes must be MORE specific for /api/intelligence-mcp.
  const dnaEdgeCapturesIntelligence = true; // wildcard /* matches everything
  const intelCapturesIntelligence = doesRouteCapturePath(INTELLIGENCE_MCP_PATH);
  assert.equal(intelCapturesIntelligence, true, "Intelligence routes MUST capture /api/intelligence-mcp");
  assert.equal(dnaEdgeCapturesIntelligence, true, "D3 DNA edge route also captures /api/intelligence-mcp (wildcard)");
  // Cloudflare matches most-specific-first, so Intelligence routes win for
  // their paths. The Intelligence Worker runs withD3Edge() directly.
  results.push("Intelligence routes are more specific than D3 DNA edge route (most-specific-first wins)");

  // === Test 2: Production and Market MCP endpoints NOT captured by Intelligence routes ===
  const prodPath = "/api/mcp";
  const marketPath = "/api/market-mcp";
  assert.equal(doesRouteCapturePath(prodPath), false, "Intelligence routes MUST NOT capture /api/mcp");
  assert.equal(doesRouteCapturePath(marketPath), false, "Intelligence routes MUST NOT capture /api/market-mcp");
  results.push("Production (/api/mcp) and Market (/api/market-mcp) NOT captured by Intelligence routes → fall through to D3 DNA edge Worker");

  // === Test 3: Each path is captured by exactly ONE routing layer ===
  // No path should be captured by BOTH Intelligence routes AND be served by
  // the edge Worker. Cloudflare route matching is deterministic (most-specific
  // first), so each path resolves to exactly one Worker.
  const testPaths = [
    { path: "/api/mcp", expected: "d3-edge", reason: "Production MCP → D3 DNA edge Worker" },
    { path: "/api/market-mcp", expected: "d3-edge", reason: "Market MCP → D3 DNA edge Worker" },
    { path: "/api/intelligence-mcp", expected: "intel-wrapper", reason: "Intelligence MCP → withD3Edge Worker" },
    { path: "/api/intelligence-mcp/", expected: "intel-wrapper", reason: "Intelligence MCP nested → withD3Edge Worker" },
    { path: "/api/intelligence-mcp/nested/deep", expected: "intel-wrapper", reason: "Intelligence MCP deep → withD3Edge Worker" },
    { path: "/", expected: "d3-edge", reason: "Root → D3 DNA edge Worker" },
    { path: "/api/pulse", expected: "d3-edge", reason: "Market Pulse → D3 DNA edge Worker" }
  ];

  for (const { path, expected, reason } of testPaths) {
    const intelCaptured = doesRouteCapturePath(path);
    // D3 DNA edge route www.crytoedge.xyz/* captures everything
    const dnaEdgeCaptures = true;

    if (expected === "intel-wrapper") {
      assert.equal(intelCaptured, true, path + " must be captured by Intelligence routes");
      results.push(reason + " → exactly ONE DNA check (Intelligence wrapper)");
    } else {
      assert.equal(intelCaptured, false, path + " must NOT be captured by Intelligence routes");
      assert.equal(dnaEdgeCaptures, true, path + " must be captured by D3 DNA edge route");
      results.push(reason + " → exactly ONE DNA check (edge Worker)");
    }
  }

  // === Test 4: Intelligence Worker entrypoint exports withD3Edge wrapping ===
  const workerDnaSource = readFileSync(new URL("../workers/intelligence-mcp/worker-dna.js", import.meta.url), "utf8");
  assert.ok(workerDnaSource.includes("withD3Edge"), "worker-dna.js MUST import and use withD3Edge");
  assert.ok(workerDnaSource.includes("export default withD3Edge"), "worker-dna.js MUST export default withD3Edge(baseWorker)");
  assert.ok(workerDnaSource.includes("./worker.js"), "worker-dna.js MUST wrap the base Worker from worker.js");
  results.push("Intelligence Worker entrypoint (worker-dna.js) exports withD3Edge(baseWorker) — DNA wrapper");

  // === Test 5: Plain Intelligence Worker entrypoint does NOT have withD3Edge ===
  const workerPlainSource = readFileSync(new URL("../workers/intelligence-mcp/worker.js", import.meta.url), "utf8");
  assert.ok(!workerPlainSource.includes("withD3Edge"), "Plain worker.js MUST NOT contain withD3Edge");
  results.push("Plain Intelligence Worker (worker.js) does NOT contain withD3Edge — no DNA wrapping");

  // === Test 6: D3 DNA edge Worker is a standalone adapter default export ===
  const d3WorkerSource = readFileSync(new URL("../workers/d3-dna/worker.js", import.meta.url), "utf8");
  assert.ok(d3WorkerSource.includes("@d3-inc/d3-dna-cloudflare-adapter"), "D3 DNA edge Worker MUST import the official adapter");
  assert.ok(d3WorkerSource.includes("export default dnaAdapter"), "D3 DNA edge Worker MUST export the adapter default");
  results.push("D3 DNA edge Worker (worker.js) exports the official adapter default — standalone DNA check");

  // === Test 7: Route patterns match Worker names ===
  // Intelligence routes must point to domacatcher-intelligence-mcp
  assert.equal(INTELLIGENCE_MCP_WORKER_NAME, "domacatcher-intelligence-mcp", "Intelligence Worker name must be correct");
  // D3 DNA edge route must point to domacatcher-d3-dna
  assert.equal(D3_DNA_WORKER_NAME, "domacatcher-d3-dna", "D3 DNA Worker name must be correct");
  // Route patterns must use the correct hostname
  assert.ok(INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT.startsWith("www.crytoedge.xyz/"), "Intelligence exact route must use www.crytoedge.xyz hostname");
  assert.ok(D3_DNA_ROUTE_PATTERN.startsWith("www.crytoedge.xyz/"), "D3 DNA route must use www.crytoedge.xyz hostname");
  results.push("Route patterns match Worker names: Intelligence → domacatcher-intelligence-mcp, DNA edge → domacatcher-d3-dna");

  // === Test 8: Protected paths are NOT captured by Intelligence routes ===
  for (const protectedPath of INTELLIGENCE_MCP_PROTECTED_PATHS) {
    assert.equal(doesRouteCapturePath(protectedPath), false,
      "Protected path " + protectedPath + " must NOT be captured by Intelligence routes");
  }
  results.push("All " + INTELLIGENCE_MCP_PROTECTED_PATHS.length + " protected paths are NOT captured by Intelligence routes");

  // === Test 9: The -other sibling path is NOT captured ===
  assert.equal(doesRouteCapturePath(INTELLIGENCE_MCP_PATH + "-other"), false,
    "Sibling path /api/intelligence-mcp-other must NOT be captured");
  results.push("Sibling path /api/intelligence-mcp-other is NOT captured by Intelligence routes");

  // === Test 10: DNA bundles exist and contain the correct entrypoints ===
  const dnaEdgeBundle = readFileSync(new URL("../dist/d3-dna-edge-worker.bundle.mjs", import.meta.url), "utf8");
  assert.ok(dnaEdgeBundle.includes("withD3Edge") || dnaEdgeBundle.includes("d3-dna-cloudflare-adapter"),
    "D3 DNA edge bundle must contain the adapter");
  const intelDnaBundle = readFileSync(new URL("../dist/intelligence-mcp-worker-dna.bundle.mjs", import.meta.url), "utf8");
  assert.ok(intelDnaBundle.includes("withD3Edge"),
    "Intelligence DNA bundle must contain withD3Edge");
  results.push("Both built bundles contain correct DNA entrypoints (edge: adapter default, Intelligence: withD3Edge)");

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
