import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  MAIN_MCP_WORKER_NAME,
  MAIN_MCP_HOST,
  MAIN_MCP_PATH,
  MAIN_MCP_ENDPOINT,
  MAIN_MCP_ROUTE_PATTERN_EXACT,
  MAIN_MCP_ROUTE_PATTERN_WILDCARD,
  MAIN_MCP_ROUTE_PATTERNS,
  MAIN_MCP_ZONE_NAME,
  MAIN_MCP_COMPAT_FLAG,
  MAIN_MCP_PROTECTED_PATHS,
  routePatternCapturesPath,
  doesRouteCapturePath,
  isProtectedPath,
  validateRouteConfig
} from "../workers/main-mcp/route-config.js";
import {
  D3_DNA_ENV,
  D3_DNA_EXCLUDE_HEADERS,
  D3_DNA_EXCLUDE_COOKIES
} from "../workers/d3-dna/config.js";
import {
  planVersionBindings,
  missingBindingNames,
  findBinding,
  plainTextBindingValue,
  assertNoDnaApiKeyInEnv
} from "./cloudflare-bindings.mjs";

// Deploys the CrytoEdge DOMA CATCHER main MCP (the full 14-tool /api/mcp
// handler) as a SEPARATE Cloudflare Worker (domacatcher-mcp). This is the
// fix for the production asset deployment stoppage caused by api/mcp.js,
// knowledge-base.js and worker-dna.js changes: the main domacatcher-preview
// Worker deliberately does not deploy runtime API code, so the 14-tool MCP
// handler is now served by its own Worker built from this repo and wrapped
// with withD3Edge() for real D3 policy enforcement.
//
// This script deploys the BUNDLED Worker module
// (dist/main-mcp-worker-dna.bundle.mjs), not the raw source. The bundle is
// produced by scripts/build-d3-dna-workers.mjs using esbuild, which resolves
// all local relative imports and npm dependencies into a single deployable
// Worker module.
//
// Endpoint exposure (Cloudflare Worker Route, NOT a Custom Domain):
//   To make the endpoint reachable at https://www.crytoedge.xyz/api/mcp
//   without touching the main Worker, a zone-level Worker Route maps
//   `www.crytoedge.xyz/api/mcp` and `www.crytoedge.xyz/api/mcp/*` →
//   `domacatcher-mcp`. Cloudflare matches routes most-specific-first, so
//   these routes take over ONLY the /api/mcp path; every other path
//   (/, /api/market-mcp, /api/pulse, /api/domain-catalog, static assets)
//   continues to be served by the main domacatcher-preview Worker unchanged.
//   No main-Worker route, binding or secret is touched.
//
//   Worker deployment is GATED behind APPLY_DEPLOY=1 (validate-only by
//   default: bundle guards + GET reads + route validation, no version upload).
//   Route creation/modification is GATED behind APPLY_ROUTE=1. By default this
//   script only validates the Worker and validates that a correct route ALREADY
//   exists (read-only). Setting APPLY_ROUTE=1 explicitly opts in to creating or
//   updating the route — this is the "separate permission" the task requires
//   for touching production routes.
//
// This script does NOT:
//   - modify the domacatcher-preview Worker, its routes, bindings or secrets
//   - enable ENABLE_INTELLIGENCE_LEDGER (the Ledger remains disabled)
//   - deploy migrations or change D1 data
//   - bypass any D3 policy or HTTP 402 handoff
//   - create or change any production route unless APPLY_ROUTE=1 is set
//
// The Worker is stateless: it needs no D1/KV bindings. Analytics use the
// DOMA_ANALYTICS_URL / DOMA_ANALYTICS_SECRET env vars (the same contract
// api/mcp.js uses); if unset, tool-call tracking is skipped rather than
// invented. The nodejs_compat flag is required for the bundle's external
// node:crypto / node:process / node:url imports.

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const ZONE_ID = process.env.CLOUDFLARE_ZONE_ID;
const WORKER_NAME = MAIN_MCP_WORKER_NAME;
// Two independent permissions (mirroring scripts/deploy-d3-dna-worker.mjs):
//   - APPLY_DEPLOY=1 uploads a Worker version + switches deployment. Without
//     it this script is VALIDATE-ONLY (bundle checks + GET reads + route
//     validation) and performs no Worker mutation. Previously running this
//     script always deployed; the gate prevents accidental production deploys.
//   - APPLY_ROUTE=1 creates/updates the zone routes. Neither implies the other.
const APPLY_DEPLOY = process.env.APPLY_DEPLOY === "1";
const APPLY_ROUTE = process.env.APPLY_ROUTE === "1";
const BASE = "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT_ID;
// DNA wrapper bundle: the main MCP Worker is deployed with withD3Edge()
// wrapping so every /api/mcp request passes a real D3 DNA check before the
// MCP handler runs. This is the ONLY bundle that must be deployed — the
// plain (non-DNA) bundle is built for comparison/tests only and must never
// reach production.
const BUNDLE_PATH = new URL("../dist/main-mcp-worker-dna.bundle.mjs", import.meta.url);
const BUNDLE_MANIFEST_PATH = new URL("../dist/main-mcp-worker-dna.bundle.manifest.json", import.meta.url);
const PLAIN_BUNDLE_PATH = new URL("../dist/main-mcp-worker.bundle.mjs", import.meta.url);

// --- Pre-flight route-config validation -------------------------------------

const routeConfigValidation = validateRouteConfig();
if (!routeConfigValidation.valid) {
  throw new Error("Invalid main MCP route config:\n" + routeConfigValidation.errors.join("\n"));
}

// Pre-check: the patterns we manage are ones we own.
for (const pattern of MAIN_MCP_ROUTE_PATTERNS) {
  if (!MAIN_MCP_ROUTE_PATTERNS.includes(pattern)) {
    throw new Error("Refusing to manage route for unknown pattern: " + pattern);
  }
}
// Pre-check: the exact pattern must not contain a wildcard.
if (MAIN_MCP_ROUTE_PATTERN_EXACT.includes("*")) {
  throw new Error("Refusing to manage route: exact pattern must not contain a wildcard");
}
// Pre-check: the wildcard pattern must end with "/*".
if (!MAIN_MCP_ROUTE_PATTERN_WILDCARD.endsWith("/*")) {
  throw new Error("Refusing to manage route: wildcard pattern must end with /*");
}
// Pre-check: the endpoint path must be captured by the routes.
if (!MAIN_MCP_ROUTE_PATTERNS.some((p) => routePatternCapturesPath(p, MAIN_MCP_PATH))) {
  throw new Error("Refusing to manage route: endpoint path " + MAIN_MCP_PATH + " is not captured by any pattern");
}
if (!MAIN_MCP_ROUTE_PATTERNS.some((p) => routePatternCapturesPath(p, MAIN_MCP_PATH + "/"))) {
  throw new Error("Refusing to manage route: nested path " + MAIN_MCP_PATH + "/ is not captured by any pattern");
}
// Pre-check: no protected path may be captured.
for (const protectedPath of MAIN_MCP_PROTECTED_PATHS) {
  if (MAIN_MCP_ROUTE_PATTERNS.some((p) => routePatternCapturesPath(p, protectedPath))) {
    throw new Error("Refusing to manage route: protected path " + protectedPath + " would be captured");
  }
}
// Pre-check: sibling path -other must NOT be captured.
if (MAIN_MCP_ROUTE_PATTERNS.some((p) => routePatternCapturesPath(p, MAIN_MCP_PATH + "-other"))) {
  throw new Error("Refusing to manage route: sibling path " + MAIN_MCP_PATH + "-other would be captured");
}

// --- Cloudflare API helpers -------------------------------------------------

async function request(path, options = {}) {
  const method = options.method || "GET";
  const url = path.startsWith("http") ? path : BASE + path;
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: "Bearer " + API_TOKEN,
      ...(options.body && typeof options.body === "string"
        ? { "Content-Type": "application/json" }
        : {}),
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(30000)
  });
  const raw = await response.text();
  let payload;
  try { payload = raw ? JSON.parse(raw) : {}; }
  catch { throw new Error("Cloudflare returned non-JSON (" + method + " " + path + ", status " + response.status + "): " + raw.slice(0, 800)); }
  if (!response.ok || payload.success === false) {
    throw new Error("Cloudflare API request failed (" + method + " " + path + ", status " + response.status + "): " +
      JSON.stringify(payload.errors || payload).slice(0, 1800));
  }
  return payload.result;
}

async function zoneRoutes() {
  if (!ZONE_ID) {
    throw new Error("Set CLOUDFLARE_ZONE_ID to read or manage zone Worker routes.");
  }
  const result = await request(
    "https://api.cloudflare.com/client/v4/zones/" + ZONE_ID + "/workers/routes",
    { method: "GET" }
  );
  return result;
}

// Gated: by default (APPLY_ROUTE not set) this only READS and VALIDATES that
// a correct route already exists (or reports the missing state). Setting
// APPLY_ROUTE=1 explicitly opts in to creating/updating routes.
//
// This function ONLY touches routes whose pattern is in MAIN_MCP_ROUTE_PATTERNS.
async function ensureRoute() {
  const routes = await zoneRoutes();
  const results = [];

  for (const pattern of MAIN_MCP_ROUTE_PATTERNS) {
    if (!MAIN_MCP_ROUTE_PATTERNS.includes(pattern)) {
      throw new Error("Refusing to manage route for unknown pattern: " + pattern);
    }

    const existing = (routes || []).find((route) => route.pattern === pattern);

    if (existing && existing.script === WORKER_NAME) {
      results.push({ pattern, action: "validated", routeId: existing.id, script: existing.script, changed: false });
      continue;
    }

    if (!APPLY_ROUTE) {
      if (existing && existing.script !== WORKER_NAME) {
        throw new Error(
          "A main MCP route (" + pattern + ") exists but points to " + existing.script +
          " (expected " + WORKER_NAME + "). Re-run with APPLY_ROUTE=1 to update it."
        );
      }
      results.push({ pattern, action: "missing", script: WORKER_NAME, changed: false,
        note: "No route exists for " + pattern + ". Set APPLY_ROUTE=1 to create it." });
      continue;
    }

    // APPLY_ROUTE=1: create or update this one pattern. Only routes in
    // MAIN_MCP_ROUTE_PATTERNS are ever touched.
    if (existing) {
      const updated = await request(
        "https://api.cloudflare.com/client/v4/zones/" + ZONE_ID + "/workers/routes/" + existing.id,
        { method: "PUT", body: JSON.stringify({ pattern, script: WORKER_NAME }) }
      );
      results.push({ pattern, action: "updated", routeId: updated.id || existing.id, script: updated.script, changed: true });
    } else {
      const created = await request(
        "https://api.cloudflare.com/client/v4/zones/" + ZONE_ID + "/workers/routes",
        { method: "POST", body: JSON.stringify({ pattern, script: WORKER_NAME }) }
      );
      results.push({ pattern, action: "created", routeId: created.id, pattern: created.pattern, script: created.script, changed: true });
    }
  }

  // Summary: aggregate across both patterns.
  const actions = results.map((r) => r.action);
  const changed = results.some((r) => r.changed);
  return {
    action: changed ? "applied" : (actions.includes("missing") ? "missing" : "validated"),
    patterns: results,
    pattern: MAIN_MCP_ROUTE_PATTERN_EXACT + ", " + MAIN_MCP_ROUTE_PATTERN_WILDCARD,
    script: WORKER_NAME,
    changed
  };
}

// --- Main ----------------------------------------------------------------

async function main() {
  if (!ACCOUNT_ID) throw new Error("Set CLOUDFLARE_ACCOUNT_ID repository secret.");
  if (!API_TOKEN) throw new Error("Set CLOUDFLARE_API_TOKEN repository secret.");
  // Secret values are never read from the environment or printed.
  assertNoDnaApiKeyInEnv();

  // 1. Load the bundled Worker module (NOT raw source).
  const bundleSource = await readFile(BUNDLE_PATH, "utf8");
  const manifest = JSON.parse(await readFile(BUNDLE_MANIFEST_PATH, "utf8"));

  // 2. Verify the bundle is a complete, self-contained Worker module.
  const codeOnly = bundleSource.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

  // Safety guard: the Worker must be Cloudflare-Worker-native — no Node-only
  // runtime imports except node:crypto / node:process / node:url (which Workers
  // provide via the nodejs_compat flag). No node:async_hooks / AsyncLocalStorage.
  const forbiddenImports = ["node:async_hooks", "node:fs", "node:path", "node:http", "node:https", "node:net", "node:stream", "node:buffer"];
  for (const importName of forbiddenImports) {
    const pattern = `from "${importName}"`;
    if (bundleSource.includes(pattern)) {
      throw new Error("Refusing deployment: Worker bundle contains forbidden Node-only import " + importName + ".");
    }
  }
  // Only reject actual AsyncLocalStorage usage (imports or instantiation),
  // not the word appearing in comments.
  if (codeOnly.includes("import { AsyncLocalStorage }") ||
      codeOnly.includes("import{AsyncLocalStorage}") ||
      codeOnly.includes("new AsyncLocalStorage")) {
    throw new Error("Refusing deployment: main MCP Worker must not use AsyncLocalStorage; use the MCP SDK's McpRequestContext instead.");
  }

  // Safety guard: the Worker must use the Cloudflare-Worker-compatible MCP handler.
  if (!bundleSource.includes("createMcpHandler")) {
    throw new Error("Refusing deployment: main MCP Worker missing createMcpHandler.");
  }
  if ((!bundleSource.includes("export default") && !bundleSource.includes("as default")) ||
      !bundleSource.includes("fetch(request, env")) {
    throw new Error("Refusing deployment: main MCP Worker must export a default fetch(request, env) handler.");
  }

  // Safety guard (BLOCKER 1): the deployed bundle MUST be the DNA wrapper bundle.
  // withD3Edge() must be present so every /api/mcp request passes a real D3 DNA
  // check before the MCP handler runs.
  if (!bundleSource.includes("withD3Edge")) {
    throw new Error("Refusing deployment: main MCP Worker bundle must be the DNA wrapper bundle (withD3Edge). Plain bundle detected — do NOT deploy a non-DNA main MCP Worker.");
  }

  // Safety guard: the bundle must contain the 14-tool DOMA CATCHER MCP handler.
  if (!bundleSource.includes("buildServer")) {
    throw new Error("Refusing deployment: main MCP Worker bundle missing buildServer (14-tool DOMA CATCHER MCP handler).");
  }
  if (!bundleSource.includes("registerTool")) {
    throw new Error("Refusing deployment: main MCP Worker bundle missing registerTool (MCP tool registration).");
  }

  // Cross-check: the plain bundle must NOT be what we are deploying.
  let plainBundleSource = "";
  try { plainBundleSource = await readFile(PLAIN_BUNDLE_PATH, "utf8"); } catch { /* plain bundle may not exist */ }
  if (plainBundleSource && plainBundleSource === bundleSource) {
    throw new Error("Refusing deployment: deployed bundle is identical to the plain (non-DNA) main MCP bundle. DNA wrapper bundle required.");
  }
  // The plain bundle must NOT contain withD3Edge (proving they are distinct bundles).
  if (plainBundleSource && plainBundleSource.includes("withD3Edge")) {
    throw new Error("Refusing deployment: plain main MCP bundle unexpectedly contains withD3Edge — bundles are not distinct.");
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

  // 3. Read existing Worker settings to preserve compatibility flags and verify
  //    the Worker is not already bound to D1/KV (it must stay stateless).
  let settings;
  const settingsResponse = await fetch(BASE + "/workers/scripts/" + WORKER_NAME + "/settings", {
    method: "GET",
    headers: { Authorization: "Bearer " + API_TOKEN },
    signal: AbortSignal.timeout(30000)
  });
  if (settingsResponse.status === 404) {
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
    const raw = await settingsResponse.text();
    let payload;
    try { payload = raw ? JSON.parse(raw) : {}; }
    catch { throw new Error("Cloudflare returned non-JSON from Worker settings: " + raw.slice(0, 600)); }
    if (!settingsResponse.ok || payload.success === false) {
      throw new Error("Cloudflare Worker settings query failed (" + settingsResponse.status + "): " +
        JSON.stringify(payload.errors || payload).slice(0, 1800));
    }
    settings = payload.result;
  }

  const bindings = Array.isArray(settings.bindings) ? settings.bindings : [];
  if (bindings.some((b) => b.name === "INTEL_DB" || b.name === "ENABLE_INTELLIGENCE_LEDGER")) {
    throw new Error("Refusing deployment: Intelligence Ledger binding or toggle detected on this Worker.");
  }
  if (bindings.some((b) => b.type === "d1" || b.type === "kv_namespace")) {
    throw new Error("Refusing deployment: main MCP Worker must remain stateless (no D1/KV bindings).");
  }

  // Preserve existing bindings, with required bindings overriding stale
  // same-name values. The DNA-wrapped bundle reads DNA_EXCLUDE_* from env,
  // so those plain_text bindings are REQUIRED here too (the standalone edge
  // deploy sets them on its own Worker; this Worker needs its own or the
  // X-Doma-MCP-Secret header would be forwarded to D3 on this path).
  //
  // Secrets: a version upload gets exactly its explicit bindings PLUS the
  // binding types named in metadata.keep_bindings, inherited from the
  // previous upload. Secret values are never returned by the API, so secrets
  // cannot be listed explicitly — keep_bindings naming the present secret
  // types (e.g. ["secret_text"] for DNA_API_KEY / DOMA_ANALYTICS_SECRET) is
  // what preserves them. Omitting it would silently drop every secret.
  // Secret values are never read, printed or logged (names only).
  const requiredBindings = [
    { name: D3_DNA_ENV.EXCLUDE_HEADERS, type: "plain_text", text: D3_DNA_EXCLUDE_HEADERS.join(",") },
    { name: D3_DNA_ENV.EXCLUDE_COOKIES, type: "plain_text", text: D3_DNA_EXCLUDE_COOKIES.join(",") }
  ];
  const plan = planVersionBindings(bindings, requiredBindings);
  const preservedBindings = plan.bindings;
  const existingBindingNames = new Set(plan.preservedNames);
  const dnaApiKeyPresentBefore = findBinding(bindings, D3_DNA_ENV.API_KEY)?.type === "secret_text";
  const dnaEnabledBefore = plainTextBindingValue(findBinding(bindings, D3_DNA_ENV.ENABLED));
  const dnaFailModeBefore = plainTextBindingValue(findBinding(bindings, D3_DNA_ENV.FAIL_MODE)) || "open (adapter default)";

  // Do not deploy or attach a production route when the adapter is explicitly disabled.
  if ((APPLY_DEPLOY || APPLY_ROUTE) && dnaEnabledBefore === "false") {
    throw new Error("Refusing main MCP mutation: DNA_ENABLED=false on " + WORKER_NAME +
      " disables the D3 adapter. Enable DNA before deploying or attaching production routes.");
  }

  // --- End of settings read / bindings preservation --

  // 4. Deploy the BUNDLED module with the nodejs_compat flag (required for the
  //    bundle's external node:crypto / node:process / node:url imports).
  const compatibilityFlags = Array.isArray(settings.compatibility_flags) ? settings.compatibility_flags : [];
  if (!compatibilityFlags.includes("nodejs_compat")) {
    compatibilityFlags.push("nodejs_compat");
  }

  const metadata = {
    main_module: "worker.js",
    compatibility_date: settings.compatibility_date || "2026-12-20",
    compatibility_flags: compatibilityFlags,
    usage_model: settings.usage_model || "standard",
    // Bindings: preserve all pre-existing bindings with required DNA
    // exclusions enforced. Secrets are inherited via keep_bindings (the
    // secret types present on the existing Worker) and never listed here.
    bindings: preservedBindings,
    keep_bindings: plan.keepBindings,
    annotations: {
      "workers/commit_sha": process.env.GITHUB_SHA || "manual",
      "workers/message": "Deploy CrytoEdge DOMA CATCHER main MCP (14-tool /api/mcp handler) as a separate stateless DNA-wrapped Worker (bundled); preserves existing bindings and secrets.",
      "workers/repository_url": "https://github.com/ogeth777/DOMACATCHER"
    }
  };

  // 5. Deploy mode — gated by APPLY_DEPLOY=1 only. Without it this run is
  //    validate-only: bundle guards + settings read above, route validation
  //    below, and NO Worker version upload or deployment switch.
  let deployResult = null;
  if (APPLY_DEPLOY) {
    const form = new FormData();
    form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
    form.append("worker.js", new Blob([bundleSource], { type: "application/javascript+module" }), "worker.js");

    // Bootstrap: when the Worker does not exist yet (settings returned 404),
    // create it with PUT /workers/scripts/{name} — the documented script
    // upload endpoint that works with "Workers Scripts: Edit" scope (the
    // scope the CI token has). The POST collection endpoint
    // (POST /workers/scripts) requires "Workers Admin" scope and 405s with
    // this token, so PUT on the specific script name is the correct
    // creation path here. PUT uploads the script AND creates the Worker
    // atomically with the first version at 100% traffic.
    if (settingsResponse.status === 404) {
      const createForm = new FormData();
      createForm.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
      createForm.append("worker.js", new Blob([bundleSource], { type: "application/javascript+module" }), "worker.js");
      const created = await request("/workers/scripts/" + WORKER_NAME, {
        method: "PUT",
        body: createForm
      });
      if (!created.id) throw new Error("Cloudflare did not return a Worker ID on first creation.");
      deployResult = {
        version: created.versions?.[0]?.id || null,
        versionNumber: created.versions?.[0]?.number || null,
        deployment: null,
        trafficPercent: 100,
        bootstrap: true,
        dnaApiKeyPresent: dnaApiKeyPresentBefore
      };
    } else {
    const version = await request("/workers/scripts/" + WORKER_NAME + "/versions", {
      method: "POST",
      body: form
    });
    if (!version.id) throw new Error("Cloudflare did not return a Worker version ID.");

    const deployment = await request("/workers/scripts/" + WORKER_NAME + "/deployments", {
      method: "POST",
      body: JSON.stringify({ strategy: "percentage", versions: [{ version_id: version.id, percentage: 100 }] })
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

    // Post-deployment verification: pre-existing bindings must have been
    // preserved (not silently dropped by the version upload) — INCLUDING
    // secret bindings, whose names the API returns (values are never compared
    // or printed).
    const afterSettings = await request("/workers/scripts/" + WORKER_NAME + "/settings");
    const afterBindings = afterSettings.bindings || [];
    const droppedBindingNames = missingBindingNames([...existingBindingNames], afterBindings);
    if (droppedBindingNames.length > 0) {
      throw new Error("Post-deployment verification failed: pre-existing bindings were silently dropped: " +
        droppedBindingNames.join(", ") + ". Existing configuration must be preserved.");
    }

    // Post-deployment route check: ensure the endpoint is reachable at the
    // canonical URL via Worker Routes. Read-only unless APPLY_ROUTE=1.
    const routeResult = await ensureRoute();

    // Deployment metadata verification: when Cloudflare returns the uploaded
    // version's annotations, the commit annotation must match this deploy's
    // expected source commit.
    const expectedSha = process.env.GITHUB_SHA || "manual";
    const deployedVersion = await request("/workers/scripts/" + WORKER_NAME + "/versions/" + version.id);
    const deployedSha = deployedVersion?.annotations?.["workers/commit_sha"];
    if (typeof deployedSha === "string" && deployedSha !== expectedSha) {
      throw new Error("Post-deployment verification failed: deployed version commit annotation " +
        deployedSha + " does not match expected source commit " + expectedSha + ".");
    }

    deployResult = {
      version: version.id,
      versionNumber: version.number,
      deployment: deployment.id,
      trafficPercent: liveVersion.percentage,
      route: routeResult,
      dnaApiKeyPresent: findBinding(afterBindings, D3_DNA_ENV.API_KEY)?.type === "secret_text"
    };
    } // end else (existing Worker)
  }

  // 6. Route validation (read-only unless APPLY_ROUTE=1 handled in ensureRoute).
  //    When APPLY_DEPLOY is not set, this still validates routes read-only so a
  //    validate-only run reports the true route state.
  let routeResult;
  if (ZONE_ID) {
    routeResult = await ensureRoute();

    // Post-route verification: re-query the zone routes and confirm BOTH main
    // MCP patterns exist and point to this Worker, and that the exact endpoint
    // address is captured by the configured routes.
    if (routeResult.action === "validated" || routeResult.action === "applied") {
      const routes = await zoneRoutes();
      const exact = (routes || []).find((r) => r.pattern === MAIN_MCP_ROUTE_PATTERN_EXACT);
      const wildcard = (routes || []).find((r) => r.pattern === MAIN_MCP_ROUTE_PATTERN_WILDCARD);
      if (!exact || exact.script !== WORKER_NAME) {
        throw new Error("Post-route verification failed: exact route " + MAIN_MCP_ROUTE_PATTERN_EXACT +
          " missing or points to " + (exact ? exact.script : "nothing") + ".");
      }
      if (!wildcard || wildcard.script !== WORKER_NAME) {
        throw new Error("Post-route verification failed: wildcard route " + MAIN_MCP_ROUTE_PATTERN_WILDCARD +
          " missing or points to " + (wildcard ? wildcard.script : "nothing") + ".");
      }
      // The endpoint must be captured by the configured routes.
      if (!MAIN_MCP_ROUTE_PATTERNS.some((p) => routePatternCapturesPath(p, MAIN_MCP_PATH))) {
        throw new Error("Post-route verification failed: endpoint " + MAIN_MCP_PATH + " not captured.");
      }
      if (!MAIN_MCP_ROUTE_PATTERNS.some((p) => routePatternCapturesPath(p, MAIN_MCP_PATH + "/"))) {
        throw new Error("Post-route verification failed: nested path " + MAIN_MCP_PATH + "/ not captured.");
      }
    }
  }

  console.log(JSON.stringify({
    worker: WORKER_NAME,
    endpoint: MAIN_MCP_ENDPOINT,
    bundle: "dist/main-mcp-worker-dna.bundle.mjs",
    manifest,
    applyDeploy: APPLY_DEPLOY,
    applyRoute: APPLY_ROUTE,
    dnaApiKeyPresentBefore,
    dnaEnabledBefore,
    dnaFailModeBefore,
    route: routeResult,
    deploy: deployResult
  }, null, 2));
}

main().catch((error) => {
  console.error("Main MCP Worker deploy failed:", error.message || error);
  process.exitCode = 1;
});
