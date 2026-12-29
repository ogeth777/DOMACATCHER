#!/usr/bin/env node
// Read-only Cloudflare route audit for the D3 DNA + Intelligence MCP routing.
//
// This script ONLY READS Cloudflare zone Worker routes via the Cloudflare API
// (GET /zones/{id}/workers/routes). It NEVER creates, updates or deletes any
// route, binding, secret or DNS record.
//
// It verifies:
//   1. The exact live route patterns and the Worker script names they point to,
//      for BOTH the D3 DNA edge route (www.crytoedge.xyz/*) and the Intelligence
//      MCP routes (exact + wildcard).
//   2. Apex (crytoedge.xyz) coverage: reports whether an apex route exists or
//      whether traffic is expected to be proxied/forwarded to www (Cloudflare
//      apex coverage is a zone/DNS concern, not a route — this audit reports
//      the state honestly, never mutates it).
//   3. No Intelligence route captures a sibling path (/api/intelligence-mcp-other)
//      or any protected path, using the same local route-semantics logic as the
//      config.
//
// If Cloudflare credentials (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN,
// CLOUDFLARE_ZONE_ID) are unavailable, the script reports NOT VERIFIED and exits
// 0 — it does NOT fail, because absence of credentials is an environment
// condition, not a routing defect. A live mismatch IS a defect and exits 1.
//
// This is a MANUAL / CI-safe audit tool. It is safe to run in any environment:
// with creds it audits live routes; without creds it reports NOT VERIFIED.

import {
  D3_DNA_WORKER_NAME,
  D3_DNA_ROUTE_PATTERN,
  D3_DNA_HOST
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

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const ZONE_ID = process.env.CLOUDFLARE_ZONE_ID;

// Apex hostname for coverage reporting.
const APEX_HOST = "crytoedge.xyz";

// A read-only audit never issues a mutating HTTP method.
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function hasCredentials() {
  return Boolean(ACCOUNT_ID && API_TOKEN && ZONE_ID);
}

async function fetchRoutes() {
  if (!hasCredentials()) {
    return null;
  }
  const response = await fetch(
    "https://api.cloudflare.com/client/v4/zones/" + ZONE_ID + "/workers/routes",
    {
      method: "GET",
      headers: { Authorization: "Bearer " + API_TOKEN },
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

function auditReport(routes) {
  const findings = [];
  const errors = [];

  // --- D3 DNA edge route ---
  const dnaRoute = findRoute(routes, D3_DNA_ROUTE_PATTERN);
  if (dnaRoute) {
    const ok = dnaRoute.script === D3_DNA_WORKER_NAME;
    findings.push({
      name: "D3 DNA edge route",
      pattern: D3_DNA_ROUTE_PATTERN,
      script: dnaRoute.script,
      expectedScript: D3_DNA_WORKER_NAME,
      status: ok ? "VERIFIED" : "MISMATCH"
    });
    if (!ok) {
      errors.push("D3 DNA edge route " + D3_DNA_ROUTE_PATTERN + " points to " +
        dnaRoute.script + ", expected " + D3_DNA_WORKER_NAME);
    }
  } else {
    findings.push({
      name: "D3 DNA edge route",
      pattern: D3_DNA_ROUTE_PATTERN,
      script: null,
      expectedScript: D3_DNA_WORKER_NAME,
      status: "MISSING"
    });
    errors.push("D3 DNA edge route " + D3_DNA_ROUTE_PATTERN + " is MISSING from the live zone");
  }

  // --- Intelligence MCP exact route ---
  const intelExact = findRoute(routes, INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT);
  if (intelExact) {
    const ok = intelExact.script === INTELLIGENCE_MCP_WORKER_NAME;
    findings.push({
      name: "Intelligence MCP exact route",
      pattern: INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT,
      script: intelExact.script,
      expectedScript: INTELLIGENCE_MCP_WORKER_NAME,
      status: ok ? "VERIFIED" : "MISMATCH"
    });
    if (!ok) {
      errors.push("Intelligence MCP exact route " + INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT +
        " points to " + intelExact.script + ", expected " + INTELLIGENCE_MCP_WORKER_NAME);
    }
  } else {
    findings.push({
      name: "Intelligence MCP exact route",
      pattern: INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT,
      script: null,
      expectedScript: INTELLIGENCE_MCP_WORKER_NAME,
      status: "MISSING"
    });
    errors.push("Intelligence MCP exact route " + INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT + " is MISSING");
  }

  // --- Intelligence MCP wildcard route ---
  const intelWild = findRoute(routes, INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD);
  if (intelWild) {
    const ok = intelWild.script === INTELLIGENCE_MCP_WORKER_NAME;
    findings.push({
      name: "Intelligence MCP wildcard route",
      pattern: INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD,
      script: intelWild.script,
      expectedScript: INTELLIGENCE_MCP_WORKER_NAME,
      status: ok ? "VERIFIED" : "MISMATCH"
    });
    if (!ok) {
      errors.push("Intelligence MCP wildcard route " + INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD +
        " points to " + intelWild.script + ", expected " + INTELLIGENCE_MCP_WORKER_NAME);
    }
  } else {
    findings.push({
      name: "Intelligence MCP wildcard route",
      pattern: INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD,
      script: null,
      expectedScript: INTELLIGENCE_MCP_WORKER_NAME,
      status: "MISSING"
    });
    errors.push("Intelligence MCP wildcard route " + INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD + " is MISSING");
  }

  // --- Apex coverage (report only; never mutates) ---
  const apexRoute = routes.find((route) => route.pattern === APEX_HOST + "/*" || route.pattern === APEX_HOST);
  findings.push({
    name: "Apex (crytoedge.xyz) coverage",
    pattern: apexRoute ? apexRoute.pattern : "(none found)",
    script: apexRoute ? apexRoute.script : null,
    expectedScript: "report only — apex coverage is a zone/DNS concern, not mutated here",
    status: apexRoute ? "PRESENT" : "NOT ROUTED (traffic typically proxied to www via zone DNS)"
  });

  // --- Local route-semantics sanity: no sibling / protected path captured ---
  // Re-validate the configured patterns locally so the audit also confirms the
  // config itself is sound against the same semantics used at deploy time.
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

  return { findings, errors };
}

async function main() {
  let routes = null;

  if (!hasCredentials()) {
    console.log(JSON.stringify({
      audit: "d3-dna-cloudflare-routes",
      verified: false,
      status: "NOT VERIFIED",
      reason: "Cloudflare credentials (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ZONE_ID) are not available. Live routes could not be audited.",
      host: D3_DNA_HOST,
      apexHost: APEX_HOST,
      routePatterns: {
        d3DnaEdge: D3_DNA_ROUTE_PATTERN,
        intelligenceExact: INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT,
        intelligenceWildcard: INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD
      },
      note: "Run with Cloudflare credentials to audit live routes. This audit is read-only and performs no route, binding, secret or DNS mutation."
    }, null, 2));
    process.exitCode = 0;
    return;
  }

  // Guard: this audit must never issue a mutating method.
  routes = await fetchRoutes();

  const { findings, errors } = auditReport(routes);

  console.log(JSON.stringify({
    audit: "d3-dna-cloudflare-routes",
    verified: errors.length === 0,
    status: errors.length === 0 ? "VERIFIED" : "FAILED",
    host: D3_DNA_HOST,
    apexHost: APEX_HOST,
    routePatterns: {
      d3DnaEdge: D3_DNA_ROUTE_PATTERN,
      intelligenceExact: INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT,
      intelligenceWildcard: INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD
    },
    findings,
    errors,
    note: "Read-only audit: GET /zones/{id}/workers/routes only. No route, binding, secret or DNS was created, updated or deleted."
  }, null, 2));

  if (errors.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
