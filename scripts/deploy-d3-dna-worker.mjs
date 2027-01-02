import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  D3_DNA_WORKER_NAME,
  D3_DNA_ORIGIN_WORKER_NAME,
  D3_DNA_MARKET_ORIGIN_WORKER_NAME,
  D3_DNA_DISCOVERY_ORIGIN_WORKER_NAME,
  D3_DNA_NAV_ORIGIN_WORKER_NAME,
  D3_DNA_PULSE_ORIGIN_WORKER_NAME,
  D3_DNA_MARKET_ROUTE_PATTERN,
  D3_DNA_APEX_HOST,
  D3_DNA_HOST,
  D3_DNA_ZONE_NAME,
  D3_DNA_ROUTE_PATTERN,
  D3_DNA_ENV,
  D3_DNA_EXCLUDE_HEADERS,
  D3_DNA_EXCLUDE_COOKIES
} from "../workers/d3-dna/config.js";
import { MAIN_MCP_WORKER_NAME } from "../workers/main-mcp/route-config.js";
import {
  planVersionBindings,
  missingBindingNames,
  findBinding,
  plainTextBindingValue,
  assertNoDnaApiKeyInEnv
} from "./cloudflare-bindings.mjs";

// Deploys the D3 DNA edge Worker (domacatcher-d3-dna) to Cloudflare.
//
// This is the REAL D3 DNA integration (https://ai.d3.com). The standalone DNA
// edge Worker is attached to the zone with a route www.crytoedge.xyz/* and
// proxies pass-traffic to domacatcher-preview via ORIGIN. A more-specific
// /api/market-mcp* route also points at this D3 Worker and forwards to the
// dedicated crytoedge-doma-market Worker via ORIGIN_MARKET. DNS does not change.
//
// THREE SEPARATE MODES — permissions are NOT combined:
//
//   1. validate (default, read-only):
//      Only GET calls to the Cloudflare API + local bundle validation.
//      No POST/PUT/DELETE. No Worker upload, no version, no deployment,
//      no service binding change, no route mutation.
//
//   2. deploy (APPLY_DEPLOY=1):
//      Uploads the Worker bundle, creates a version, switches the deployment
//      to 100% traffic, and writes ORIGIN + ORIGIN_MARKET service bindings.
//      Does NOT touch routes. This permission alone does NOT create or modify a route.
//
//   3. route mutation (APPLY_ROUTE=1):
//      Creates or updates www.crytoedge.xyz/*, crytoedge.xyz/*, and the
//      more-specific www.crytoedge.xyz/api/market-mcp* route, each pointing
//      at the DNA edge Worker. Does NOT deploy the Worker; requires all
//      five origin service bindings and a present DNA_API_KEY secret.
//
// Neither APPLY_DEPLOY nor APPLY_ROUTE implies the other. Both are required
// (in any order) for the full production rollout.
//
// REQUIRED before deploy mode:
//   - CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN (Cloudflare API credentials)
//   - CLOUDFLARE_ZONE_ID (the crytoedge.xyz zone ID, for route validation)
//   - DNA_API_KEY (the D3 org API key — set as a Worker secret, NOT passed here)
//
// This script does NOT:
//   - modify the domacatcher-preview Worker, its routes, bindings or secrets
//   - enable ENABLE_INTELLIGENCE_LEDGER
//   - deploy migrations or change D1/KV data
//   - bypass any D3 policy or HTTP 402/401/403
//   - perform any Cloudflare mutation without the matching explicit flag
//
// The Worker is stateless: it needs no D1/KV bindings. ORIGIN and ORIGIN_MARKET
// are worker-to-worker service bindings (no public network hop).

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const ZONE_ID = process.env.CLOUDFLARE_ZONE_ID;
const WORKER_NAME = D3_DNA_WORKER_NAME;
const APPLY_DEPLOY = process.env.APPLY_DEPLOY === "1";
const APPLY_ROUTE = process.env.APPLY_ROUTE === "1";
const BASE = "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT_ID;
const BUNDLE_PATH = new URL("../dist/d3-dna-edge-worker.bundle.mjs", import.meta.url);
const BUNDLE_MANIFEST_PATH = new URL("../dist/d3-dna-edge-worker.bundle.manifest.json", import.meta.url);

// Cloudflare API call counters, used by tests to prove no mutation without flags.
const API_LOG = [];

if (!ACCOUNT_ID || !API_TOKEN) {
  throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.");
}

// DNA_API_KEY safety: the key must exist only as a Worker secret_text
// binding. If it was passed through this script's environment, refuse loudly
// (before any Cloudflare call) instead of silently ignoring it.
assertNoDnaApiKeyInEnv(process.env);

function recordApiCall(method, path, mutating) {
  API_LOG.push({ method, path, mutating });
}

async function request(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const isMutating = !["GET", "HEAD", "OPTIONS"].includes(method);
  recordApiCall(method, path, isMutating);
  const headers = { Authorization: "Bearer " + API_TOKEN, ...(options.headers || {}) };
  let body = options.body;
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const response = await fetch(BASE + path, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(30000)
  });
  const raw = await response.text();
  let payload;
  try { payload = raw ? JSON.parse(raw) : {}; }
  catch { throw new Error("Cloudflare returned non-JSON from " + path + ": " + raw.slice(0, 600)); }
  if (!response.ok || payload.success === false) {
    throw new Error("Cloudflare API " + method + " " + path +
      " failed (" + response.status + "): " + JSON.stringify(payload.errors || payload).slice(0, 1800));
  }
  return payload.result;
}

// Read Worker settings. Returns { settings } or { notFound: true }.
// ONLY HTTP 404 means the Worker does not exist. Any other error (401/403/
// 429/5xx/network/timeout/non-JSON) must STOP the deployment — we cannot
// verify the current settings, so continuing would risk overwriting unknown
// bindings or state.
async function workerSettings() {
  const headers = { Authorization: "Bearer " + API_TOKEN };
  const response = await fetch(BASE + "/workers/scripts/" + WORKER_NAME + "/settings", {
    method: "GET",
    headers,
    signal: AbortSignal.timeout(30000)
  });
  if (response.status === 404) {
    return { notFound: true };
  }
  const raw = await response.text();
  let payload;
  try { payload = raw ? JSON.parse(raw) : {}; }
  catch { throw new Error("Cloudflare returned non-JSON from Worker settings: " + raw.slice(0, 600)); }
  if (!response.ok || payload.success === false) {
    throw new Error("Cloudflare Worker settings query failed (" + response.status + "): " +
      JSON.stringify(payload.errors || payload).slice(0, 1800));
  }
  return { settings: payload.result };
}

async function requestZone(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const isMutating = !["GET", "HEAD", "OPTIONS"].includes(method);
  recordApiCall(method, path, isMutating);
  const headers = { Authorization: "Bearer " + API_TOKEN, ...(options.headers || {}) };
  let body = options.body;
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const response = await fetch("https://api.cloudflare.com/client/v4" + path, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(30000)
  });
  const raw = await response.text();
  let payload;
  try { payload = raw ? JSON.parse(raw) : {}; }
  catch { throw new Error("Cloudflare returned non-JSON from " + path + ": " + raw.slice(0, 600)); }
  if (!response.ok || payload.success === false) {
    throw new Error("Cloudflare API " + method + " " + path +
      " failed (" + response.status + "): " + JSON.stringify(payload.errors || payload).slice(0, 1800));
  }
  return payload.result;
}

async function zoneRoutes() {
  if (!ZONE_ID) {
    throw new Error("Set CLOUDFLARE_ZONE_ID to read or manage zone Worker routes.");
  }
  const response = await fetch(
    "https://api.cloudflare.com/client/v4/zones/" + ZONE_ID + "/workers/routes",
    {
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
  return payload.result || [];
}

// Read-only route validation. Never mutates.
function routeState(routes, pattern) {
  const matches = (routes || []).filter((route) => route.pattern === pattern);
  if (matches.length > 1) {
    return {
      pattern,
      action: "duplicate",
      verified: false,
      routeIds: matches.map((route) => route.id).filter(Boolean),
      scripts: matches.map((route) => route.script || null)
    };
  }
  const existing = matches[0];
  if (!existing) {
    return { pattern, action: "missing", verified: false, routeId: null, script: null };
  }
  if (existing.script !== WORKER_NAME) {
    return {
      pattern,
      action: "mismatch",
      verified: false,
      routeId: existing.id,
      script: existing.script,
      expectedScript: WORKER_NAME
    };
  }
  return {
    pattern,
    action: "validated",
    verified: true,
    routeId: existing.id,
    script: existing.script
  };
}

function combinedRouteAction(edgeRoute, marketRoute) {
  if ([edgeRoute, marketRoute].some((route) => route.action === "duplicate" || route.action === "mismatch")) {
    return "mismatch";
  }
  return edgeRoute.verified && marketRoute.verified ? "validated" : "missing";
}

async function validateRoute() {
  const routes = await zoneRoutes();
  const edgeRoute = routeState(routes, D3_DNA_ROUTE_PATTERN);
  const marketRoute = routeState(routes, D3_DNA_MARKET_ROUTE_PATTERN);
  const intelligenceWorkerName = "domacatcher-intelligence-mcp";
  const hostPrefixes = [D3_DNA_HOST + "/", D3_DNA_APEX_HOST + "/"];
  const canonicalPatterns = new Set([D3_DNA_ROUTE_PATTERN, D3_DNA_MARKET_ROUTE_PATTERN]);
  const bypassRoutes = (routes || []).filter((route) =>
    typeof route.pattern === "string" &&
    hostPrefixes.some((prefix) => route.pattern.startsWith(prefix)) &&
    !canonicalPatterns.has(route.pattern) &&
    route.pattern !== D3_DNA_APEX_HOST + "/*" &&
    route.script !== WORKER_NAME &&
    route.script !== intelligenceWorkerName &&
    route.script !== MAIN_MCP_WORKER_NAME
  );
  const apexSpecificRoutes = (routes || []).filter((route) =>
    typeof route.pattern === "string" && route.pattern.startsWith(D3_DNA_APEX_HOST + "/")
  );
  const apexBypasses = bypassRoutes.filter((route) => route.pattern.startsWith(D3_DNA_APEX_HOST + "/"));
  const canonicalRoutes = [edgeRoute, marketRoute];
  const baseVerified = canonicalRoutes.every((route) => route.verified);
  const hasMismatch = canonicalRoutes.some((route) => route.action === "mismatch" || route.action === "duplicate");
  return {
    pattern: D3_DNA_ROUTE_PATTERN,
    action: bypassRoutes.length ? "bypass-detected" : (hasMismatch ? "mismatch" : (baseVerified ? "validated" : "missing")),
    verified: baseVerified && bypassRoutes.length === 0,
    changed: false,
    edgeRoute,
    marketRoute,
    apexSpecificRoutes: apexSpecificRoutes.length,
    apexSpecificRoutesVerified: apexSpecificRoutes.length > 0 && apexBypasses.length === 0,
    apexBypasses: apexBypasses.map((route) => ({ id: route.id, pattern: route.pattern, script: route.script })),
    bypassRoutes: bypassRoutes.map((route) => ({ id: route.id, pattern: route.pattern, script: route.script })),
    routesAfter: (routes || [])
      .filter((route) => typeof route.pattern === "string" && hostPrefixes.some((prefix) => route.pattern.startsWith(prefix)))
      .map((route) => ({ id: route.id, pattern: route.pattern, script: route.script }))
  };
}

// Route mutation — gated by APPLY_ROUTE=1 only. Does NOT deploy.
// Apex wildcard is intentionally added only after the standalone edge Worker
// is verified to have all five origin bindings: it will now receive every
// apex request, including requests that previously went to Custom Domains.
//
// Preconditions (checked with GETs BEFORE any mutation): the edge Worker must
// already exist, be stateless, carry the DNA_API_KEY secret_text binding and
// both correctly-targeted origin service bindings. The key is checked by name
// only; its value is never read. No route is changed until every precondition
// and both current route records have been read successfully.
async function applyRoute() {
  if (!APPLY_ROUTE) {
    throw new Error("Refusing route mutation: APPLY_ROUTE=1 is required to create or update Cloudflare routes.");
  }
  const settingsResult = await workerSettings();
  if (settingsResult.notFound) {
    throw new Error("Refusing route mutation: Worker " + WORKER_NAME + " does not exist. " +
      "Deploy it first with APPLY_DEPLOY=1 (route mutation never deploys).");
  }
  const liveBindings = settingsResult.settings?.bindings || [];
  assertStateless(liveBindings);

  const dnaKeyBinding = findBinding(liveBindings, D3_DNA_ENV.API_KEY);
  if (!dnaKeyBinding || dnaKeyBinding.type !== "secret_text") {
    throw new Error("Refusing route mutation: " + D3_DNA_ENV.API_KEY +
      " secret_text binding is not present on " + WORKER_NAME + ". Without it D3 DNA is a " +
      "transparent no-op and the route would give a false sense of protection. " +
      "Set the key as a Worker secret via the Cloudflare Secrets API first (never via this script).");
  }

  // A present secret alone is insufficient: DNA_ENABLED=false explicitly
  // disables the adapter. Never attach a production route to a known no-op.
  const dnaEnabledBinding = findBinding(liveBindings, D3_DNA_ENV.ENABLED);
  if (plainTextBindingValue(dnaEnabledBinding) === "false") {
    throw new Error("Refusing route mutation: DNA_ENABLED=false on " + WORKER_NAME +
      " disables the D3 adapter. Enable DNA before attaching production routes.");
  }

  const requiredServices = [
    { name: "ORIGIN", service: D3_DNA_ORIGIN_WORKER_NAME },
    { name: "ORIGIN_MARKET", service: D3_DNA_MARKET_ORIGIN_WORKER_NAME },
    { name: "ORIGIN_DISCOVERY", service: D3_DNA_DISCOVERY_ORIGIN_WORKER_NAME },
    { name: "ORIGIN_NAV", service: D3_DNA_NAV_ORIGIN_WORKER_NAME },
    { name: "ORIGIN_PULSE", service: D3_DNA_PULSE_ORIGIN_WORKER_NAME }
  ];
  for (const required of requiredServices) {
    const binding = findBinding(liveBindings, required.name);
    if (!binding || binding.type !== "service" || binding.service !== required.service) {
      throw new Error("Refusing route mutation: " + required.name + " service binding on " + WORKER_NAME +
        " must point to " + required.service + " before routes are attached; found " +
        (binding ? binding.type + "/" + (binding.service || "(none)") : "(missing)") + ".");
    }
  }

  const routes = await zoneRoutes();
  // Cloudflare selects the most-specific matching route. Any more-specific
  // www or apex route pointing at a different Worker bypasses DNA even when
  // the broad host route is attached. Re-home every such route behind the D3 edge,
  // preserving its original behavior through a dedicated service binding.
  const intelligenceWorkerName = "domacatcher-intelligence-mcp";
  const supportedOrigins = new Set([
    D3_DNA_ORIGIN_WORKER_NAME,
    D3_DNA_MARKET_ORIGIN_WORKER_NAME,
    D3_DNA_DISCOVERY_ORIGIN_WORKER_NAME,
    D3_DNA_NAV_ORIGIN_WORKER_NAME,
    D3_DNA_PULSE_ORIGIN_WORKER_NAME
  ]);
  const APEX_DNA_ROUTE_PATTERN = D3_DNA_APEX_HOST + "/*";
  const bypassRoutes = (routes || []).filter((route) =>
    typeof route.pattern === "string" &&
    (route.pattern.startsWith(D3_DNA_HOST + "/") || route.pattern.startsWith(D3_DNA_APEX_HOST + "/")) &&
    route.pattern !== D3_DNA_ROUTE_PATTERN &&
    route.pattern !== APEX_DNA_ROUTE_PATTERN &&
    route.pattern !== D3_DNA_MARKET_ROUTE_PATTERN &&
    route.script !== WORKER_NAME &&
    route.script !== intelligenceWorkerName &&
    route.script !== MAIN_MCP_WORKER_NAME
  );
  // A wildcard must not shadow a more-specific Custom Domain Worker unless
  // its behavior can be preserved by a configured service-binding dispatch.
  const unsupportedOrigins = bypassRoutes.filter((route) => !supportedOrigins.has(route.script));
  if (unsupportedOrigins.length) {
    throw new Error("Refusing route mutation: unsupported www/apex origin Workers would bypass D3: " +
      unsupportedOrigins.map((route) => route.pattern + " → " + route.script).join(", ") +
      ". Add an explicit service binding and dispatch mapping before routing them through DNA.");
  }
  const unsupported = bypassRoutes.filter((route) => !supportedOrigins.has(route.script));
  if (unsupported.length) {
    throw new Error("Refusing route mutation: unsupported www/apex origin Workers would bypass D3: " +
      unsupported.map((route) => route.pattern + " → " + route.script).join(", ") +
      ". Add an explicit service binding and dispatch mapping before routing them through DNA.");
  }
  const routeSpecs = [
    { key: "marketRoute", pattern: D3_DNA_MARKET_ROUTE_PATTERN },
    ...bypassRoutes.map((route, index) => ({ key: "bypassRoute" + index, pattern: route.pattern })),
    { key: "edgeRoute", pattern: D3_DNA_ROUTE_PATTERN },
    { key: "apexEdgeRoute", pattern: APEX_DNA_ROUTE_PATTERN }
  ];
  const before = routeSpecs.map((spec) => ({
    ...spec,
    state: routeState(routes, spec.pattern)
  }));
  const duplicates = before.filter((entry) => entry.state.action === "duplicate");
  if (duplicates.length) {
    throw new Error("Refusing route mutation: duplicate route records exist for " +
      duplicates.map((entry) => entry.pattern).join(", ") + ".");
  }

  const routeActions = [];
  for (const entry of before) {
    if (entry.state.verified) {
      routeActions.push({ pattern: entry.pattern, action: "validated", changed: false, routeId: entry.state.routeId });
      continue;
    }
    const existing = (routes || []).find((route) => route.pattern === entry.pattern);
    if (existing) {
      const updated = await requestZone(
        "/zones/" + ZONE_ID + "/workers/routes/" + existing.id,
        { method: "PUT", body: { pattern: entry.pattern, script: WORKER_NAME } }
      );
      routeActions.push({
        pattern: entry.pattern,
        action: "updated",
        changed: true,
        routeId: updated.id || existing.id
      });
    } else {
      const created = await requestZone(
        "/zones/" + ZONE_ID + "/workers/routes",
        { method: "POST", body: { pattern: entry.pattern, script: WORKER_NAME } }
      );
      routeActions.push({
        pattern: entry.pattern,
        action: "created",
        changed: true,
        routeId: created.id || null
      });
    }
  }

  const afterRoutes = await zoneRoutes();
  const edgeRoute = routeState(afterRoutes, D3_DNA_ROUTE_PATTERN);
  const marketRoute = routeState(afterRoutes, D3_DNA_MARKET_ROUTE_PATTERN);
  const apexEdgeRoute = routeState(afterRoutes, APEX_DNA_ROUTE_PATTERN);
  const hostPrefixes = [D3_DNA_HOST + "/", D3_DNA_APEX_HOST + "/"];
  const canonicalPatterns = new Set([D3_DNA_ROUTE_PATTERN, D3_DNA_MARKET_ROUTE_PATTERN, APEX_DNA_ROUTE_PATTERN]);
  const remainingBypasses = afterRoutes.filter((route) =>
    typeof route.pattern === "string" &&
    hostPrefixes.some((prefix) => route.pattern.startsWith(prefix)) &&
    !canonicalPatterns.has(route.pattern) &&
    route.script !== WORKER_NAME &&
    route.script !== intelligenceWorkerName &&
    route.script !== MAIN_MCP_WORKER_NAME
  );
  if (remainingBypasses.length) {
    throw new Error("Post-route verification failed: routes still bypass D3 on www/apex: " +
      remainingBypasses.map((route) => route.pattern + " → " + route.script).join(", "));
  }
  if (!edgeRoute.verified || !marketRoute.verified || !apexEdgeRoute.verified) {
    throw new Error("Post-route verification failed: www edge, apex edge, and Market MCP routes must point to " +
      WORKER_NAME + ". www=" + edgeRoute.action + ", apex=" + apexEdgeRoute.action +
      ", Market MCP=" + marketRoute.action + ".");
  }

  const action = routeActions.some((route) => route.action === "updated")
    ? "updated"
    : (routeActions.some((route) => route.action === "created") ? "created" : "validated");
  return {
    pattern: D3_DNA_ROUTE_PATTERN,
    action,
    changed: routeActions.some((route) => route.changed),
    verified: true,
    edgeRoute,
    marketRoute,
    apexEdgeRoute,
    apexWildcardPattern: APEX_DNA_ROUTE_PATTERN,
    apexSpecificRoutes: afterRoutes.filter((route) => typeof route.pattern === "string" && route.pattern.startsWith(D3_DNA_APEX_HOST + "/")).length,
    apexSpecificRoutesVerified: !remainingBypasses.some((route) => route.pattern.startsWith(D3_DNA_APEX_HOST + "/")),
    routeActions,
    routesAfter: afterRoutes
      .filter((route) => typeof route.pattern === "string" && hostPrefixes.some((prefix) => route.pattern.startsWith(prefix)))
      .map((route) => ({ id: route.id, pattern: route.pattern, script: route.script })),
    bypassRoutesFixed: routeActions.filter((route) => bypassRoutes.some((bypass) => bypass.pattern === route.pattern) && route.changed).length
  };
}

// Deploy mode — gated by APPLY_DEPLOY=1 only. Does NOT touch routes.
async function applyDeploy(bundleSource, manifest) {
  if (!APPLY_DEPLOY) {
    throw new Error("Refusing deployment: APPLY_DEPLOY=1 is required to upload a Worker, create a version, or switch a deployment.");
  }

  let settings;
  const settingsResult = await workerSettings();
  if (settingsResult.notFound) {
    // Worker genuinely does not exist (confirmed HTTP 404). Bootstrap defaults.
    settings = {
      compatibility_date: "2026-12-20",
      compatibility_flags: [],
      bindings: [],
      usage_model: "standard",
      tags: [],
      logpush: false,
      placement: {}
    };
  } else {
    // Worker exists — use its real settings. If workerSettings() threw, we
    // would have already stopped here (only 404 returns notFound).
    settings = settingsResult.settings;
  }

  // Safety guard: the Worker must remain stateless (no D1/KV bindings).
  assertStateless(settings.bindings);

  // Refuse to upload a new version while the existing Worker configuration
  // explicitly disables DNA. If a route is already attached, deploying this
  // version would leave live traffic in front of a transparent no-op adapter.
  const dnaEnabledSetting = findBinding(settings.bindings || [], D3_DNA_ENV.ENABLED);
  if (plainTextBindingValue(dnaEnabledSetting) === "false") {
    throw new Error("Refusing deployment: DNA_ENABLED=false on " + WORKER_NAME +
      " disables the D3 adapter. Enable DNA before deploying a version that may receive production traffic.");
  }

  // Preserve existing bindings so existing configuration is never silently
  // dropped, with required D3 DNA bindings OVERRIDING stale same-name values
  // (a wrong ORIGIN service or wrong exclusion value must never survive).
  //
  // Secrets: a version upload gets exactly its explicit bindings PLUS the
  // binding types named in metadata.keep_bindings, inherited from the
  // previous upload. Secret values are never returned by the API, so secrets
  // cannot be listed explicitly — keep_bindings naming the present secret
  // types (e.g. ["secret_text"] for DNA_API_KEY) is what preserves them.
  // Omitting it would silently drop DNA_API_KEY and turn DNA into a no-op.
  // Secret values are never read or printed here (names only).
  const requiredBindings = [
    { name: "ORIGIN", type: "service", service: D3_DNA_ORIGIN_WORKER_NAME },
    { name: "ORIGIN_MARKET", type: "service", service: D3_DNA_MARKET_ORIGIN_WORKER_NAME },
    { name: "ORIGIN_DISCOVERY", type: "service", service: D3_DNA_DISCOVERY_ORIGIN_WORKER_NAME },
    { name: "ORIGIN_NAV", type: "service", service: D3_DNA_NAV_ORIGIN_WORKER_NAME },
    { name: "ORIGIN_PULSE", type: "service", service: D3_DNA_PULSE_ORIGIN_WORKER_NAME },
    { name: "DNA_EXCLUDE_HEADERS", type: "plain_text", text: D3_DNA_EXCLUDE_HEADERS.join(",") },
    { name: "DNA_EXCLUDE_COOKIES", type: "plain_text", text: D3_DNA_EXCLUDE_COOKIES.join(",") }
  ];
  const plan = planVersionBindings(settings.bindings || [], requiredBindings);
  const preservedBindings = plan.bindings;
  const existingBindingNames = new Set(plan.preservedNames);

  const compatibilityFlags = Array.isArray(settings.compatibility_flags) ? settings.compatibility_flags : [];
  if (!compatibilityFlags.includes("nodejs_compat")) {
    compatibilityFlags.push("nodejs_compat");
  }

  const metadata = {
    main_module: "worker.js",
    compatibility_date: settings.compatibility_date || "2026-12-20",
    compatibility_flags: compatibilityFlags,
    usage_model: settings.usage_model || "standard",
    // Bindings: preserved existing + required D3 DNA bindings (required
    // values override stale same-name bindings). Secrets are inherited via
    // keep_bindings (the secret types present on the existing Worker) and
    // are never listed here with values.
    bindings: preservedBindings,
    keep_bindings: plan.keepBindings,
    annotations: {
      "workers/commit_sha": process.env.GITHUB_SHA || "manual",
      "workers/message": "Deploy D3 DNA edge Worker in front of CrytoEdge origin (real D3 DNA integration). Pre-existing bindings preserved; required bindings enforced; secrets inherited via keep_bindings.",
      "workers/repository_url": "https://github.com/ogeth777/DOMACATCHER"
    }
  };

  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("worker.js", new Blob([bundleSource], { type: "application/javascript+module" }), "worker.js");

  const version = await request("/workers/scripts/" + WORKER_NAME + "/versions", {
    method: "POST",
    body: form
  });
  if (!version.id) throw new Error("Cloudflare did not return a Worker version ID.");

  const deployment = await request("/workers/scripts/" + WORKER_NAME + "/deployments", {
    method: "POST",
    body: { strategy: "percentage", versions: [{ version_id: version.id, percentage: 100 }] }
  });
  if (!deployment.id) throw new Error("Cloudflare did not confirm the deployment.");

  let liveVersion = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const current = await request("/workers/scripts/" + WORKER_NAME + "/deployments?per_page=1");
    liveVersion = current.deployments?.[0]?.versions?.find((item) => item.version_id === version.id) || null;
    if (liveVersion?.percentage === 100) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (liveVersion?.percentage !== 100) {
    throw new Error("Worker version uploaded but 100% traffic could not be verified.");
  }

  // Post-deployment verification: stateless, no Ledger, DNA_EXCLUDE_* present,
  // and pre-existing non-secret bindings preserved (not silently dropped).
  const afterSettings = await request("/workers/scripts/" + WORKER_NAME + "/settings");
  assertStateless(afterSettings.bindings);

  const deployedBindings = afterSettings.bindings || [];
  const deployedExcludeHeaders = deployedBindings.find((b) => b.name === "DNA_EXCLUDE_HEADERS");
  const deployedExcludeHeadersText = plainTextBindingValue(deployedExcludeHeaders);
  if (!deployedExcludeHeadersText) {
    throw new Error("Post-deployment verification failed: DNA_EXCLUDE_HEADERS plain_text binding not found on deployed Worker.");
  }
  const deployedExcludeCookies = deployedBindings.find((b) => b.name === "DNA_EXCLUDE_COOKIES");
  const deployedExcludeCookiesText = plainTextBindingValue(deployedExcludeCookies);
  if (!deployedExcludeCookiesText) {
    throw new Error("Post-deployment verification failed: DNA_EXCLUDE_COOKIES plain_text binding not found on deployed Worker.");
  }
  // Verify the deployed text values match the configured exclusions.
  if (deployedExcludeHeadersText !== D3_DNA_EXCLUDE_HEADERS.join(",")) {
    throw new Error("Post-deployment verification failed: DNA_EXCLUDE_HEADERS text mismatch. Expected " + D3_DNA_EXCLUDE_HEADERS.join(",") + ", got " + deployedExcludeHeadersText);
  }
  if (deployedExcludeCookiesText !== D3_DNA_EXCLUDE_COOKIES.join(",")) {
    throw new Error("Post-deployment verification failed: DNA_EXCLUDE_COOKIES text mismatch. Expected " + D3_DNA_EXCLUDE_COOKIES.join(",") + ", got " + deployedExcludeCookiesText);
  }

  // Post-deployment verification: both origin service bindings must target
  // the intended Workers; otherwise a passing DNA decision could reach the
  // wrong service or return a 503 for Market MCP.
  const deployedOrigin = findBinding(deployedBindings, "ORIGIN");
  if (!deployedOrigin || deployedOrigin.type !== "service" || deployedOrigin.service !== D3_DNA_ORIGIN_WORKER_NAME) {
    throw new Error("Post-deployment verification failed: ORIGIN service binding must point to " +
      D3_DNA_ORIGIN_WORKER_NAME + ".");
  }
  const deployedMarketOrigin = findBinding(deployedBindings, "ORIGIN_MARKET");
  if (!deployedMarketOrigin || deployedMarketOrigin.type !== "service" || deployedMarketOrigin.service !== D3_DNA_MARKET_ORIGIN_WORKER_NAME) {
    throw new Error("Post-deployment verification failed: ORIGIN_MARKET service binding must point to " +
      D3_DNA_MARKET_ORIGIN_WORKER_NAME + ".");
  }
  for (const [name, service] of [
    ["ORIGIN_DISCOVERY", D3_DNA_DISCOVERY_ORIGIN_WORKER_NAME],
    ["ORIGIN_NAV", D3_DNA_NAV_ORIGIN_WORKER_NAME],
    ["ORIGIN_PULSE", D3_DNA_PULSE_ORIGIN_WORKER_NAME]
  ]) {
    const binding = findBinding(deployedBindings, name);
    if (!binding || binding.type !== "service" || binding.service !== service) {
      throw new Error("Post-deployment verification failed: " + name + " service binding must point to " + service + ".");
    }
  }

  // Post-deployment verification: pre-existing bindings must have been
  // preserved (not silently dropped) — INCLUDING secret bindings such as
  // DNA_API_KEY, whose names the API returns (values never compared/printed).
  // This is what catches a missing keep_bindings inheritance.
  const droppedBindingNames = missingBindingNames([...existingBindingNames], deployedBindings);
  if (droppedBindingNames.length > 0) {
    throw new Error("Post-deployment verification failed: pre-existing bindings were silently dropped: " +
      droppedBindingNames.join(", ") + ". Existing configuration must be preserved.");
  }

  // DNA_API_KEY presence (by name only): without the secret binding the
  // adapter is a transparent no-op. Deploying the Worker without it is a
  // valid bootstrap step (no route is attached by deploy mode), so this is
  // reported, not fatal here — but route mutation refuses without it.
  const dnaApiKeyPresent = findBinding(deployedBindings, D3_DNA_ENV.API_KEY)?.type === "secret_text";
  // Honest activity reporting: DNA_ENABLED=false turns the adapter off even
  // with the key present — never report active then. Fail mode is reported
  // as configured (unset = adapter default "open", i.e. fail-open).
  const dnaEnabledValue = plainTextBindingValue(findBinding(deployedBindings, D3_DNA_ENV.ENABLED));
  const dnaActive = dnaApiKeyPresent && dnaEnabledValue !== "false";
  const dnaFailMode = plainTextBindingValue(findBinding(deployedBindings, D3_DNA_ENV.FAIL_MODE)) || "open (adapter default)";

  // Deployment metadata verification: when Cloudflare returns the uploaded
  // version's annotations (always for versions uploaded by this script),
  // the commit annotation must match this deploy's expected source commit.
  const expectedSha = process.env.GITHUB_SHA || "manual";
  const deployedVersion = await request("/workers/scripts/" + WORKER_NAME + "/versions/" + version.id);
  const deployedSha = deployedVersion?.annotations?.["workers/commit_sha"];
  if (typeof deployedSha === "string" && deployedSha !== expectedSha) {
    throw new Error("Post-deployment verification failed: deployed version commit annotation " +
      deployedSha + " does not match expected source commit " + expectedSha + ".");
  }

  return {
    version: version.id,
    versionNumber: version.number,
    deployment: deployment.id,
    trafficPercent: liveVersion.percentage,
    compatibilityFlags,
    bindings: [
      { name: "ORIGIN", type: "service", service: D3_DNA_ORIGIN_WORKER_NAME },
      { name: "ORIGIN_MARKET", type: "service", service: D3_DNA_MARKET_ORIGIN_WORKER_NAME },
      { name: "ORIGIN_DISCOVERY", type: "service", service: D3_DNA_DISCOVERY_ORIGIN_WORKER_NAME },
      { name: "ORIGIN_NAV", type: "service", service: D3_DNA_NAV_ORIGIN_WORKER_NAME },
      { name: "ORIGIN_PULSE", type: "service", service: D3_DNA_PULSE_ORIGIN_WORKER_NAME }
    ],
    bindingsPreserved: existingBindingNames.size,
    bindingsPreservedNames: [...existingBindingNames].sort(),
    keepBindings: plan.keepBindings,
    secretBindingsPreservedNames: plan.secretNames,
    dnaApiKeyPresent,
    dnaActive,
    dnaFailMode
  };
}

function assertStateless(bindings) {
  const list = Array.isArray(bindings) ? bindings : [];
  if (list.some((b) => b.type === "d1" || b.type === "kv_namespace")) {
    throw new Error("Refusing deployment: D3 DNA edge Worker must remain stateless (no D1/KV bindings).");
  }
  if (list.some((b) => b.name === "INTEL_DB" || b.name === "ENABLE_INTELLIGENCE_LEDGER")) {
    throw new Error("Refusing deployment: Intelligence Ledger binding or toggle detected on D3 DNA Worker.");
  }
}

async function validateBundle() {
  const bundleSource = await readFile(BUNDLE_PATH, "utf8");
  const manifest = JSON.parse(await readFile(BUNDLE_MANIFEST_PATH, "utf8"));

  if (!bundleSource.includes("withD3Edge") && !bundleSource.includes("d3-dna-cloudflare-adapter")) {
    throw new Error("Refusing deployment: D3 DNA edge Worker bundle missing the adapter.");
  }
  const forbiddenImports = ["node:async_hooks", "node:fs", "node:path", "node:http", "node:https", "node:net", "node:stream", "node:buffer"];
  for (const importName of forbiddenImports) {
    if (bundleSource.includes(`from "${importName}"`)) {
      throw new Error("Refusing deployment: Worker bundle contains forbidden Node-only import " + importName + ".");
    }
  }
  const relativeImportPattern = /^import\s+.*\s+from\s+["']\.\.?\/.*["'];?\s*$/gm;
  const unresolved = bundleSource.match(relativeImportPattern) || [];
  if (unresolved.length > 0) {
    throw new Error("Refusing deployment: Worker bundle has unresolved relative imports:\n" + unresolved.join("\n"));
  }
  return { bundleSource, manifest };
}

async function main() {
  // 1. Load and validate the bundle (local, always — no Cloudflare calls).
  const { bundleSource, manifest } = await validateBundle();

  // 2. Read existing Worker settings (GET only, always).
  // workerSettings() throws on any non-404 error — only 404 means "not found".
  const settingsResult = await workerSettings();
  const settings = settingsResult.settings || null;

  // Report bindings by name/type only for secrets (values must never be
  // printed); non-secret values are plain config (e.g. exclusion lists).
  const dnaApiKeyPresentBefore =
    findBinding(settings?.bindings || [], D3_DNA_ENV.API_KEY)?.type === "secret_text";
  const dnaEnabledBefore = plainTextBindingValue(findBinding(settings?.bindings || [], D3_DNA_ENV.ENABLED));
  const dnaFailModeBefore = plainTextBindingValue(findBinding(settings?.bindings || [], D3_DNA_ENV.FAIL_MODE)) || "open (adapter default)";
  const preDeployState = {
    workerExists: !!settings,
    bindings: (settings?.bindings || []).map((b) =>
      b.type === "secret_text" || b.type === "secret_key" ? { name: b.name, type: b.type } : b),
    dnaApiKeyPresent: dnaApiKeyPresentBefore,
    compatibilityFlags: settings?.compatibility_flags || []
  };

  // Safety guard: even in read-only mode, verify stateless if Worker exists.
  if (settings) {
    assertStateless(settings.bindings);
  }

  // 3. Deploy mode (APPLY_DEPLOY=1 only) — or skip in validate mode.
  let deployResult = null;
  let deployAction = "skipped";
  if (APPLY_DEPLOY) {
    deployResult = await applyDeploy(bundleSource, manifest);
    deployAction = "deployed";
  } else {
    deployAction = "skipped";
  }

  // 4. Route (read-only validate by default; mutate only with APPLY_ROUTE=1).
  let routeResult;
  if (ZONE_ID) {
    if (APPLY_ROUTE) {
      routeResult = await applyRoute();
    } else {
      routeResult = await validateRoute();
    }
  } else {
    routeResult = {
      action: "skipped",
      pattern: D3_DNA_ROUTE_PATTERN,
      marketRoutePattern: D3_DNA_MARKET_ROUTE_PATTERN,
      script: WORKER_NAME,
      changed: false,
      verified: false,
      note: "CLOUDFLARE_ZONE_ID not set — www/apex route coverage was not checked. APPLY_ROUTE=1 with CLOUDFLARE_ZONE_ID is required to attach D3 to the www edge and every explicit apex override."
    };
  }

  console.log(JSON.stringify({
    worker: WORKER_NAME,
    originWorker: D3_DNA_ORIGIN_WORKER_NAME,
    marketOriginWorker: D3_DNA_MARKET_ORIGIN_WORKER_NAME,
    discoveryOriginWorker: D3_DNA_DISCOVERY_ORIGIN_WORKER_NAME,
    navOriginWorker: D3_DNA_NAV_ORIGIN_WORKER_NAME,
    pulseOriginWorker: D3_DNA_PULSE_ORIGIN_WORKER_NAME,
    host: D3_DNA_HOST,
    marketRoutePattern: D3_DNA_MARKET_ROUTE_PATTERN,
    zone: D3_DNA_ZONE_NAME,
    mode: {
      applyDeploy: APPLY_DEPLOY,
      applyRoute: APPLY_ROUTE,
      readOnly: !APPLY_DEPLOY && !APPLY_ROUTE
    },
    deploy: deployAction,
    version: deployResult?.version || null,
    versionNumber: deployResult?.versionNumber || null,
    deployment: deployResult?.deployment || null,
    trafficPercent: deployResult?.trafficPercent || null,
    compatibilityFlags: deployResult?.compatibilityFlags || preDeployState.compatibilityFlags,
    bindings: deployResult?.bindings || [],
    bindingsPreserved: deployResult?.bindingsPreserved || 0,
    bindingsPreservedNames: deployResult?.bindingsPreservedNames || [],
    keepBindings: deployResult?.keepBindings || [],
    secretBindingsPreservedNames: deployResult?.secretBindingsPreservedNames || [],
    secretsPreserved: deployResult?.secretsPreserved ?? (deployResult?.secretBindingsPreservedNames || []).length,
    secretsPreservedNames: deployResult?.secretsPreservedNames || deployResult?.secretBindingsPreservedNames || [],
    dnaApiKeyPresent: deployResult?.dnaApiKeyPresent ?? preDeployState.dnaApiKeyPresent,
    dnaActive: deployResult?.dnaActive ?? (preDeployState.dnaApiKeyPresent && dnaEnabledBefore !== "false"),
    dnaFailMode: deployResult?.dnaFailMode || dnaFailModeBefore,
    preDeploy: preDeployState,
    stateless: true,
    intelligenceLedgerEnabled: false,
    d3Dna: true,
    sourceCommit: process.env.GITHUB_SHA || "manual",
    bundle: manifest.bundle,
    bundleSizeBytes: manifest.sizeBytes,
    envRequired: [D3_DNA_ENV.API_KEY],
    envOptional: [],
    excludeHeaders: D3_DNA_EXCLUDE_HEADERS,
    excludeCookies: D3_DNA_EXCLUDE_COOKIES,
    routePattern: D3_DNA_ROUTE_PATTERN,
    route: routeResult,
    note: APPLY_DEPLOY
      ? "D3 DNA edge Worker deployed (APPLY_DEPLOY=1). DNA is active only if dnaApiKeyPresent is true (key exists as a Worker secret_text binding, inherited via keep_bindings — never passed to this script). Route was NOT modified by this deploy; APPLY_ROUTE=1 re-homes all specific www/apex routes and requires DNA_API_KEY plus all five origin service bindings."
      : "Validated D3 DNA edge Worker (read-only). No Cloudflare mutation performed. Set APPLY_DEPLOY=1 to deploy and APPLY_ROUTE=1 to protect www plus all existing apex-specific routes; other apex paths remain canonicalized to www."
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
