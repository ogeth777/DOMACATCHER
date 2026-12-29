import assert from "node:assert/strict";

// Validates the Cloudflare Worker Route configuration that exposes the
// Intelligence MCP at https://www.crytoedge.xyz/api/intelligence-mcp.
//
// This tests the REAL Cloudflare Route pattern semantics (routePatternCapturesPath),
// not just the convenience doesRouteCapturePath() wrapper. It proves:
//   - The exact endpoint path /api/intelligence-mcp is captured (no trailing slash).
//   - Nested paths /api/intelligence-mcp/... are captured.
//   - /api/intelligence-mcp-other and all other APIs are NOT captured.
//   - The two-route (exact + wildcard) design is necessary and correct:
//       * `path/*` alone would NOT match the exact path (no trailing slash);
//       * `path*` alone WOULD capture /api/intelligence-mcp-other.

import {
  INTELLIGENCE_MCP_WORKER_NAME,
  INTELLIGENCE_MCP_HOST,
  INTELLIGENCE_MCP_PATH,
  INTELLIGENCE_MCP_ENDPOINT,
  INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT,
  INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD,
  INTELLIGENCE_MCP_ROUTE_PATTERNS,
  INTELLIGENCE_MCP_ZONE_NAME,
  INTELLIGENCE_MCP_COMPAT_FLAG,
  INTELLIGENCE_MCP_PROTECTED_PATHS,
  routePatternCapturesPath,
  doesRouteCapturePath,
  isProtectedPath,
  validateRouteConfig
} from "../workers/intelligence-mcp/route-config.js";

try {
  // 1. Constants are well-formed.
  assert.equal(INTELLIGENCE_MCP_WORKER_NAME, "domacatcher-intelligence-mcp");
  assert.equal(INTELLIGENCE_MCP_HOST, "www.crytoedge.xyz");
  assert.equal(INTELLIGENCE_MCP_PATH, "/api/intelligence-mcp");
  assert.equal(INTELLIGENCE_MCP_ENDPOINT, "https://www.crytoedge.xyz/api/intelligence-mcp");
  assert.equal(INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT, "www.crytoedge.xyz/api/intelligence-mcp");
  assert.equal(INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD, "www.crytoedge.xyz/api/intelligence-mcp/*");
  assert.equal(INTELLIGENCE_MCP_ROUTE_PATTERNS.length, 2, "exactly two routes required");
  assert.deepEqual(INTELLIGENCE_MCP_ROUTE_PATTERNS, [
    INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT,
    INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD
  ]);
  assert.equal(INTELLIGENCE_MCP_ZONE_NAME, "crytoedge.xyz");
  assert.equal(INTELLIGENCE_MCP_COMPAT_FLAG, "nodejs_compat");

  // 2. validateRouteConfig() passes for the default config.
  const result = validateRouteConfig();
  assert.equal(result.valid, true, "Default route config must be valid: " + result.errors.join("; "));

  // 3. Real Cloudflare semantics: the EXACT route pattern.
  //    An exact pattern (no wildcard) matches ONLY the exact path.
  assert.equal(
    routePatternCapturesPath(INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT, "/api/intelligence-mcp"), true,
    "exact pattern must match /api/intelligence-mcp (no trailing slash)"
  );
  assert.equal(
    routePatternCapturesPath(INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT, "/api/intelligence-mcp/"), false,
    "exact pattern must NOT match /api/intelligence-mcp/ (trailing slash)"
  );
  assert.equal(
    routePatternCapturesPath(INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT, "/api/intelligence-mcp/nested"), false,
    "exact pattern must NOT match nested paths"
  );
  assert.equal(
    routePatternCapturesPath(INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT, "/api/intelligence-mcp-other"), false,
    "exact pattern must NOT match /api/intelligence-mcp-other"
  );

  // 4. Real Cloudflare semantics: the WILDCARD (path/*) route pattern.
  //    `path/*` matches path/ and everything below, but NOT the bare path.
  assert.equal(
    routePatternCapturesPath(INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD, "/api/intelligence-mcp/"), true,
    "wildcard pattern must match /api/intelligence-mcp/"
  );
  assert.equal(
    routePatternCapturesPath(INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD, "/api/intelligence-mcp/nested"), true,
    "wildcard pattern must match nested paths"
  );
  assert.equal(
    routePatternCapturesPath(INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD, "/api/intelligence-mcp/nested/deep"), true,
    "wildcard pattern must match deep nested paths"
  );
  assert.equal(
    routePatternCapturesPath(INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD, "/api/intelligence-mcp"), false,
    "wildcard pattern must NOT match the bare path (no trailing slash)"
  );
  assert.equal(
    routePatternCapturesPath(INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD, "/api/intelligence-mcp-other"), false,
    "wildcard pattern must NOT match /api/intelligence-mcp-other"
  );

  // 5. Demonstrate WHY two routes are required: a single `path/*` cannot
  //    match the exact path, and a single `path*` would capture -other.
  assert.equal(
    routePatternCapturesPath(INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD, "/api/intelligence-mcp"), false,
    "single path/* route would FAIL the exact-path requirement (needs exact route too)"
  );
  assert.equal(
    routePatternCapturesPath(INTELLIGENCE_MCP_HOST + INTELLIGENCE_MCP_PATH + "*", "/api/intelligence-mcp-other"), true,
    "single path* route WOULD capture -other (must not be used)"
  );

  // 6. Combined: doesRouteCapturePath covers the endpoint + nested, not -other.
  assert.equal(doesRouteCapturePath("/api/intelligence-mcp"), true, "route must capture exact endpoint");
  assert.equal(doesRouteCapturePath("/api/intelligence-mcp/"), true, "route must capture trailing-slash path");
  assert.equal(doesRouteCapturePath("/api/intelligence-mcp/nested"), true, "route must capture nested");
  assert.equal(doesRouteCapturePath("/api/intelligence-mcp-other"), false, "route must NOT capture -other");
  assert.equal(doesRouteCapturePath("/api/intelligence"), false, "route must NOT capture /api/intelligence");
  assert.equal(doesRouteCapturePath("/api/mcp"), false, "route must NOT capture /api/mcp");
  assert.equal(doesRouteCapturePath("/api/market-mcp"), false, "route must NOT capture /api/market-mcp");
  assert.equal(doesRouteCapturePath("/api/pulse"), false, "route must NOT capture /api/pulse");
  assert.equal(doesRouteCapturePath("/api/domain-ledger/research"), false, "route must NOT capture /api/domain-ledger/*");
  assert.equal(doesRouteCapturePath("/"), false, "route must NOT capture /");
  // Host mismatch must not capture.
  assert.equal(doesRouteCapturePath("/api/intelligence-mcp", "other.example.com"), false, "route must not capture on wrong host");

  // 7. Protected-path invariants: none of the protected paths are captured.
  for (const protectedPath of INTELLIGENCE_MCP_PROTECTED_PATHS) {
    assert.equal(
      doesRouteCapturePath(protectedPath), false,
      "routes must NOT capture protected path " + protectedPath
    );
  }
  for (const protectedPath of INTELLIGENCE_MCP_PROTECTED_PATHS) {
    assert.equal(isProtectedPath(protectedPath), true, "isProtectedPath must flag " + protectedPath);
  }
  assert.equal(isProtectedPath(INTELLIGENCE_MCP_PATH), false, "Intelligence MCP path must not be protected");

  // 8. Mutations are rejected by validateRouteConfig.
  assert.equal(validateRouteConfig({ workerName: "wrong" }).valid, false, "wrong workerName rejected");
  assert.equal(validateRouteConfig({ exactPattern: INTELLIGENCE_MCP_HOST + INTELLIGENCE_MCP_PATH + "*" }).valid, false, "exact pattern with wildcard rejected");
  assert.equal(validateRouteConfig({ wildcardPattern: INTELLIGENCE_MCP_HOST + INTELLIGENCE_MCP_PATH + "*" }).valid, false, "wildcard without slash rejected (would capture -other)");
  assert.equal(validateRouteConfig({ endpoint: "https://example.com/x" }).valid, false, "wrong endpoint rejected");
  assert.equal(validateRouteConfig({ zoneName: "example.com" }).valid, false, "wrong zone rejected");
  assert.equal(validateRouteConfig({ patterns: [INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT] }).valid, false, "missing wildcard route rejected");

  console.log(
    "Intelligence MCP route-config test passed: real Cloudflare Route semantics verified for two-route design " +
    "(exact " + INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT + " + wildcard " + INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD + "); " +
    "exact path + nested paths captured, /api/intelligence-mcp-other and all " + INTELLIGENCE_MCP_PROTECTED_PATHS.length +
    " protected paths NOT captured; single-pattern designs proven insufficient."
  );
} catch (error) {
  console.error("Intelligence MCP route-config test failed:", error.message);
  process.exitCode = 1;
}
