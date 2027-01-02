// D3 DNA edge Worker configuration — shared source of truth.
//
// This is the REAL D3 DNA integration (https://ai.d3.com), distinct from the
// internal DOMA analytics contract (DOMA_ANALYTICS_URL / X-Doma-MCP-Secret in
// workers/market-pulse/intelligence-analytics.js). DOMA analytics is internal
// telemetry; D3 DNA is the edge identity/policy middleware. They are separate
// and must not be conflated.

export const D3_DNA_WORKER_NAME = "domacatcher-d3-dna";

// The main site Worker that serves pages and the 18 Production MCP tools
// (/api/mcp, /api/market-mcp, /api/domain-catalog, ...). The standalone DNA
// edge Worker proxies pass-traffic to it via a Cloudflare service binding.
export const D3_DNA_ORIGIN_WORKER_NAME = "domacatcher-preview";

// Doma Market REST/MCP is served by its own Worker. The D3 edge Worker
// forwards /api/market* on both hosts and apex /market* pages to this origin
// after the policy decision; the canonical www /market page remains static.
export const D3_DNA_MARKET_ORIGIN_WORKER_NAME = "crytoedge-doma-market";
export const D3_DNA_DISCOVERY_ORIGIN_WORKER_NAME = "crytoedge-agent-discovery";
export const D3_DNA_NAV_ORIGIN_WORKER_NAME = "crytoedge-market-nav";
export const D3_DNA_PULSE_ORIGIN_WORKER_NAME = "crytoedge-market-pulse";

// The agent-feed Worker exposes aggregated D3 Verified request statistics at
// /d3-verified by calling the D3 Reporting API (/usage). It does NOT receive
// per-visit records from the D3 edge Worker — D3 Reporting API is the
// authoritative source for trust: verified metrics.
export const D3_DNA_AGENT_FEED_WORKER_NAME = "domacatcher-agent-feed";

// Zone that owns www.crytoedge.xyz. The DNA edge Worker is attached with a
// zone route (NOT a custom domain) so DNS records do not change.
export const D3_DNA_HOST = "www.crytoedge.xyz";
export const D3_DNA_ZONE_NAME = "crytoedge.xyz";

// Apex hostname. Existing explicit apex Worker routes are re-homed behind the
// D3 edge individually. Other apex paths keep the canonical redirect to www.
export const D3_DNA_APEX_HOST = "crytoedge.xyz";

// Route patterns that put the DNA edge Worker in front of both hostnames.
// Cloudflare matches routes most-specific-first, so the Intelligence MCP's own
// www routes still win for those paths; that Worker is wrapped with withD3Edge().
export const D3_DNA_ROUTE_PATTERN = D3_DNA_HOST + "/*";

// Dedicated Market MCP pattern retained for explicit coverage and query-safe
// matching; the broader /api/market* route is also migrated to the same edge.
export const D3_DNA_MARKET_ROUTE_PATTERN = D3_DNA_HOST + "/api/market-mcp*";

 
// The official adapter exposes its decision outcome on every response. A
// fail-open response means the decision call failed or exceeded this cutoff;
// the adapter still passes the request so the origin remains available.
export const D3_DNA_OUTCOME_HEADER = "x-d3-edge";
export const D3_DNA_FAIL_OPEN_OUTCOME = "fail-open";
export const D3_DNA_DISABLED_OUTCOME = "disabled";
export const D3_DNA_DEFAULT_TIMEOUT_MS = 5000;

export function d3DnaTimeoutMs(env = {}) {
  const configured = Number(env?.[D3_DNA_ENV.TIMEOUT_MS]);
  return Number.isFinite(configured) && configured > 0
    ? configured
    : D3_DNA_DEFAULT_TIMEOUT_MS;
}

// A counter is isolate-local (Cloudflare may restart or scale isolates). The
// structured console error is emitted once for EVERY fail-open/disabled
// response, so enabled Worker Logs can retain the individual events.
export function createD3DnaOutcomeObserver(workerName) {
  let failOpenCount = 0;
  let disabledCount = 0;
  return function observeD3DnaOutcome(request, response, env = {}, startedAt = Date.now()) {
    const outcome = response?.headers?.get(D3_DNA_OUTCOME_HEADER) || "unknown";
    if (outcome !== D3_DNA_FAIL_OPEN_OUTCOME && outcome !== D3_DNA_DISABLED_OUTCOME) {
      return response;
    }

    const isFailOpen = outcome === D3_DNA_FAIL_OPEN_OUTCOME;
    if (isFailOpen) failOpenCount += 1;
    else disabledCount += 1;

    const url = new URL(request.url);
    console.error(JSON.stringify({
      event: isFailOpen ? "d3_dna_fail_open" : "d3_dna_disabled",
      worker: workerName,
      outcome,
      isolateCount: isFailOpen ? failOpenCount : disabledCount,
      status: response.status,
      method: request.method,
      host: url.hostname,
      path: url.pathname,
      cfRay: request.headers.get("cf-ray") || null,
      timeoutMs: d3DnaTimeoutMs(env),
      elapsedMs: Math.max(0, Date.now() - startedAt),
      timestamp: new Date().toISOString()
    }));
    return response;
  };
}

export function isD3DnaMarketPath(pathname, hostname = "") {
  if (typeof pathname !== "string") return false;
  if (pathname.startsWith("/api/market")) return true;
  const staticMarketAssets = ["/market-agent.json", "/market-server.json", "/market-skill.md"];
  return hostname === D3_DNA_APEX_HOST && pathname.startsWith("/market") &&
    !staticMarketAssets.includes(pathname);
}

export function isD3DnaPulsePath(pathname) {
  return typeof pathname === "string" && pathname.startsWith("/api/pulse");
}

export function isD3DnaDiscoveryPath(pathname) {
  return typeof pathname === "string" && (
    pathname.startsWith("/agents") ||
    pathname === "/llms.txt" ||
    pathname === "/agent-sitemap.xml" ||
    pathname === "/.well-known/agentroot.json" ||
    pathname === "/.well-known/ai-catalog.json"
  );
}

export function isD3DnaNavPath(pathname) {
  return pathname === "/" || pathname === "/theme.js";
}

// The read-only DNS/RDAP snapshot REST path is answered locally by the edge
// Worker after the policy decision (see ./domain-intel.js) instead of being
// dispatched to ORIGIN: the legacy origin bundle is not built from this repo,
// so a repo-built local handler is the reliable path for the RDAP-isolation
// fix to reach production. Exact path only — siblings keep origin routing.
export function isD3DnaDomainIntelPath(pathname) {
  return pathname === "/api/domain-intel";
}

// Environment variable names read by @d3-inc/d3-dna-cloudflare-adapter.
// See https://ai.d3.com/docs/sdks/cloudflare#configuration-reference.
export const D3_DNA_ENV = Object.freeze({
  // The org API key (secret). Set ⇒ DNA is on, calling the default endpoint.
  API_KEY: "DNA_API_KEY",
  // "false" turns DNA off without removing the key.
  ENABLED: "DNA_ENABLED",
  // "open" (default): pass traffic when the policy call fails; "closed": block.
  FAIL_MODE: "DNA_FAIL_MODE",
  // Hot-path budget for the policy call, ms (default 5000).
  TIMEOUT_MS: "DNA_TIMEOUT_MS",
  // Budget for a request presenting a payment, ms (default 15000).
  PAYMENT_TIMEOUT_MS: "DNA_PAYMENT_TIMEOUT_MS",
  // Request headers kept back from DNA, comma-separated.
  EXCLUDE_HEADERS: "DNA_EXCLUDE_HEADERS",
  // Cookies kept back from DNA by name, comma-separated.
  EXCLUDE_COOKIES: "DNA_EXCLUDE_COOKIES",
  // Share of requests sent for a decision, as 1/n (default 1).
  SAMPLE_RATE: "DNA_SAMPLE_RATE"
});

// Safety guard: these headers/cookies are internal and must never be forwarded
// to D3 DNA. The analytics secret and test-client marker stay local.
export const D3_DNA_EXCLUDE_HEADERS = Object.freeze([
  "x-doma-mcp-secret",
  "x-doma-test-client",
  "cookie"
]);

// Cookie names that must never be forwarded to D3 DNA. The adapter parses the
// Cookie header into a separate cookies object; excluding the header alone
// (DNA_EXCLUDE_HEADERS "cookie") keeps the raw header out, but the parsed
// cookies object would still carry values. DNA_EXCLUDE_COOKIES drops them by name.
export const D3_DNA_EXCLUDE_COOKIES = Object.freeze([
  "session",
  "token",
  "doma_mcp_secret",
  "doma_test_client"
]);

export function d3DnaRequiredEnv() {
  return [D3_DNA_ENV.API_KEY];
}

export function d3DnaOptionalEnv() {
  return [
    D3_DNA_ENV.ENABLED,
    D3_DNA_ENV.FAIL_MODE,
    D3_DNA_ENV.TIMEOUT_MS,
    D3_DNA_ENV.PAYMENT_TIMEOUT_MS,
    D3_DNA_ENV.EXCLUDE_HEADERS,
    D3_DNA_ENV.EXCLUDE_COOKIES,
    D3_DNA_ENV.SAMPLE_RATE
  ];
}
