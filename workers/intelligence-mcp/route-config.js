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
//   bindings or secrets, we use Cloudflare **Worker Routes**:
//
//       POST /zones/{zone_id}/workers/routes
//       { "pattern": "www.crytoedge.xyz/api/intelligence-mcp",      "script": "domacatcher-intelligence-mcp" }
//       POST /zones/{zone_id}/workers/routes
//       { "pattern": "www.crytoedge.xyz/api/intelligence-mcp/*",    "script": "domacatcher-intelligence-mcp" }
//
//   TWO routes are required. Cloudflare route patterns support only a trailing
//   `*` wildcard, and the position of the slash before the `*` changes the
//   matching semantics (see routePatternCapturesPath below):
//
//     - `host/path`      (exact, no wildcard)  → matches ONLY the exact path.
//     - `host/path/*`    (slash before *)      → matches `path/` and everything
//                                                below, but NOT `path` itself.
//     - `host/path*`     (no slash before *)   → matches `path` and ALL suffixes
//                                                (`path`, `path2`, `path/readme.txt`).
//
//   No single pattern can satisfy all three requirements:
//     * `path/*` does NOT match the exact path without a trailing slash;
//     * `path*` WOULD match `/api/intelligence-mcp-other` (the `*` matches
//       `-other` as a suffix), which must NOT be captured.
//   Therefore we use an EXACT route (captures `/api/intelligence-mcp`) plus a
//   WILDCARD route (`path/*`, captures nested paths). Neither captures
//   `/api/intelligence-mcp-other` or any sibling API. Cloudflare matches routes
//   most-specific-first, so both routes target the same Worker and every other
//   path continues to be served by the main Worker unchanged.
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

// Cloudflare Worker Route patterns. TWO routes are required (see header):
//   - EXACT: captures the exact endpoint path with no trailing slash.
//   - WILDCARD (`path/*`): captures nested paths (`/api/intelligence-mcp/...`).
// Neither captures `/api/intelligence-mcp-other` (the wildcard requires the
// slash after `intelligence-mcp`, and the exact route matches only the exact
// path). Together they cover the endpoint and all sub-paths.
export const INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT =
  INTELLIGENCE_MCP_HOST + INTELLIGENCE_MCP_PATH;
export const INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD =
  INTELLIGENCE_MCP_HOST + INTELLIGENCE_MCP_PATH + "/*";

// All route patterns to create/ensure, in matching-priority order (most
// specific first). The deploy script creates/ensures every pattern here.
export const INTELLIGENCE_MCP_ROUTE_PATTERNS = Object.freeze([
  INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT,
  INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD
]);

// The zone these routes are created in. `crytoedge.xyz` owns
// `www.crytoedge.xyz` (proxied). The zone_id is the Cloudflare zone identifier;
// it is supplied at deploy time via CLOUDFLARE_ZONE_ID so the same config
// works across accounts without hardcoding a real identifier here.
export const INTELLIGENCE_MCP_ZONE_NAME = "crytoedge.xyz";

// Compatibility flag required by the bundled Worker (external node:crypto /
// node:process imports). Mirrors scripts/build-intelligence-mcp-worker.mjs.
export const INTELLIGENCE_MCP_COMPAT_FLAG = "nodejs_compat";

// Routes that MUST NOT be captured by the Intelligence MCP routes. The route
// patterns are narrow enough that none of these match, but these are documented
// as invariants so a future pattern change cannot silently steal a production
// path.
export const INTELLIGENCE_MCP_PROTECTED_PATHS = Object.freeze([
  "/api/mcp",
  "/api/market-mcp",
  "/api/pulse",
  "/api/pulse-report",
  "/api/pulse-history",
  "/api/domain-ledger/",
  "/"
]);

// --- Real Cloudflare Route pattern matching semantics ----------------------
//
// Implements the documented Cloudflare Worker Route matching rules:
//   - The only supported wildcard is the trailing `*`, matching zero or more
//     of any character. No infix wildcards, no query parameters.
//   - `host/path`     (exact, no wildcard)  → matches ONLY the exact path.
//   - `host/path/*`   (slash before *)      → matches `path/` and below, NOT
//                                             `path` without the trailing slash.
//   - `host/path*`    (no slash before *)   → matches `path` and all suffixes.
//   - Paths are case-sensitive. The most specific pattern wins.
//   - Matching considers the entire URL including query string; only a
//     trailing-wildcard pattern matches URLs with query parameters.
//
// This function models the PATH component. The deploy script and tests also
// verify the host matches INTELLIGENCE_MCP_HOST.
//
// Returns true if the route `pattern` would capture the given request pathname.
export function routePatternCapturesPath(pattern, pathname) {
  const pat = String(pattern || "");
  const path = String(pathname || "");

  // Extract the path portion of the pattern (everything after the first "/",
  // which separates host from path). A bare-host pattern (no path) matches
  // only the root.
  const firstSlash = pat.indexOf("/");
  if (firstSlash === -1) {
    // Pattern is just a host — matches only the root path.
    return path === "/" || path === "";
  }
  const patternPath = pat.slice(firstSlash); // e.g. "/api/intelligence-mcp/*"

  if (patternPath.endsWith("/*")) {
    // Slash before *: requires the trailing slash. Matches path/ and below,
    // but NOT the bare path without a trailing slash.
    const prefix = patternPath.slice(0, -1); // "/api/intelligence-mcp/"
    return path.startsWith(prefix);
  }
  if (patternPath.endsWith("*")) {
    // No slash before *: matches the bare path and ALL suffixes.
    const prefix = patternPath.slice(0, -1); // "/api/intelligence-mcp"
    return path.startsWith(prefix);
  }
  // Exact pattern (no wildcard): matches only the exact path.
  return path === patternPath;
}

// Returns true if the request URL (host + pathname) is captured by ANY of the
// Intelligence MCP route patterns. The host must match INTELLIGENCE_MCP_HOST.
export function doesRouteCapturePath(pathname, host = INTELLIGENCE_MCP_HOST) {
  const h = String(host || "");
  if (h !== INTELLIGENCE_MCP_HOST) return false;
  return INTELLIGENCE_MCP_ROUTE_PATTERNS.some((pattern) =>
    routePatternCapturesPath(pattern, pathname)
  );
}

// Returns true if a given URL path is one of the protected production paths
// that the Intelligence MCP routes must NEVER capture. Directory-style entries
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
  const host = config.host || INTELLIGENCE_MCP_HOST;
  const path = config.path || INTELLIGENCE_MCP_PATH;
  const endpoint = config.endpoint || INTELLIGENCE_MCP_ENDPOINT;
  const zone = config.zoneName || INTELLIGENCE_MCP_ZONE_NAME;
  const exactPattern = config.exactPattern || INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT;
  const wildcardPattern = config.wildcardPattern || INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD;
  const patterns = config.patterns || INTELLIGENCE_MCP_ROUTE_PATTERNS;

  if (worker !== INTELLIGENCE_MCP_WORKER_NAME) {
    errors.push("workerName must be " + INTELLIGENCE_MCP_WORKER_NAME + ", got " + worker);
  }
  if (exactPattern !== host + path) {
    errors.push("exactPattern must be " + host + path + ", got " + exactPattern);
  }
  if (wildcardPattern !== host + path + "/*") {
    errors.push("wildcardPattern must be " + host + path + "/*, got " + wildcardPattern);
  }
  if (exactPattern.includes("*")) {
    errors.push("exactPattern must not contain a wildcard");
  }
  if (!wildcardPattern.endsWith("/*")) {
    errors.push("wildcardPattern must end with /* (trailing wildcard only)");
  }
  if (wildcardPattern.includes("*") && !wildcardPattern.endsWith("*")) {
    errors.push("wildcardPattern may contain * only as a trailing wildcard");
  }
  if (endpoint !== "https://" + host + path) {
    errors.push("endpoint must be https://" + host + path + ", got " + endpoint);
  }
  if (zone !== INTELLIGENCE_MCP_ZONE_NAME) {
    errors.push("zoneName must be " + INTELLIGENCE_MCP_ZONE_NAME + ", got " + zone);
  }
  if (patterns.length !== 2 ||
      patterns[0] !== exactPattern ||
      patterns[1] !== wildcardPattern) {
    errors.push("patterns must be [exact, wildcard] in matching-priority order");
  }

  // The routes must capture their own endpoint (exact + nested) but nothing
  // protected, and must NOT capture sibling paths like -other.
  if (!doesRouteCapturePath(path)) {
    errors.push("routes must capture the exact endpoint path " + path);
  }
  if (!doesRouteCapturePath(path + "/")) {
    errors.push("routes must capture nested path " + path + "/");
  }
  if (!doesRouteCapturePath(path + "/nested/deep")) {
    errors.push("routes must capture deep nested paths");
  }
  // The -other sibling must NOT be captured by either route.
  if (doesRouteCapturePath(path + "-other")) {
    errors.push("routes must NOT capture " + path + "-other");
  }
  for (const protectedPath of INTELLIGENCE_MCP_PROTECTED_PATHS) {
    if (doesRouteCapturePath(protectedPath)) {
      errors.push("routes must NOT capture protected path " + protectedPath);
    }
  }

  return { valid: errors.length === 0, errors };
}
