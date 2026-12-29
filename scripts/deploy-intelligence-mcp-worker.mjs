import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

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

// Deploys the CrytoEdge Intelligence MCP as a SEPARATE Cloudflare Worker
// (domacatcher-intelligence-mcp). This is the safe fix for the /api/intelligence-mcp
// 404: the main domacatcher-preview Worker deliberately does not deploy runtime API
// code, so the Intelligence MCP handler (a stateless, read-only reference
// implementation) is served by its own Worker instead.
//
// This script deploys the BUNDLED Worker module (dist/intelligence-mcp-worker.bundle.mjs),
// not the raw source. The bundle is produced by scripts/build-intelligence-mcp-worker.mjs
// using esbuild, which resolves all local relative imports and npm dependencies into a
// single deployable Worker module.
//
// Endpoint exposure (Cloudflare Worker Route, NOT a Custom Domain):
//   To make the endpoint reachable at https://www.crytoedge.xyz/api/intelligence-mcp
//   without touching the main Worker, a zone-level Worker Route maps
//   `www.crytoedge.xyz/api/intelligence-mcp/*` → `domacatcher-intelligence-mcp`.
//   Cloudflare matches routes most-specific-first, so this route takes over ONLY
//   the /api/intelligence-mcp path; every other path (/, /api/mcp, /api/market-mcp,
//   /api/pulse, /api/domain-ledger/*, static assets) continues to be served by the
//   main domacatcher-preview Worker unchanged. No main-Worker route, binding or
//   secret is touched.
//
//   Route creation/modification is GATED behind APPLY_ROUTE=1. By default this
//   script only deploys the Worker and validates that a correct route ALREADY
//   exists (read-only). Setting APPLY_ROUTE=1 explicitly opts in to creating or
//   updating the route — this is the "separate permission" the task requires for
//   touching production routes.
//
// This script does NOT:
//   - modify the domacatcher-preview Worker, its routes, bindings or secrets
//   - enable ENABLE_INTELLIGENCE_LEDGER (the Ledger remains disabled)
//   - deploy migrations or change D1 data
//   - bypass any D3 policy or HTTP 402 handoff
//   - create or change any production route unless APPLY_ROUTE=1 is set
//
// The Worker is stateless: it needs no D1/KV bindings. Optional analytics use the
// existing DOMA_ANALYTICS_URL / DOMA_ANALYTICS_SECRET env vars (the same contract
// api/mcp.js uses); if unset, tool-call tracking is skipped rather than invented.
// The nodejs_compat flag is required for the bundle's external node:crypto /
// node:process imports (used by the HMAC analytics contract).

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const ZONE_ID = process.env.CLOUDFLARE_ZONE_ID;
const WORKER_NAME = INTELLIGENCE_MCP_WORKER_NAME;
const APPLY_ROUTE = process.env.APPLY_ROUTE === "1";
const BASE = "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT_ID;
const BUNDLE_PATH = new URL("../dist/intelligence-mcp-worker.bundle.mjs", import.meta.url);
const BUNDLE_MANIFEST_PATH = new URL("../dist/intelligence-mcp-worker.bundle.manifest.json", import.meta.url);

if (!ACCOUNT_ID || !API_TOKEN) {
  throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.");
}

// Pre-flight: validate the route configuration against the shared source of truth.
const routeValidation = validateRouteConfig();
if (!routeValidation.valid) {
  throw new Error("Invalid Intelligence MCP route configuration:\n  " + routeValidation.errors.join("\n  "));
}
// The route pattern must be narrow enough to never capture a protected path.
for (const protectedPath of INTELLIGENCE_MCP_PROTECTED_PATHS) {
  if (doesRouteCapturePath(protectedPath) && protectedPath !== INTELLIGENCE_MCP_PATH) {
    throw new Error("Route pattern would capture protected path: " + protectedPath);
  }
}
if (isProtectedPath(INTELLIGENCE_MCP_PATH)) {
  throw new Error("Intelligence MCP path must not be a protected path.");
}

async function request(path, options = {}) {
  const headers = { Authorization: "Bearer " + API_TOKEN, ...(options.headers || {}) };
  let body = options.body;
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const response = await fetch(BASE + path, {
    method: options.method || "GET",
    headers,
    body,
    signal: AbortSignal.timeout(30000)
  });
  const raw = await response.text();
  let payload;
  try { payload = raw ? JSON.parse(raw) : {}; }
  catch { throw new Error("Cloudflare returned non-JSON from " + path + ": " + raw.slice(0, 600)); }
  if (!response.ok || payload.success === false) {
    throw new Error("Cloudflare API " + (options.method || "GET") + " " + path +
      " failed (" + response.status + "): " + JSON.stringify(payload.errors || payload).slice(0, 1800));
  }
  return payload.result;
}

// Query all Worker routes for a zone. Routes are the Cloudflare primitive that
// maps a URL pattern to a Worker. The Intelligence MCP endpoint is exposed via
// a route (not a Custom Domain) so it shares the existing www.crytoedge.xyz
// proxied hostname without touching the main Worker.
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

// Ensure a Worker route maps the Intelligence MCP pattern to this Worker.
//
// Gated: by default (APPLY_ROUTE not set) this only READS and VALIDATES that a
// correct route already exists — it never creates or modifies a production
// route. Setting APPLY_ROUTE=1 explicitly opts in to creating/updating the
// route. This is the separate permission required before touching routes.
async function ensureRoute() {
  const routes = await zoneRoutes();
  const existing = (routes || []).find((route) => route.pattern === INTELLIGENCE_MCP_ROUTE_PATTERN);

  if (existing && existing.script === WORKER_NAME) {
    // Route already correct — nothing to do (read-only path is safe).
    return { action: "validated", routeId: existing.id, pattern: existing.pattern, script: existing.script, changed: false };
  }

  if (!APPLY_ROUTE) {
    // Read-only mode: refuse to act on a missing or incorrect route.
    if (existing && existing.script !== WORKER_NAME) {
      throw new Error(
        "An Intelligence MCP route exists but points to " + existing.script +
        " (expected " + WORKER_NAME + "). Re-run with APPLY_ROUTE=1 to update it."
      );
    }
    return {
      action: "missing",
      pattern: INTELLIGENCE_MCP_ROUTE_PATTERN,
      script: WORKER_NAME,
      changed: false,
      note: "No route exists for " + INTELLIGENCE_MCP_ROUTE_PATTERN + ". Set APPLY_ROUTE=1 to create it."
    };
  }

  // APPLY_ROUTE=1: create the route, or update it if the pattern exists with a
  // different script. This only ever touches the one Intelligence MCP route
  // pattern; no other route is created, modified or deleted.
  if (existing) {
    const updated = await request(
      "/zones/" + ZONE_ID + "/workers/routes/" + existing.id,
      { method: "PUT", body: { pattern: INTELLIGENCE_MCP_ROUTE_PATTERN, script: WORKER_NAME } }
    );
    return { action: "updated", routeId: updated.id || existing.id, pattern: updated.pattern, script: updated.script, changed: true };
  }
  const created = await request(
    "/zones/" + ZONE_ID + "/workers/routes",
    { method: "POST", body: { pattern: INTELLIGENCE_MCP_ROUTE_PATTERN, script: WORKER_NAME } }
  );
  return { action: "created", routeId: created.id, pattern: created.pattern, script: created.script, changed: true };
}

async function main() {
  // 1. Load the bundled Worker module (NOT raw source).
  const bundleSource = await readFile(BUNDLE_PATH, "utf8");
  const manifest = JSON.parse(await readFile(BUNDLE_MANIFEST_PATH, "utf8"));

  // 2. Verify the bundle is a complete, self-contained Worker module.
  const codeOnly = bundleSource.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

  // Safety guard: the Worker must NOT enable the Intelligence Ledger.
  if (codeOnly.includes("ENABLE_INTELLIGENCE_LEDGER === \"true\"") ||
      codeOnly.includes("ENABLE_INTELLIGENCE_LEDGER !== \"true\"")) {
    throw new Error("Refusing deployment: Intelligence MCP Worker must not gate on ENABLE_INTELLIGENCE_LEDGER.");
  }

  // Safety guard: the Worker must be Cloudflare-Worker-native — no Node-only
  // runtime imports except node:crypto / node:process (which Workers provide
  // via the nodejs_compat flag). No node:async_hooks / AsyncLocalStorage.
  const forbiddenImports = ["node:async_hooks", "node:fs", "node:path", "node:http", "node:https", "node:net", "node:stream", "node:buffer"];
  for (const importName of forbiddenImports) {
    const pattern = `from "${importName}"`;
    if (bundleSource.includes(pattern)) {
      throw new Error("Refusing deployment: Worker bundle contains forbidden Node-only import " + importName + ".");
    }
  }
  if (codeOnly.includes("AsyncLocalStorage")) {
    throw new Error("Refusing deployment: Intelligence MCP Worker must not use AsyncLocalStorage; use the MCP SDK's McpRequestContext instead.");
  }

  // Safety guard: the Worker must use the Cloudflare-Worker-compatible MCP handler.
  if (!bundleSource.includes("createMcpHandler")) {
    throw new Error("Refusing deployment: Intelligence MCP Worker missing createMcpHandler.");
  }
  if ((!bundleSource.includes("export default") && !bundleSource.includes("as default")) ||
      !bundleSource.includes("fetch(request, env)")) {
    throw new Error("Refusing deployment: Intelligence MCP Worker must export a default fetch(request, env) handler.");
  }
  if (!bundleSource.includes("createIntelligenceMcpServer")) {
    throw new Error("Refusing deployment: Intelligence MCP Worker missing createIntelligenceMcpServer.");
  }

  // Safety guard: the bundle must have no unresolved relative imports.
  const relativeImportPattern = /^import\s+.*\s+from\s+["']\.\.?\/.*["'];?\s*$/gm;
  const unresolved = bundleSource.match(relativeImportPattern) || [];
  if (unresolved.length > 0) {
    throw new Error("Refusing deployment: Worker bundle has unresolved relative imports:\n" + unresolved.join("\n"));
  }

  // Safety guard: the bundle must contain the Doma/D3 analytics contract.
  if (!bundleSource.includes("X-Doma-MCP-Secret") || !bundleSource.includes("DOMA_ANALYTICS_URL")) {
    throw new Error("Refusing deployment: Worker bundle missing the Doma/D3 analytics contract.");
  }
  // Safety guard: history/changes tools must degrade, never fabricate, never bypass 402.
  if (!bundleSource.includes("upstream_unavailable") || !bundleSource.includes("analytics_unconfigured")) {
    throw new Error("Refusing deployment: Worker bundle missing graceful-degradation path.");
  }

  // 3. Read existing Worker settings to preserve compatibility flags and verify the
  //    Worker is not already bound to D1/KV (it must stay stateless).
  let settings;
  try {
    settings = await request("/workers/scripts/" + WORKER_NAME + "/settings");
  } catch (error) {
    // Worker not yet created — bootstrap with sensible defaults.
    settings = {
      compatibility_date: "2026-12-20",
      compatibility_flags: [],
      bindings: [],
      usage_model: "standard",
      tags: [],
      logpush: false,
      placement: {}
    };
  }

  const bindings = Array.isArray(settings.bindings) ? settings.bindings : [];
  if (bindings.some((b) => b.name === "INTEL_DB" || b.name === "ENABLE_INTELLIGENCE_LEDGER")) {
    throw new Error("Refusing deployment: Intelligence Ledger binding or toggle detected on this Worker.");
  }
  if (bindings.some((b) => b.type === "d1" || b.type === "kv_namespace")) {
    throw new Error("Refusing deployment: Intelligence MCP Worker must remain stateless (no D1/KV bindings).");
  }

  // 4. Deploy the BUNDLED module with the nodejs_compat flag (required for the
  //    bundle's external node:crypto / node:process imports).
  const compatibilityFlags = Array.isArray(settings.compatibility_flags) ? settings.compatibility_flags : [];
  if (!compatibilityFlags.includes("nodejs_compat")) {
    compatibilityFlags.push("nodejs_compat");
  }

  const metadata = {
    main_module: "worker.js",
    compatibility_date: settings.compatibility_date || "2026-12-20",
    compatibility_flags: compatibilityFlags,
    usage_model: settings.usage_model || "standard",
    bindings: [],
    annotations: {
      "workers/commit_sha": process.env.GITHUB_SHA || "manual",
      "workers/message": "Deploy CrytoEdge Intelligence MCP as a separate stateless Worker (bundled); Ledger remains disabled pending D3 policy review.",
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

  // Post-deployment verification: Ledger must still be disabled, no D1/KV bindings.
  const afterSettings = await request("/workers/scripts/" + WORKER_NAME + "/settings");
  const afterBindings = afterSettings.bindings || [];
  if (afterBindings.some((b) => b.name === "INTEL_DB" || b.name === "ENABLE_INTELLIGENCE_LEDGER")) {
    throw new Error("Post-deployment verification failed: Intelligence Ledger was unexpectedly enabled.");
  }
  if (afterBindings.some((b) => b.type === "d1" || b.type === "kv_namespace")) {
    throw new Error("Post-deployment verification failed: Worker acquired unexpected D1/KV bindings.");
  }

  // Post-deployment route check: ensure the endpoint is reachable at the
  // canonical URL via a Worker Route. Read-only unless APPLY_ROUTE=1.
  let routeResult;
  if (ZONE_ID) {
    routeResult = await ensureRoute();
  } else {
    routeResult = {
      action: "skipped",
      pattern: INTELLIGENCE_MCP_ROUTE_PATTERN,
      script: WORKER_NAME,
      changed: false,
      note: "CLOUDFLARE_ZONE_ID not set — route not checked. The endpoint will be reachable only after a route is created (APPLY_ROUTE=1 with CLOUDFLARE_ZONE_ID)."
    };
  }

  console.log(JSON.stringify({
    worker: WORKER_NAME,
    version: version.id,
    versionNumber: version.number,
    deployment: deployment.id,
    trafficPercent: liveVersion.percentage,
    sourceCommit: process.env.GITHUB_SHA || "manual",
    bundle: manifest.bundle,
    bundleSizeBytes: manifest.sizeBytes,
    compatibilityFlags: compatibilityFlags,
    stateless: true,
    intelligenceLedgerEnabled: false,
    endpoint: INTELLIGENCE_MCP_ENDPOINT,
    routePattern: INTELLIGENCE_MCP_ROUTE_PATTERN,
    route: routeResult,
    note: "Intelligence MCP is served at " + INTELLIGENCE_MCP_ENDPOINT + " by a separate bundled Worker, exposed via a zone-level Worker Route. The domacatcher-preview Worker, its routes and the Intelligence Ledger are unchanged."
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
