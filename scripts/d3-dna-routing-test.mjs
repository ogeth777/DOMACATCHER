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
//   2. /api/market-mcp* is matched by a more-specific D3 edge route than
//      the existing /api/market* Market Worker route. The more-specific
//      route still targets the same D3 edge Worker, which dispatches after
//      the policy decision to ORIGIN_MARKET.
//   3. Other /api/market* paths remain on the existing Market Worker;
//      /api/mcp and normal www paths use the general D3 edge route.
//   4. Intelligence exact/wildcard paths are more specific than the general
//      edge route and continue to run through their own D3 wrapper.
//   5. No protected/sibling path is captured by the Intelligence routes.
//   6. Worker names / hosts / route patterns in shared configs are intended.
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

  const {
    D3_DNA_WORKER_NAME,
    D3_DNA_ROUTE_PATTERN,
    D3_DNA_MARKET_ROUTE_PATTERN,
    D3_DNA_MARKET_ORIGIN_WORKER_NAME,
    D3_DNA_DISCOVERY_ORIGIN_WORKER_NAME,
    D3_DNA_NAV_ORIGIN_WORKER_NAME,
    D3_DNA_PULSE_ORIGIN_WORKER_NAME,
    isD3DnaMarketPath,
    isD3DnaPulsePath,
    isD3DnaDiscoveryPath,
    isD3DnaNavPath,
    isD3DnaDomainIntelPath,
    D3_DNA_HOST,
    D3_DNA_APEX_HOST
  } = d3Config;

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

  // === 2: Cloudflare route precedence for the separate Market MCP origin ===
  // Every explicit www route that previously bypassed the broad edge is now
  // expected to point to D3. The edge preserves each original Worker through
  // a dedicated service binding after the policy decision.
  const existingMarketRoute = D3_DNA_HOST + "/api/market*";
  const routes = [
    { pattern: D3_DNA_ROUTE_PATTERN, script: D3_DNA_WORKER_NAME, label: "D3 site edge" },
    { pattern: existingMarketRoute, script: D3_DNA_WORKER_NAME, label: "D3 Market REST edge" },
    { pattern: D3_DNA_MARKET_ROUTE_PATTERN, script: D3_DNA_WORKER_NAME, label: "D3 Market MCP edge" },
    { pattern: D3_DNA_HOST + "/", script: D3_DNA_WORKER_NAME, label: "D3 homepage edge" },
    { pattern: D3_DNA_HOST + "/theme.js", script: D3_DNA_WORKER_NAME, label: "D3 navigation asset edge" },
    { pattern: D3_DNA_HOST + "/agents*", script: D3_DNA_WORKER_NAME, label: "D3 Agent Hub edge" },
    { pattern: D3_DNA_HOST + "/llms.txt", script: D3_DNA_WORKER_NAME, label: "D3 llms edge" },
    { pattern: D3_DNA_HOST + "/agent-sitemap.xml", script: D3_DNA_WORKER_NAME, label: "D3 agent sitemap edge" },
    { pattern: D3_DNA_HOST + "/.well-known/agentroot.json", script: D3_DNA_WORKER_NAME, label: "D3 AgentRoot edge" },
    { pattern: D3_DNA_HOST + "/.well-known/ai-catalog.json", script: D3_DNA_WORKER_NAME, label: "D3 AI Catalog edge" },
    { pattern: D3_DNA_HOST + "/.well-known/mcp/market-server-card.json", script: D3_DNA_WORKER_NAME, label: "D3 MCP discovery edge" },
    { pattern: D3_DNA_HOST + "/api/pulse*", script: D3_DNA_WORKER_NAME, label: "D3 Market Pulse edge" },
    { pattern: INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT, script: INTELLIGENCE_MCP_WORKER_NAME, label: "Intelligence exact" },
    { pattern: INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD, script: INTELLIGENCE_MCP_WORKER_NAME, label: "Intelligence wildcard" }
  ];
  const literalPrefixLength = (pattern) => {
    const pathPattern = pattern.slice(pattern.indexOf("/"));
    return pathPattern.endsWith("*") ? pathPattern.length - 1 : pathPattern.length;
  };
  const resolveMostSpecific = (pathname) => routes
    .filter((route) => route.pattern.startsWith(D3_DNA_HOST + "/") && routePatternCapturesPath(route.pattern, pathname))
    .sort((a, b) => literalPrefixLength(a.pattern) - literalPrefixLength(b.pattern))
    .at(-1);

  assert.ok(
    literalPrefixLength(D3_DNA_MARKET_ROUTE_PATTERN) > literalPrefixLength(existingMarketRoute),
    "D3 Market MCP route must have a longer literal prefix than the broad api/market* route"
  );
  for (const path of ["/api/market-mcp", "/api/market-mcp-tools", "/api/market-mcp-health", "/api/market-mcp/nested"]) {
    assert.equal(edgeCaptures(path), true, path + " must also match the general D3 edge route");
    const winner = resolveMostSpecific(path);
    assert.ok(winner, path + " must have a matching route");
    assert.equal(winner.pattern, D3_DNA_MARKET_ROUTE_PATTERN, path + " must resolve to the dedicated Market MCP D3 route");
    assert.equal(winner.script, D3_DNA_WORKER_NAME, path + " must enter the D3 edge Worker exactly once");
    results.push(path + " → most-specific Market MCP route → D3 edge → ORIGIN_MARKET (" + D3_DNA_MARKET_ORIGIN_WORKER_NAME + ")");
  }

  // Ordinary Market REST endpoints now enter D3 too, then dispatch to the
  // original Market Worker only after the policy decision.
  for (const path of ["/api/market/domains", "/api/market/tokens", "/api/market/listings"]) {
    const winner = resolveMostSpecific(path);
    assert.equal(winner?.pattern, existingMarketRoute, path + " must resolve to the broad D3 Market route");
    assert.equal(winner?.script, D3_DNA_WORKER_NAME, path + " must enter the D3 edge");
    assert.equal(isD3DnaMarketPath(path), true, path + " must dispatch to ORIGIN_MARKET");
    results.push(path + " → D3 edge → ORIGIN_MARKET (" + D3_DNA_MARKET_ORIGIN_WORKER_NAME + ")");
  }

  const preservedOrigins = [
    ["/agents.html", D3_DNA_DISCOVERY_ORIGIN_WORKER_NAME, isD3DnaDiscoveryPath],
    ["/llms.txt", D3_DNA_DISCOVERY_ORIGIN_WORKER_NAME, isD3DnaDiscoveryPath],
    ["/agent-sitemap.xml", D3_DNA_DISCOVERY_ORIGIN_WORKER_NAME, isD3DnaDiscoveryPath],
    ["/.well-known/agentroot.json", D3_DNA_DISCOVERY_ORIGIN_WORKER_NAME, isD3DnaDiscoveryPath],
    ["/.well-known/ai-catalog.json", D3_DNA_DISCOVERY_ORIGIN_WORKER_NAME, isD3DnaDiscoveryPath],
    ["/", D3_DNA_NAV_ORIGIN_WORKER_NAME, isD3DnaNavPath],
    ["/theme.js", D3_DNA_NAV_ORIGIN_WORKER_NAME, isD3DnaNavPath],
    ["/api/pulse", D3_DNA_PULSE_ORIGIN_WORKER_NAME, isD3DnaPulsePath]
  ];
  for (const [path, origin, dispatch] of preservedOrigins) {
    const winner = resolveMostSpecific(path);
    assert.equal(winner?.script, D3_DNA_WORKER_NAME, path + " must be protected by D3");
    assert.equal(dispatch(path), true, path + " must dispatch to " + origin);
    results.push(path + " → D3 edge → " + origin);
  }

  // The domain-intel snapshot path stays on the broad edge route but is
  // answered locally after the policy decision (repo-built handler), so a
  // partial RDAP failure cannot become a whole-endpoint 502 via the legacy
  // origin bundle. Exact path only; siblings keep normal origin routing.
  assert.equal(isD3DnaDomainIntelPath("/api/domain-intel"), true, "/api/domain-intel must be served locally after the D3 decision");
  assert.equal(isD3DnaDomainIntelPath("/api/domain-intel-other"), false, "sibling /api/domain-intel-other must not be served locally");
  assert.equal(isD3DnaDomainIntelPath("/api/domain-security"), false, "/api/domain-security must keep its origin routing");
  assert.equal(edgeCaptures("/api/domain-intel"), true, "/api/domain-intel must enter through the general D3 edge route");
  results.push("/api/domain-intel → D3 edge → locally served DNS/RDAP snapshot after policy (no ORIGIN dispatch)");

  // Other site traffic uses the broad D3 edge route, while Intelligence is
  // separately wrapped and its more-specific exact/wildcard routes take priority.
  const edgePaths = [
    "/api/mcp",
    "/api/domain-catalog",
    "/api/intelligence-mcp-other",
    "/game.js",
    "/knowledge/mcp-architecture.html"
  ];
  for (const path of edgePaths) {
    assert.equal(intelCaptures(path), false, path + " must NOT be captured by Intelligence routes");
    const winner = resolveMostSpecific(path);
    assert.equal(winner?.pattern, D3_DNA_ROUTE_PATTERN, path + " must resolve to the general D3 edge route");
    results.push(path + " → general D3 DNA edge Worker — exactly one DNA check");
  }

  // Apex has its own explicit edge route as well; the more-specific legacy
  // Worker routes are re-homed behind D3 and dispatched to their original origins.
  const apexRoutes = [
    { pattern: "crytoedge.xyz/", script: D3_DNA_WORKER_NAME },
    { pattern: "crytoedge.xyz/agents*", script: D3_DNA_WORKER_NAME },
    { pattern: "crytoedge.xyz/api/market*", script: D3_DNA_WORKER_NAME },
    { pattern: "crytoedge.xyz/market*", script: D3_DNA_WORKER_NAME },
    { pattern: "crytoedge.xyz/api/pulse*", script: D3_DNA_WORKER_NAME },
    { pattern: "crytoedge.xyz/market-agent.json", script: D3_DNA_WORKER_NAME },
    { pattern: "crytoedge.xyz/market-server.json", script: D3_DNA_WORKER_NAME },
    { pattern: "crytoedge.xyz/market-skill.md", script: D3_DNA_WORKER_NAME },
    { pattern: "crytoedge.xyz/agent-sitemap.xml", script: D3_DNA_WORKER_NAME },
    { pattern: "crytoedge.xyz/llms.txt", script: D3_DNA_WORKER_NAME },
    { pattern: "crytoedge.xyz/theme.js", script: D3_DNA_WORKER_NAME },
    { pattern: "crytoedge.xyz/.well-known/agentroot.json", script: D3_DNA_WORKER_NAME },
    { pattern: "crytoedge.xyz/.well-known/ai-catalog.json", script: D3_DNA_WORKER_NAME },
    { pattern: "crytoedge.xyz/.well-known/mcp/market-server-card.json", script: D3_DNA_WORKER_NAME }
  ];
  const resolveApex = (pathname) => apexRoutes
    .filter((route) => routePatternCapturesPath(route.pattern, pathname))
    .sort((a, b) => literalPrefixLength(a.pattern) - literalPrefixLength(b.pattern))
    .at(-1);
  for (const path of ["/", "/agents.html", "/market", "/market-agent.json", "/api/market/domains", "/api/pulse"]) {
    assert.equal(resolveApex(path)?.script, D3_DNA_WORKER_NAME, path + " on apex must enter D3");
    results.push("crytoedge.xyz" + path + " → D3 edge");
  }
  assert.equal(isD3DnaMarketPath("/market", D3_DNA_APEX_HOST), true, "apex /market must preserve its Market Worker origin");
  assert.equal(isD3DnaMarketPath("/api/market/domains", D3_DNA_APEX_HOST), true, "apex Market REST must preserve its Market Worker origin");
  assert.equal(isD3DnaDiscoveryPath("/market-agent.json"), false, "market-agent manifest must use the current static main-origin asset");
  assert.equal(isD3DnaMarketPath("/market-agent.json", D3_DNA_APEX_HOST), false, "apex market-agent manifest must not be sent to the legacy Market Worker");
  assert.equal(isD3DnaNavPath("/"), true, "apex homepage must preserve navigation origin");
  assert.equal(isD3DnaPulsePath("/api/pulse"), true, "apex Market Pulse must preserve pulse origin");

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
  assert.equal(D3_DNA_MARKET_ROUTE_PATTERN, "www.crytoedge.xyz/api/market-mcp*");
  assert.equal(D3_DNA_MARKET_ORIGIN_WORKER_NAME, "crytoedge-doma-market");
  assert.equal(D3_DNA_DISCOVERY_ORIGIN_WORKER_NAME, "crytoedge-agent-discovery");
  assert.equal(D3_DNA_NAV_ORIGIN_WORKER_NAME, "crytoedge-market-nav");
  assert.equal(D3_DNA_PULSE_ORIGIN_WORKER_NAME, "crytoedge-market-pulse");
  results.push("Worker names and www edge + apex override route patterns match the deployment contract");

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
