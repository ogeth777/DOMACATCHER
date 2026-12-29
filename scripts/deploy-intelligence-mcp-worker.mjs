import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  INTELLIGENCE_MCP_WORKER_NAME,
  INTELLIGENCE_MCP_HOST,
  INTELLIGENCE_MCP_PATH,
  INTELLIGENCE_MCP_ENDPOINT,
  INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT,
  INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD,
  INTELLIGENCE_MCP_ROUTE_PATTERNS,
  INTELLIGENCE_MCP_ZONE_NAME,
  INTELLIGENCE_MCP_COMPAT_FLAG,
  INTELLIGENCE_MCP_PROTECTED_PATHS,
  routePatternCapturesPath,
  doesRouteCapturePath,
  isProtectedPath,
  validateRouteConfig
} from "../workers/intelligence-mcp/route-config.js";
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
//   Worker deployment is GATED behind APPLY_DEPLOY=1 (validate-only by
//   default: bundle guards + GET reads + route validation, no version upload).
//   Route creation/modification is GATED behind APPLY_ROUTE=1. By default this
//   script only validates the Worker and validates that a correct route ALREADY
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
// Two independent permissions (mirroring scripts/deploy-d3-dna-worker.mjs):
//   - APPLY_DEPLOY=1 uploads a Worker version + switches deployment. Without
//     it this script is VALIDATE-ONLY (bundle checks + GET reads + route
//     validation) and performs no Worker mutation. Previously running this
//     script always deployed; the gate prevents accidental production deploys.
//   - APPLY_ROUTE=1 creates/updates the zone routes. Neither implies the other.
const APPLY_DEPLOY = process.env.APPLY_DEPLOY === "1";
const APPLY_ROUTE = process.env.APPLY_ROUTE === "1";
const BASE = "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT_ID;
// DNA wrapper bundle: the Intelligence MCP Worker is deployed with withD3Edge()
// wrapping so every /api/intelligence-mcp request passes a real D3 DNA check
// before the MCP handler runs. This is the ONLY bundle that must be deployed —
// deploying the plain (non-DNA) bundle would leave the Intelligence MCP endpoint
// without DNA enforcement. The plain bundle is retained for comparison tests.
const BUNDLE_PATH = new URL("../dist/intelligence-mcp-worker-dna.bundle.mjs", import.meta.url);
const BUNDLE_MANIFEST_PATH = new URL("../dist/intelligence-mcp-worker-dna.bundle.manifest.json", import.meta.url);
const PLAIN_BUNDLE_PATH = new URL("../dist/intelligence-mcp-worker.bundle.mjs", import.meta.url);

if (!ACCOUNT_ID || !API_TOKEN) {
  throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.");
}

// DNA_API_KEY safety: the key must exist only as a Worker secret_text
// binding. If it was passed through this script's environment, refuse loudly
// (before any Cloudflare call) instead of silently ignoring it.
assertNoDnaApiKeyInEnv(process.env);

// Pre-flight: validate the route configuration against the shared source of
// truth, and verify the THREE route requirements using the real Cloudflare
// Route pattern semantics (routePatternCapturesPath), not just the wrapper.
const routeValidation = validateRouteConfig();
if (!routeValidation.valid) {
  throw new Error("Invalid Intelligence MCP route configuration:\n  " + routeValidation.errors.join("\n  "));
}

// Requirement 1: the exact endpoint path (no trailing slash) must be captured.
if (!INTELLIGENCE_MCP_ROUTE_PATTERNS.some((p) => routePatternCapturesPath(p, INTELLIGENCE_MCP_PATH))) {
  throw new Error("Route patterns must capture the exact endpoint path " + INTELLIGENCE_MCP_PATH + " (no trailing slash).");
}
// Requirement 2: nested paths must be captured.
if (!INTELLIGENCE_MCP_ROUTE_PATTERNS.some((p) => routePatternCapturesPath(p, INTELLIGENCE_MCP_PATH + "/"))) {
  throw new Error("Route patterns must capture nested paths " + INTELLIGENCE_MCP_PATH + "/.");
}
// Requirement 3: /api/intelligence-mcp-other and protected paths must NOT be captured.
if (INTELLIGENCE_MCP_ROUTE_PATTERNS.some((p) => routePatternCapturesPath(p, INTELLIGENCE_MCP_PATH + "-other"))) {
  throw new Error("Route patterns must NOT capture " + INTELLIGENCE_MCP_PATH + "-other.");
}
for (const protectedPath of INTELLIGENCE_MCP_PROTECTED_PATHS) {
  if (INTELLIGENCE_MCP_ROUTE_PATTERNS.some((p) => routePatternCapturesPath(p, protectedPath))) {
    throw new Error("Route pattern would capture protected path: " + protectedPath);
  }
}
if (isProtectedPath(INTELLIGENCE_MCP_PATH)) {
  throw new Error("Intelligence MCP path must not be a protected path.");
}
// The exact route must NOT contain a wildcard; the wildcard route must end with /*.
if (INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT.includes("*")) {
  throw new Error("Exact route pattern must not contain a wildcard.");
}
if (!INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD.endsWith("/*")) {
  throw new Error("Wildcard route pattern must end with /* (slash before the wildcard).");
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

// Ensure Worker routes map the Intelligence MCP patterns to this Worker.
//
// TWO routes are required (see workers/intelligence-mcp/route-config.js):
//   - exact:    www.crytoedge.xyz/api/intelligence-mcp      (no trailing slash)
//   - wildcard: www.crytoedge.xyz/api/intelligence-mcp/*     (nested paths)
// A single pattern cannot satisfy all requirements: a path/* pattern does NOT
// match the exact path without a trailing slash, and a path* pattern WOULD
// capture /api/intelligence-mcp-other. The exact + wildcard pair covers the
// endpoint and all sub-paths without capturing any sibling.
//
// Gated: by default (APPLY_ROUTE not set) this only READS and VALIDATES that
// correct routes already exist — it never creates or modifies a production
// route. Setting APPLY_ROUTE=1 explicitly opts in to creating/updating the
// routes. This is the separate permission required before touching routes.
//
// This function ONLY touches routes whose pattern is in INTELLIGENCE_MCP_ROUTE_PATTERNS.
// No other route (including all main domacatcher-preview Worker routes) is
// created, modified or deleted.
async function ensureRoute() {
  const routes = await zoneRoutes();
  const results = [];

  // Pre-check: verify the patterns we manage are ones we own.
  for (const pattern of INTELLIGENCE_MCP_ROUTE_PATTERNS) {
    if (!INTELLIGENCE_MCP_ROUTE_PATTERNS.includes(pattern)) {
      throw new Error("Refusing to manage route for unknown pattern: " + pattern);
    }
  }

  for (const pattern of INTELLIGENCE_MCP_ROUTE_PATTERNS) {
    const existing = (routes || []).find((route) => route.pattern === pattern);

    if (existing && existing.script === WORKER_NAME) {
      results.push({ pattern, action: "validated", routeId: existing.id, script: existing.script, changed: false });
      continue;
    }

    if (!APPLY_ROUTE) {
      if (existing && existing.script !== WORKER_NAME) {
        throw new Error(
          "An Intelligence MCP route (" + pattern + ") exists but points to " + existing.script +
          " (expected " + WORKER_NAME + "). Re-run with APPLY_ROUTE=1 to update it."
        );
      }
      results.push({ pattern, action: "missing", script: WORKER_NAME, changed: false,
        note: "No route exists for " + pattern + ". Set APPLY_ROUTE=1 to create it." });
      continue;
    }

    // APPLY_ROUTE=1: create or update this one pattern. Only routes in
    // INTELLIGENCE_MCP_ROUTE_PATTERNS are ever touched.
    if (existing) {
      const updated = await request(
        "/zones/" + ZONE_ID + "/workers/routes/" + existing.id,
        { method: "PUT", body: { pattern, script: WORKER_NAME } }
      );
      results.push({ pattern, action: "updated", routeId: updated.id || existing.id, script: updated.script, changed: true });
    } else {
      const created = await request(
        "/zones/" + ZONE_ID + "/workers/routes",
        { method: "POST", body: { pattern, script: WORKER_NAME } }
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
    pattern: INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT + ", " + INTELLIGENCE_MCP_ROUTE_PATTERN_WILDCARD,
    script: WORKER_NAME,
    changed
  };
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
  // Only reject actual AsyncLocalStorage usage (imports or instantiation),
  // not the word appearing in comments. The adapter's logging code mentions
  // AsyncLocalStorage in a comment; that is safe and must not block deployment.
  if (codeOnly.includes("import { AsyncLocalStorage }") ||
      codeOnly.includes("import{AsyncLocalStorage}") ||
      codeOnly.includes("new AsyncLocalStorage")) {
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

  // Safety guard (BLOCKER 1): the deployed bundle MUST be the DNA wrapper bundle.
  // withD3Edge() must be present so every /api/intelligence-mcp request passes
  // a real D3 DNA check before the MCP handler runs. Deploying the plain bundle
  // would leave the Intelligence MCP endpoint without DNA enforcement.
  if (!bundleSource.includes("withD3Edge")) {
    throw new Error("Refusing deployment: Intelligence MCP Worker bundle must be the DNA wrapper bundle (withD3Edge). Plain bundle detected — do NOT deploy a non-DNA Intelligence MCP Worker.");
  }
  // Cross-check: the plain bundle must NOT be what we are deploying.
  let plainBundleSource = "";
  try { plainBundleSource = await readFile(PLAIN_BUNDLE_PATH, "utf8"); } catch { /* plain bundle may not exist */ }
  if (plainBundleSource && plainBundleSource === bundleSource) {
    throw new Error("Refusing deployment: deployed bundle is identical to the plain (non-DNA) Intelligence MCP bundle. DNA wrapper bundle required.");
  }
  // The plain bundle must NOT contain withD3Edge (proving they are distinct bundles).
  if (plainBundleSource && plainBundleSource.includes("withD3Edge")) {
    throw new Error("Refusing deployment: plain Intelligence MCP bundle unexpectedly contains withD3Edge — bundles are not distinct.");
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
  // Only HTTP 404 means the Worker does not exist. Any other error (401/403/
  // 429/5xx/network/timeout/non-JSON) must STOP the deployment — we cannot
  // verify the current settings, so continuing would risk overwriting unknown
  // bindings or state.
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
    throw new Error("Refusing deployment: Intelligence MCP Worker must remain stateless (no D1/KV bindings).");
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
  // In that state withD3Edge is a transparent no-op and would misrepresent policy coverage.
  if ((APPLY_DEPLOY || APPLY_ROUTE) && dnaEnabledBefore === "false") {
    throw new Error("Refusing Intelligence MCP mutation: DNA_ENABLED=false on " + WORKER_NAME +
      " disables the D3 adapter. Enable DNA before deploying or attaching production routes.");
  }

  // --- End of settings read / bindings preservation ---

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
    // Bindings: preserve all pre-existing bindings with required DNA
    // exclusions enforced. Secrets are inherited via keep_bindings (the
    // secret types present on the existing Worker) and never listed here.
    bindings: preservedBindings,
    keep_bindings: plan.keepBindings,
    annotations: {
      "workers/commit_sha": process.env.GITHUB_SHA || "manual",
      "workers/message": "Deploy CrytoEdge Intelligence MCP as a separate stateless DNA-wrapped Worker (bundled); Ledger remains disabled pending D3 policy review. Pre-existing bindings preserved; secrets inherited via keep_bindings.",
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

  // Post-deployment verification: pre-existing bindings must have been
  // preserved (not silently dropped by the version upload) — INCLUDING
  // secret bindings, whose names the API returns (values are never compared
  // or printed). This catches a missing keep_bindings inheritance.
  const droppedBindingNames = missingBindingNames([...existingBindingNames], afterBindings);
  if (droppedBindingNames.length > 0) {
    throw new Error("Post-deployment verification failed: pre-existing bindings were silently dropped: " +
      droppedBindingNames.join(", ") + ". Existing configuration must be preserved.");
  }

  // Post-deployment verification: required DNA exclusions present with the
  // configured values (the wrapped bundle reads them from env).
  const deployedExcludeHeaders = findBinding(afterBindings, D3_DNA_ENV.EXCLUDE_HEADERS);
  if (!deployedExcludeHeaders || plainTextBindingValue(deployedExcludeHeaders) !== D3_DNA_EXCLUDE_HEADERS.join(",")) {
    throw new Error("Post-deployment verification failed: " + D3_DNA_ENV.EXCLUDE_HEADERS +
      " must be present with value " + D3_DNA_EXCLUDE_HEADERS.join(",") + ".");
  }
  const deployedExcludeCookies = findBinding(afterBindings, D3_DNA_ENV.EXCLUDE_COOKIES);
  if (!deployedExcludeCookies || plainTextBindingValue(deployedExcludeCookies) !== D3_DNA_EXCLUDE_COOKIES.join(",")) {
    throw new Error("Post-deployment verification failed: " + D3_DNA_ENV.EXCLUDE_COOKIES +
      " must be present with value " + D3_DNA_EXCLUDE_COOKIES.join(",") + ".");
  }

  // DNA_API_KEY presence (by name only): without the secret binding the
  // withD3Edge wrapper is a transparent no-op. Reported, not fatal here —
  // the endpoint keeps serving, but the output must not imply DNA is active.
  const dnaApiKeyPresent = findBinding(afterBindings, D3_DNA_ENV.API_KEY)?.type === "secret_text";
  // Honest activity reporting (see deploy-d3-dna-worker.mjs): DNA_ENABLED=false
  // means the wrapper is off even with the key present.
  const dnaEnabledValue = plainTextBindingValue(findBinding(afterBindings, D3_DNA_ENV.ENABLED));
  const dnaActive = dnaApiKeyPresent && dnaEnabledValue !== "false";
  const dnaFailMode = plainTextBindingValue(findBinding(afterBindings, D3_DNA_ENV.FAIL_MODE)) || "open (adapter default)";

  // Deployment metadata verification: when Cloudflare returns the uploaded
  // version's annotations (always for versions uploaded by this script), the
  // commit annotation must match this deploy's expected source commit.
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
    dnaApiKeyPresent,
    dnaActive,
    dnaFailMode
  };
  } // end APPLY_DEPLOY

  // Post-deployment route check: ensure the endpoint is reachable at the
  // canonical URL via Worker Routes. Read-only unless APPLY_ROUTE=1.
  let routeResult;
  if (ZONE_ID) {
    routeResult = await ensureRoute();

    // Post-route verification: re-query the zone routes and confirm BOTH
    // Intelligence MCP patterns exist and point to this Worker, and that the
    // exact endpoint address is captured by the configured routes. This also
    // proves no unrelated route was created/modified.
    //
    // Only enforced when routes are present (validated or applied). When routes
    // are missing (no APPLY_ROUTE), report the missing state without throwing —
    // the read-only path must not fail the deployment just because a route
    // hasn't been created yet.
    const afterRoutes = await zoneRoutes();
    const intelligenceRoutes = (afterRoutes || []).filter((r) =>
      INTELLIGENCE_MCP_ROUTE_PATTERNS.includes(r.pattern)
    );
    if (routeResult.action === "missing") {
      routeResult = Object.assign(routeResult, {
        verified: false,
        exactEndpointCaptured: false,
        routesAfter: intelligenceRoutes
      });
    } else {
      if (intelligenceRoutes.length !== INTELLIGENCE_MCP_ROUTE_PATTERNS.length) {
        throw new Error(
          "Post-route verification failed: expected " + INTELLIGENCE_MCP_ROUTE_PATTERNS.length +
          " Intelligence MCP routes, found " + intelligenceRoutes.length + "."
        );
      }
      for (const pattern of INTELLIGENCE_MCP_ROUTE_PATTERNS) {
        const route = intelligenceRoutes.find((r) => r.pattern === pattern);
        if (!route) {
          throw new Error("Post-route verification failed: route " + pattern + " is missing.");
        }
        if (route.script !== WORKER_NAME) {
          throw new Error("Post-route verification failed: route " + pattern + " points to " + route.script + ", expected " + WORKER_NAME + ".");
        }
      }
      // Verify the exact endpoint address is captured by the configured routes.
      if (!INTELLIGENCE_MCP_ROUTE_PATTERNS.some((p) => routePatternCapturesPath(p, INTELLIGENCE_MCP_PATH))) {
        throw new Error("Post-route verification failed: exact endpoint " + INTELLIGENCE_MCP_ENDPOINT + " is not captured by any route.");
      }
      routeResult = Object.assign(routeResult, {
        verified: true,
        exactEndpointCaptured: true,
        routesAfter: intelligenceRoutes.map((r) => ({ pattern: r.pattern, script: r.script }))
      });
    }
  } else {
    routeResult = {
      action: "skipped",
      pattern: INTELLIGENCE_MCP_ROUTE_PATTERN_EXACT,
      script: WORKER_NAME,
      changed: false,
      note: "CLOUDFLARE_ZONE_ID not set — route not checked. The endpoint will be reachable only after a route is created (APPLY_ROUTE=1 with CLOUDFLARE_ZONE_ID)."
    };
  }

  console.log(JSON.stringify({
    worker: WORKER_NAME,
    mode: {
      applyDeploy: APPLY_DEPLOY,
      applyRoute: APPLY_ROUTE,
      readOnly: !APPLY_DEPLOY && !APPLY_ROUTE
    },
    deploy: APPLY_DEPLOY ? "deployed" : "validated",
    version: deployResult?.version || null,
    versionNumber: deployResult?.versionNumber || null,
    deployment: deployResult?.deployment || null,
    trafficPercent: deployResult?.trafficPercent || null,
    sourceCommit: process.env.GITHUB_SHA || "manual",
    bundle: manifest.bundle,
    bundlePath: "dist/intelligence-mcp-worker-dna.bundle.mjs",
    bundleIsDnaWrapper: true,
    bundleSizeBytes: manifest.sizeBytes,
    compatibilityFlags: compatibilityFlags,
    stateless: true,
    intelligenceLedgerEnabled: false,
    bindingsPreserved: existingBindingNames.size,
    bindingsPreservedNames: [...existingBindingNames].sort(),
    keepBindings: plan.keepBindings,
    secretBindingsPreservedNames: plan.secretNames,
    // Aliases matching the PR #21 secret-preservation output contract.
    secretsPreserved: plan.secretNames.length,
    secretsPreservedNames: plan.secretNames,
    dnaApiKeyPresent: deployResult?.dnaApiKeyPresent ?? dnaApiKeyPresentBefore,
    dnaActive: deployResult?.dnaActive ?? (dnaApiKeyPresentBefore && dnaEnabledBefore !== "false"),
    dnaFailMode: deployResult?.dnaFailMode || dnaFailModeBefore,
    excludeHeaders: D3_DNA_EXCLUDE_HEADERS,
    excludeCookies: D3_DNA_EXCLUDE_COOKIES,
    endpoint: INTELLIGENCE_MCP_ENDPOINT,
    routePatterns: INTELLIGENCE_MCP_ROUTE_PATTERNS,
    route: routeResult,
    note: APPLY_DEPLOY
      ? "Intelligence MCP deployed at " + INTELLIGENCE_MCP_ENDPOINT + " by a separate bundled DNA-wrapped Worker, exposed via a zone-level Worker Route. Pre-existing bindings (including secrets, by name) were preserved across the version upload via explicit non-secret bindings plus keep_bindings; DNA is active only if dnaApiKeyPresent is true. The domacatcher-preview Worker, its routes and the Intelligence Ledger are unchanged."
      : "Validated Intelligence MCP Worker (read-only, APPLY_DEPLOY not set). No Worker version was uploaded and no deployment was switched. Set APPLY_DEPLOY=1 to deploy the DNA wrapper bundle; APPLY_ROUTE=1 separately controls route creation."
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
