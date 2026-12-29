// Cloudflare Worker Route configuration for the CrytoEdge Intelligence MCP.
//
// This is the SINGLE source of truth for how the separate
// `domacatcher-intelligence-mcp` Worker is exposed at
// https://www.crytoedge.xyz/api/intelligence-mcp.
//
// Architecture (do not change without updating the deploy script + tests):
//   The main `domacatcher-preview` Worker serves the DOMA CATCHER site and its
//   `/api/*` routes inline. It deliberately does NOT deploy the Intelligence
//   MCP runtime. The Intelligence MCP is a SEPARATE, stateless Worker.
//
//   To expose the Intelligence MCP at a path on the existing
//   `www.crytoedge.xyz` hostname WITHOUT modifying the main Worker's routes,
//   bindings or secrets, we use a Cloudflare **Worker Route**:
//
//       POST /zones/{zone_id}/workers/routes
//       { "pattern": "www.crytoedge.xyz/api/intelligence-mcp/*",
//         "script":  "domacatcher-intelligence-mcp" }
//
//   Cloudflare matches routes most-specific-first, so this route takes over
//   ONLY the `/api/intelligence-mcp` path prefix and everything below it.
//   Every other path (`/`, `/api/mcp`, `/api/market-mcp`, `/api/pulse`,
//   `/api/domain-ledger/*`, static assets, ...) continues to be served by the
//   main `domacatcher-preview` Worker unchanged. No main-Worker route,
//   binding or secret is touched.
//
//   This is a Route (not a Custom Domain): the Worker runs *in front of* the
//   existing origin on the shared hostname, so the existing proxied DNS record
//   for www.crytoedge.xyz already carries the traffic. No new DNS record, no
//   new certificate, no origin change.
//
// This module is pure data + pure functions. It has NO imports (no Node-only
// modules), so it can be imported by the Node deploy script, by tests, and
// would remain Worker-safe if ever bundled. It is NOT imported by worker.js,
// so it is not part of the runtime Worker bundle.

export const INTELLIGENCE_MCP_WORKER_NAME = "domacatcher-intelligence-mcp";

// The exact hostname + path the endpoint must be reachable at.
export const INTELLIGENCE_MCP_HOST = "www.crytoedge.xyz";
export const INTELLIGENCE_MCP_PATH = "/api/intelligence-mcp";
export const INTELLIGENCE_MCP_ENDPOINT =
  "https://" + INTELLIGENCE_MCP_HOST + INTELLIGENCE_MCP_PATH;

// Cloudflare Worker Route pattern. Cloudflare route patterns support only the
// trailing `*` wildcard (zero or more characters), are case-sensitive, and
// match most-specific-first. `www.crytoedge.xyz/api/intelligence-mcp/*` matches
// `/api/intelligence-mcp` and every sub-path, but NOT sibling paths like
// `/api/intelligence` or `/api/mcp`. This is the narrowest safe pattern that
// exposes the endpoint without capturing the main site.
export const INTELLIGENCE_MCP_ROUTE_PATTERN =
  INTELLIGENCE_MCP_HOST + INTELLIGENCE_MCP_PATH + "/*";

// The zone this route is created in. `crytoedge.xyz` owns `www.crytoedge.xyz`
// (proxied). The zone_id is the Cloudflare zone identifier; it is supplied at
// deploy time via CLOUDFLARE_ZONE_ID (with a documented default) so the same
// config works across accounts without hardcoding a real identifier here.
export const INTELLIGENCE_MCP_ZONE_NAME = "crytoedge.xyz";

// Compatibility flag required by the bundled Worker (external node:crypto /
// node:process imports). Mirrors scripts/build-intelligence-mcp-worker.mjs.
export const INTELLIGENCE_MCP_COMPAT_FLAG = "nodejs_compat";

// Routes that MUST NOT be captured by this route. The route pattern is narrow
// enough that none of these match, but these are documented as invariants so a
// future pattern change cannot silently steal a production path.
export const INTELLIGENCE_MCP_PROTECTED_PATHS = Object.freeze([
  "/api/mcp",
  "/api/market-mcp",
  "/api/pulse",
  "/api/pulse-report",
  "/api/pulse-history",
  "/api/domain-ledger/",
  "/"
]);

// Returns true if a given URL path would be captured by the Intelligence MCP
// route pattern. Used by the route test to prove the route is narrow.
//
// Cloudflare route matching (for the trailing-wildcard pattern
// `host/path/*`): the request host must equal `host`, and the request path
// must equal `path` or start with `path + "/"`. The trailing `*` matches zero
// or more characters, so `/api/intelligence-mcp` itself matches, and
// `/api/intelligence-mcp/anything` matches, but `/api/intelligence` or
// `/api/intelligence-mcp-other` do NOT (the pattern requires the `/api/
// intelligence-mcp` prefix followed by end-of-string or a slash).
export function doesRouteCapturePath(pathname) {
  const path = String(pathname || "");
  if (path === INTELLIGENCE_MCP_PATH) return true;
  if (path.startsWith(INTELLIGENCE_MCP_PATH + "/")) return true;
  return false;
}

// Returns true if a given URL path is one of the protected production paths
// that the Intelligence MCP route must NEVER capture. Directory-style entries
// (ending in /) also match their children; the root "/" matches only itself
// (not every path, which would be semantically meaningless).
export function isProtectedPath(pathname) {
  const path = String(pathname || "");
  return INTELLIGENCE_MCP_PROTECTED_PATHS.some((protectedPath) => {
    if (protectedPath === path) return true;
    if (protectedPath.endsWith("/") && protectedPath !== "/") return path.startsWith(protectedPath);
    return false;
  });
}

// Validate the route configuration. Returns { valid, errors[] }. Used by the
// deploy script (pre-flight) and the route test.
export function validateRouteConfig(config = {}) {
  const errors = [];
  const worker = config.workerName || INTELLIGENCE_MCP_WORKER_NAME;
  const pattern = config.pattern || INTELLIGENCE_MCP_ROUTE_PATTERN;
  const host = config.host || INTELLIGENCE_MCP_HOST;
  const path = config.path || INTELLIGENCE_MCP_PATH;
  const endpoint = config.endpoint || INTELLIGENCE_MCP_ENDPOINT;
  const zone = config.zoneName || INTELLIGENCE_MCP_ZONE_NAME;

  if (worker !== INTELLIGENCE_MCP_WORKER_NAME) {
    errors.push("workerName must be " + INTELLIGENCE_MCP_WORKER_NAME + ", got " + worker);
  }
  if (pattern !== host + path + "/*") {
    errors.push("pattern must be " + host + path + "/*, got " + pattern);
  }
  if (!pattern.endsWith("/*")) {
    errors.push("pattern must end with /* (trailing wildcard only)");
  }
  if (pattern.includes("*") && !pattern.endsWith("*")) {
    errors.push("pattern may contain * only as a trailing wildcard");
  }
  if (endpoint !== "https://" + host + path) {
    errors.push("endpoint must be https://" + host + path + ", got " + endpoint);
  }
  if (zone !== INTELLIGENCE_MCP_ZONE_NAME) {
    errors.push("zoneName must be " + INTELLIGENCE_MCP_ZONE_NAME + ", got " + zone);
  }

  // The route must capture its own endpoint but nothing protected.
  if (!doesRouteCapturePath(path)) {
    errors.push("route must capture its own path " + path);
  }
  for (const protectedPath of INTELLIGENCE_MCP_PROTECTED_PATHS) {
    if (protectedPath === path) continue;
    if (doesRouteCapturePath(protectedPath)) {
      errors.push("route must NOT capture protected path " + protectedPath);
    }
  }

  return { valid: errors.length === 0, errors };
}
