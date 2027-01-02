#!/usr/bin/env node
// Read-only Cloudflare route audit for the D3 DNA + Intelligence MCP routing.
//
// This script ONLY READS Cloudflare zone Worker routes via the Cloudflare API
// (GET /zones/{id}/workers/routes). It NEVER creates, updates or deletes any
// route, binding, secret or DNS record.
//
// It verifies:
//   1. The exact live route patterns and Worker targets for both www and apex.
//   2. A global apex wildcard (crytoedge.xyz/*) so every apex URL is checked by DNA,
//      plus the independently wrapped MCP routes (exact + wildcard).
//   3. Every more-specific www/apex route, to detect overrides that would
//      silently bypass the broad D3 edge route.
//   3. No Intelligence route captures a sibling path (/api/intelligence-mcp-other)
//      or any protected path, using the same local route-semantics logic as the
//      config.
//
// If the credentials needed for a zones read (CLOUDFLARE_API_TOKEN +
// CLOUDFLARE_ZONE_ID) are unavailable, the script reports NOT VERIFIED and
// exits 0 — absence of credentials is an environment condition, not a routing
// defect. A live www or apex mismatch IS a defect and exits 1.
//
// This is a MANUAL / CI-safe audit tool. It is safe to run in any environment:
// with creds it audits live routes; without creds it reports NOT VERIFIED.
// auditReport() is exported (pure) so tests can verify the coverage logic
// against fixture route sets without any network.

import { pathToFileURL } from "node:url";

import {
  D3_DNA_WORKER_NAME,
  D3_DNA_ROUTE_PATTERN,
  D3_DNA_MARKET_ROUTE_PATTERN,
  D3_DNA_HOST,
  D3_DNA_APEX_HOST
} from "../workers/d3-dna/config.js";

import {
  INTELLIGENCE_MCP_WORKER_NAME,
  INTELLIGENCE_MCP_ROUTE_PATTERNS,
  INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT,
  INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD,
  INTELLIGENCE_MCP_PATH,
  routePatternCapturesPath,
  INTELLIGENCE_MCP_PROTECTED_PATHS
} from "../workers/intelligence-mcp/route-config.js";

import {
  MAIN_MCP_WORKER_NAME,
  MAIN_MCP_ROUTE_PATTERNS,
  MAIN_MCP_ROUTE_PATTERN_EXACT,
  MAIN_MCP_ROUTE_PATTERN_WILDCARD,
  MAIN_MCP_PATH
} from "../workers/main-mcp/route-config.js";

export const APEX_HOST = D3_DNA_APEX_HOST;

// A zones Worker-routes read needs only the API token and the zone ID
// (the account ID is used by account-scoped Worker APIs, not by this read).
export function hasCredentials(env = process.env) {
  return Boolean(env?.CLOUDFLARE_API_TOKEN && env?.CLOUDFLARE_ZONE_ID);
}

export async function fetchRoutes(env = process.env) {
  if (!hasCredentials(env)) {
    return null;
  }
  const response = await fetch(
    "https://api.cloudflare.com/client/v4/zones/" + env.CLOUDFLARE_ZONE_ID + "/workers/routes",
    {
      method: "GET",
      headers: { Authorization: "Bearer " + env.CLOUDFLARE_API_TOKEN },
      signal: AbortSignal.timeout(30000)
    }
  );
  const raw = await response.text();
  let payload;
  try { payload = raw ? JSON.parse(raw) : {}; }
  catch { throw new Error("Cloudflare returned non-JSON from Worker routes: " + raw.slice(0, 600)); }
  if (!response.ok || payload.success === false) {
    throw new Error("Cloudflare Worker routes query failed (" + response.status + "): " +
      JSON.stringify(payload.errors || payload).slice(0, 1800));
  }
  return Array.isArray(payload.result) ? payload.result : [];
}

function findRoute(routes, pattern) {
  return routes.find((route) => route.pattern === pattern);
}

function marketMcpOverrideFinding(routes, errors) {
  const protectedPrefix = D3_DNA_HOST + "/api/market-mcp";
  const overrides = (routes || []).filter((route) =>
    typeof route.pattern === "string" &&
    route.pattern.startsWith(protectedPrefix) &&
    route.pattern !== D3_DNA_MARKET_ROUTE_PATTERN
  );
  const unsafe = overrides.filter((route) => route.script !== D3_DNA_WORKER_NAME);
  for (const route of unsafe) {
    errors.push("More-specific Market MCP route " + route.pattern + " points to " +
      route.script + ", bypassing the required D3 DNA Worker " + D3_DNA_WORKER_NAME);
  }
  return {
    status: unsafe.length ? "MISMATCH" : "VERIFIED",
    overrides: overrides.map((route) => ({ pattern: route.pattern, script: route.script,
      status: route.script === D3_DNA_WORKER_NAME ? "VERIFIED" : "MISMATCH" }))
  };
}
function routeFinding(routes, name, pattern, expectedScript, errors) {
  const route = findRoute(routes, pattern);
  if (route) {
    const ok = route.script === expectedScript;
    const finding = {
      name,
      pattern,
      script: route.script,
      expectedScript,
      status: ok ? "VERIFIED" : "MISMATCH"
    };
    if (!ok) {
      errors.push(name + " " + pattern + " points to " + route.script + ", expected " + expectedScript);
    }
    return finding;
  }
  errors.push(name + " " + pattern + " is MISSING from the live zone");
  return {
    name,
    pattern,
    script: null,
    expectedScript,
    status: "MISSING"
  };
}

// Pure coverage audit over a route list ({pattern, script} entries).
// `findings`/`errors` preserve the historical flat report; `coverage` adds
// the structured www/apex matrix (apex dnaCoverage is honest: VERIFIED only
// when an apex edge route actually points at the DNA Worker).
export function auditReport(routes) {
  const findings = [];
  const errors = [];
  const list = Array.isArray(routes) ? routes : [];

  // --- www coverage: D3 DNA edge; Intelligence MCP routes are optional while staged ---
  const edgeFinding = routeFinding(list, "D3 DNA edge route", D3_DNA_ROUTE_PATTERN, D3_DNA_WORKER_NAME, errors);
  const marketFinding = routeFinding(list, "D3 DNA Market MCP route", D3_DNA_MARKET_ROUTE_PATTERN, D3_DNA_WORKER_NAME, errors);
  const apexEdgePattern = APEX_HOST + "/*";
  const apexEdgeFinding = routeFinding(list, "D3 DNA apex wildcard route", apexEdgePattern, D3_DNA_WORKER_NAME, errors);
  const marketOverrides = marketMcpOverrideFinding(list, errors);
  // Cloudflare route matching includes the query string. Keep wildcard suffixes
  // on these public Market resources so cache-busted production checks do not
  // fall through to the broader /market* handler.
  const marketStaticFindings = [
    routeFinding(list, "Doma Market static assets", "www.crytoedge.xyz/market*", D3_DNA_WORKER_NAME, errors),
    routeFinding(list, "Doma Market Skill asset", "www.crytoedge.xyz/market-skill.md*", D3_DNA_WORKER_NAME, errors),
    routeFinding(list, "Doma Market agent manifest", "www.crytoedge.xyz/market-agent.json*", D3_DNA_WORKER_NAME, errors),
    routeFinding(list, "Doma Market server manifest", "www.crytoedge.xyz/market-server.json*", D3_DNA_WORKER_NAME, errors)
  ];
  const intelligenceErrors = [];
  const exactFinding = routeFinding(list, "Intelligence MCP exact route", INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT, INTELLIGENCE_MCP_WORKER_NAME, intelligenceErrors);
  const wildcardFinding = routeFinding(list, "Intelligence MCP wildcard route", INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD, INTELLIGENCE_MCP_WORKER_NAME, intelligenceErrors);
  const intelligenceExactPresent = Boolean(findRoute(list, INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT));
  const intelligenceWildcardPresent = Boolean(findRoute(list, INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD));
  let intelligenceStatus;
  if (!intelligenceExactPresent && !intelligenceWildcardPresent) {
    // The public Intelligence MCP is deliberately staged pending D3 policy
    // review. Absence of both routes is expected; a partial route pair is not.
    exactFinding.status = "STAGED_NOT_ROUTED";
    wildcardFinding.status = "STAGED_NOT_ROUTED";
    intelligenceStatus = "STAGED_NOT_ROUTED";
  } else {
    errors.push(...intelligenceErrors);
    intelligenceStatus = exactFinding.status === "VERIFIED" && wildcardFinding.status === "VERIFIED"
      ? "VERIFIED" : "PARTIAL_OR_MISMATCH";
  }
  // Main MCP routes (exact + wildcard) point to the separately D3-wrapped
  // `domacatcher-mcp` Worker, which applies withD3Edge() itself. Verify both
  // exist and point to the correct Worker; a partial pair is a defect.
  const mainMcpErrors = [];
  const mainExactFinding = routeFinding(list, "Main MCP exact route", MAIN_MCP_ROUTE_PATTERN_EXACT, MAIN_MCP_WORKER_NAME, mainMcpErrors);
  const mainWildcardFinding = routeFinding(list, "Main MCP wildcard route", MAIN_MCP_ROUTE_PATTERN_WILDCARD, MAIN_MCP_WORKER_NAME, mainMcpErrors);
  const mainExactPresent = Boolean(findRoute(list, MAIN_MCP_ROUTE_PATTERN_EXACT));
  const mainWildcardPresent = Boolean(findRoute(list, MAIN_MCP_ROUTE_PATTERN_WILDCARD));
  let mainMcpStatus;
  if (!mainExactPresent && !mainWildcardPresent) {
    // The main MCP is optional while staged; absence of both is expected.
    mainExactFinding.status = "STAGED_NOT_ROUTED";
    mainWildcardFinding.status = "STAGED_NOT_ROUTED";
    mainMcpStatus = "STAGED_NOT_ROUTED";
  } else {
    errors.push(...mainMcpErrors);
    mainMcpStatus = mainExactFinding.status === "VERIFIED" && mainWildcardFinding.status === "VERIFIED"
      ? "VERIFIED" : "PARTIAL_OR_MISMATCH";
  }
  // A broad www route does NOT protect a more-specific route whose script
  // points at another Worker. Audit every www and apex override. Apex is
  // intentionally protected only on its existing explicit routes so the
  // zone's canonical redirect for all other paths is not shadowed.
  const canonicalEdgePatterns = new Set([D3_DNA_ROUTE_PATTERN, D3_DNA_MARKET_ROUTE_PATTERN, APEX_HOST + "/*"]);
  const hostPrefixes = [D3_DNA_HOST + "/", APEX_HOST + "/"];
  const bypassingRoutes = list.filter((route) =>
    typeof route.pattern === "string" &&
    hostPrefixes.some((prefix) => route.pattern.startsWith(prefix)) &&
    !canonicalEdgePatterns.has(route.pattern) &&
    route.script !== D3_DNA_WORKER_NAME &&
    route.script !== INTELLIGENCE_MCP_WORKER_NAME &&
    route.script !== MAIN_MCP_WORKER_NAME
  );
  const wwwBypassingRoutes = bypassingRoutes.filter((route) => route.pattern.startsWith(D3_DNA_HOST + "/"));
  const apexBypassingRoutes = bypassingRoutes.filter((route) => route.pattern.startsWith(APEX_HOST + "/"));
  for (const route of bypassingRoutes) {
    errors.push("Specific route " + route.pattern + " points to " + route.script +
      ", bypassing D3 DNA. Preserve its origin behind the D3 edge service bindings.");
  }
  findings.push(edgeFinding, marketFinding, ...marketStaticFindings, exactFinding, wildcardFinding,
    mainExactFinding, mainWildcardFinding,
    ...bypassingRoutes.map((route) => ({
      name: "Unprotected specific route",
      pattern: route.pattern,
      script: route.script,
      expectedScript: D3_DNA_WORKER_NAME + " (or the separately D3-wrapped Intelligence/Main MCP Worker)",
      status: "BYPASSES_D3"
    })));

  // --- Apex coverage: global wildcard plus every more-specific Worker override ---
  const apexSpecificRoutes = list.filter((route) =>
    typeof route.pattern === "string" && route.pattern.startsWith(APEX_HOST + "/")
  );
  const apexDnaCoverage = apexEdgeFinding.status === "VERIFIED" && apexBypassingRoutes.length === 0
    ? "VERIFIED_ALL_PATHS"
    : (apexBypassingRoutes.length > 0 ? "NOT_COVERED" :
      (apexEdgeFinding.status === "MISMATCH" ? "MISMATCH" : "NOT_VERIFIED"));
  const apexNote = apexDnaCoverage === "VERIFIED_ALL_PATHS"
    ? APEX_HOST + "/* captures all apex paths, and " + apexSpecificRoutes.length + " more-specific overrides remain on the DNA edge."
    : (apexBypassingRoutes.length
      ? "One or more explicit apex routes bypass D3: " + apexBypassingRoutes.map((route) => route.pattern).join(", ")
      : "The apex wildcard is missing or points to the wrong Worker; not all apex paths are covered.");
  findings.push({
    name: "Apex (crytoedge.xyz) explicit-route coverage",
    pattern: apexSpecificRoutes.length ? apexSpecificRoutes.map((route) => route.pattern).join(", ") : "(none found)",
    script: apexBypassingRoutes.length ? "mixed" : (apexSpecificRoutes.length ? D3_DNA_WORKER_NAME : null),
    expectedScript: D3_DNA_WORKER_NAME + " for every existing explicit apex Worker route",
    status: apexDnaCoverage
  });

  // --- Local route-semantics sanity: no sibling / protected path captured ---
  for (const pattern of INTELLIGENCE_MCP_ROUTE_PATTERNS) {
    if (routePatternCapturesPath(pattern, INTELLIGENCE_MCP_PATH + "-other")) {
      errors.push("Configured route pattern " + pattern + " would capture sibling path " +
        INTELLIGENCE_MCP_PATH + "-other (local route-semantics check)");
    }
    for (const protectedPath of INTELLIGENCE_MCP_PROTECTED_PATHS) {
      if (routePatternCapturesPath(pattern, protectedPath)) {
        errors.push("Configured route pattern " + pattern + " would capture protected path " +
          protectedPath + " (local route-semantics check)");
      }
    }
  }

  const coverage = {
    www: {
      host: D3_DNA_HOST,
      edgeRoute: edgeFinding,
      marketMcpRoute: marketFinding,
      marketMcpOverrides: marketOverrides,
      marketStaticAssets: marketStaticFindings,
      bypassingRoutes: wwwBypassingRoutes.map((route) => ({ pattern: route.pattern, script: route.script })),
      intelligenceExact: exactFinding,
      intelligenceWildcard: wildcardFinding,
      intelligenceStatus,
      mainMcpExact: mainExactFinding,
      mainMcpWildcard: mainWildcardFinding,
      mainMcpStatus
    },
    apex: {
      host: APEX_HOST,
      edgeRoute: apexEdgeFinding,
      wildcardPattern: apexEdgePattern,
      routeCount: apexSpecificRoutes.length,
      bypassingRoutes: apexBypassingRoutes.map((route) => ({ pattern: route.pattern, script: route.script })),
      dnaCoverage: apexDnaCoverage,
      verified: apexDnaCoverage === "VERIFIED_ALL_PATHS",
      note: apexNote
    }
  };

  return { findings, errors, coverage };
}

async function main() {
  if (!hasCredentials()) {
    console.log(JSON.stringify({
      audit: "d3-dna-cloudflare-routes",
      verified: false,
      status: "NOT VERIFIED",
      reason: "Cloudflare credentials for a zones read (CLOUDFLARE_API_TOKEN, CLOUDFLARE_ZONE_ID) are not available. Live routes could not be audited.",
      host: D3_DNA_HOST,
      apexHost: APEX_HOST,
      routePatterns: {
        d3DnaEdge: D3_DNA_ROUTE_PATTERN,
        d3DnaMarketMcp: D3_DNA_MARKET_ROUTE_PATTERN,
        intelligenceExact: INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT,
        intelligenceWildcard: INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD,
        mainMcpExact: MAIN_MCP_ROUTE_PATTERN_EXACT,
        mainMcpWildcard: MAIN_MCP_ROUTE_PATTERN_WILDCARD
      },
      coverage: {
        www: { host: D3_DNA_HOST },
        apex: {
          host: APEX_HOST,
          edgeRoute: null,
          wildcardPattern: APEX_HOST + "/*",
          routeCount: null,
          dnaCoverage: "NOT_VERIFIED",
          verified: false,
          note: "No credentials — apex coverage was not queried and is NOT VERIFIED."
        }
      },
      note: "Run with CLOUDFLARE_API_TOKEN and CLOUDFLARE_ZONE_ID to audit live routes. This audit is read-only and performs no route, binding, secret or DNS mutation."
    }, null, 2));
    process.exitCode = 0;
    return;
  }

  // Guard: this audit must never issue a mutating method (GET only, above).
  const routes = await fetchRoutes();

  const { findings, errors, coverage } = auditReport(routes);

  console.log(JSON.stringify({
    audit: "d3-dna-cloudflare-routes",
    verified: errors.length === 0,
    status: errors.length === 0 ? "VERIFIED" : "FAILED",
    host: D3_DNA_HOST,
    apexHost: APEX_HOST,
    // The www wildcard and all existing explicit apex overrides must pass through D3.
    apexVerified: coverage.apex.verified,
    routePatterns: {
      d3DnaEdge: D3_DNA_ROUTE_PATTERN,
      d3DnaApex: APEX_HOST + "/*",
      d3DnaMarketMcp: D3_DNA_MARKET_ROUTE_PATTERN,
      intelligenceExact: INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT,
      intelligenceWildcard: INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD,
      mainMcpExact: MAIN_MCP_ROUTE_PATTERN_EXACT,
      mainMcpWildcard: MAIN_MCP_ROUTE_PATTERN_WILDCARD
    },
    findings,
    coverage,
    errors,
    note: "Read-only audit: GET /zones/{id}/workers/routes only. No route, binding, secret or DNS was created, updated or deleted."
  }, null, 2));

  if (errors.length > 0) {
    process.exitCode = 1;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
