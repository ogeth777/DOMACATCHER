import assert from "node:assert/strict";

// Validates the Cloudflare Worker Route configuration that exposes the
// Intelligence MCP at https://www.crytoedge.xyz/api/intelligence-mcp.
//
// This is a pure-config test (no Cloudflare API calls): it proves the route
// pattern is correct, narrow, and never captures a protected production path.
// The deploy script (scripts/deploy-intelligence-mcp-worker.mjs) uses the same
// shared config (workers/intelligence-mcp/route-config.js), so this test is
// the contract that the deployment must satisfy.

import {
  INTELLIGENCE_MCP_WORKER_NAME,
  INTELLIGENCE_MCP_HOST,
  INTELLIGENCE_MCP_PATH,
  INTELLIGENCE_MCP_ENDPOINT,
  INTELLIGENCE_MCP_ROUTE_PATTERN,
  INTELLIGENCE_MCP_ZONE_NAME,
  INTELLIGENCE_MCP_COMPAT_FLAG,
  INTELLIGENCE_MCP_PROTECTED_PATHS,
  doesRouteCapturePath,
  isProtectedPath,
  validateRouteConfig
} from "../workers/intelligence-mcp/route-config.js";

try {
  // 1. Constants are well-formed.
  assert.equal(INTELLIGENCE_MCP_WORKER_NAME, "domacatcher-intelligence-mcp", "Worker name must be domacatcher-intelligence-mcp");
  assert.equal(INTELLIGENCE_MCP_HOST, "www.crytoedge.xyz", "Host must be www.crytoedge.xyz");
  assert.equal(INTELLIGENCE_MCP_PATH, "/api/intelligence-mcp", "Path must be /api/intelligence-mcp");
  assert.equal(INTELLIGENCE_MCP_ENDPOINT, "https://www.crytoedge.xyz/api/intelligence-mcp", "Endpoint must be the canonical URL");
  assert.equal(INTELLIGENCE_MCP_ROUTE_PATTERN, "www.crytoedge.xyz/api/intelligence-mcp/*", "Route pattern must be host/path/*");
  assert.equal(INTELLIGENCE_MCP_ZONE_NAME, "crytoedge.xyz", "Zone must be crytoedge.xyz");
  assert.equal(INTELLIGENCE_MCP_COMPAT_FLAG, "nodejs_compat", "Compatibility flag must be nodejs_compat");

  // 2. validateRouteConfig() passes for the default config.
  const result = validateRouteConfig();
  assert.equal(result.valid, true, "Default route config must be valid: " + result.errors.join("; "));

  // 3. The route captures its own path and sub-paths, but NOT siblings.
  assert.equal(doesRouteCapturePath("/api/intelligence-mcp"), true, "route must capture /api/intelligence-mcp");
  assert.equal(doesRouteCapturePath("/api/intelligence-mcp/"), true, "route must capture /api/intelligence-mcp/");
  assert.equal(doesRouteCapturePath("/api/intelligence-mcp/anything"), true, "route must capture sub-paths");
  assert.equal(doesRouteCapturePath("/api/intelligence-mcp-other"), false, "route must NOT capture /api/intelligence-mcp-other");
  assert.equal(doesRouteCapturePath("/api/intelligence"), false, "route must NOT capture /api/intelligence");
  assert.equal(doesRouteCapturePath("/api/mcp"), false, "route must NOT capture /api/mcp");
  assert.equal(doesRouteCapturePath("/api/market-mcp"), false, "route must NOT capture /api/market-mcp");
  assert.equal(doesRouteCapturePath("/api/pulse"), false, "route must NOT capture /api/pulse");
  assert.equal(doesRouteCapturePath("/api/domain-ledger/research"), false, "route must NOT capture /api/domain-ledger/*");
  assert.equal(doesRouteCapturePath("/"), false, "route must NOT capture /");

  // 4. Protected-path invariants: none of the protected paths are captured.
  for (const protectedPath of INTELLIGENCE_MCP_PROTECTED_PATHS) {
    if (protectedPath === INTELLIGENCE_MCP_PATH) continue;
    assert.equal(
      doesRouteCapturePath(protectedPath), false,
      "route must NOT capture protected path " + protectedPath
    );
  }
  // isProtectedPath recognizes the protected set.
  for (const protectedPath of INTELLIGENCE_MCP_PROTECTED_PATHS) {
    assert.equal(isProtectedPath(protectedPath), true, "isProtectedPath must flag " + protectedPath);
  }
  assert.equal(isProtectedPath(INTELLIGENCE_MCP_PATH), false, "Intelligence MCP path must not be protected");

  // 5. Mutations are rejected by validateRouteConfig.
  assert.equal(validateRouteConfig({ workerName: "wrong" }).valid, false, "wrong workerName rejected");
  assert.equal(validateRouteConfig({ pattern: "www.crytoedge.xyz/*" }).valid, false, "overly broad pattern rejected");
  assert.equal(validateRouteConfig({ pattern: "www.crytoedge.xyz/api/intelligence*" }).valid, false, "mid-pattern wildcard rejected");
  assert.equal(validateRouteConfig({ endpoint: "https://example.com/x" }).valid, false, "wrong endpoint rejected");
  assert.equal(validateRouteConfig({ zoneName: "example.com" }).valid, false, "wrong zone rejected");

  console.log(
    "Intelligence MCP route-config test passed: pattern " + INTELLIGENCE_MCP_ROUTE_PATTERN +
    " is narrow and correct, captures only /api/intelligence-mcp(+sub-paths), never captures any of the " +
    INTELLIGENCE_MCP_PROTECTED_PATHS.length + " protected production paths, and all mutations are rejected."
  );
} catch (error) {
  console.error("Intelligence MCP route-config test failed:", error.message);
  process.exitCode = 1;
}
