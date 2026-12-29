import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  D3_DNA_WORKER_NAME,
  D3_DNA_ORIGIN_WORKER_NAME,
  D3_DNA_HOST,
  D3_DNA_ZONE_NAME,
  D3_DNA_ROUTE_PATTERN,
  D3_DNA_ENV,
  D3_DNA_EXCLUDE_HEADERS,
  D3_DNA_EXCLUDE_COOKIES
} from "../workers/d3-dna/config.js";

// Deploys the D3 DNA edge Worker (domacatcher-d3-dna) to Cloudflare.
//
// This is the REAL D3 DNA integration (https://ai.d3.com). The standalone DNA
// edge Worker is attached to the zone with a route www.crytoedge.xyz/* and
// proxies pass-traffic to the main domacatcher-preview Worker via a SERVICE
// binding (ORIGIN). DNS records do not change; the route is a zone route.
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
//      to 100% traffic, and writes the ORIGIN service binding. Does NOT touch
//      routes. This permission alone does NOT create or modify a route.
//
//   3. route mutation (APPLY_ROUTE=1):
//      Creates or updates the zone route www.crytoedge.xyz/* pointing at the
//      DNA edge Worker. Does NOT deploy or re-deploy the Worker. Requires the
//      Worker to already exist and be healthy.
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
// The Worker is stateless: it needs no D1/KV bindings. The ORIGIN service
// binding points at domacatcher-preview (worker-to-worker, no public hop).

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
async function validateRoute() {
  const routes = await zoneRoutes();
  const existing = (routes || []).find((route) => route.pattern === D3_DNA_ROUTE_PATTERN);

  if (existing && existing.script === WORKER_NAME) {
    return {
      pattern: D3_DNA_ROUTE_PATTERN,
      action: "validated",
      routeId: existing.id,
      script: existing.script,
      changed: false,
      verified: true,
      routesAfter: routes.filter((r) => r.pattern === D3_DNA_ROUTE_PATTERN).map((r) => ({ pattern: r.pattern, script: r.script }))
    };
  }
  if (existing && existing.script !== WORKER_NAME) {
    return {
      pattern: D3_DNA_ROUTE_PATTERN,
      action: "mismatch",
      routeId: existing.id,
      script: existing.script,
      expectedScript: WORKER_NAME,
      changed: false,
      verified: false,
      note: "A route for " + D3_DNA_ROUTE_PATTERN + " exists but points to " + existing.script + " (expected " + WORKER_NAME + "). Set APPLY_ROUTE=1 to update it."
    };
  }
  return {
    pattern: D3_DNA_ROUTE_PATTERN,
    action: "missing",
    script: WORKER_NAME,
    changed: false,
    verified: false,
    routesAfter: [],
    note: "No route exists for " + D3_DNA_ROUTE_PATTERN + ". Set APPLY_ROUTE=1 to create it."
  };
}

// Route mutation — gated by APPLY_ROUTE=1 only. Does NOT deploy.
async function applyRoute() {
  if (!APPLY_ROUTE) {
    throw new Error("Refusing route mutation: APPLY_ROUTE=1 is required to create or update a Cloudflare route.");
  }
  const routes = await zoneRoutes();
  const existing = (routes || []).find((route) => route.pattern === D3_DNA_ROUTE_PATTERN);

  if (existing) {
    const updated = await request(
      "/zones/" + ZONE_ID + "/workers/routes/" + existing.id,
      { method: "PUT", body: { pattern: D3_DNA_ROUTE_PATTERN, script: WORKER_NAME } }
    );
    // Post-mutation verification.
    const afterRoutes = await zoneRoutes();
    const dnaRoutes = (afterRoutes || []).filter((r) => r.pattern === D3_DNA_ROUTE_PATTERN);
    if (dnaRoutes.length !== 1) {
      throw new Error("Post-route verification failed: expected 1 D3 DNA route, found " + dnaRoutes.length + ".");
    }
    if (dnaRoutes[0].script !== WORKER_NAME) {
      throw new Error("Post-route verification failed: route points to " + dnaRoutes[0].script + ", expected " + WORKER_NAME + ".");
    }
    return {
      pattern: D3_DNA_ROUTE_PATTERN,
      action: "updated",
      routeId: updated.id || existing.id,
      script: dnaRoutes[0].script,
      changed: true,
      verified: true,
      routesAfter: dnaRoutes.map((r) => ({ pattern: r.pattern, script: r.script }))
    };
  }
  const created = await request(
    "/zones/" + ZONE_ID + "/workers/routes",
    { method: "POST", body: { pattern: D3_DNA_ROUTE_PATTERN, script: WORKER_NAME } }
  );
  const afterRoutes = await zoneRoutes();
  const dnaRoutes = (afterRoutes || []).filter((r) => r.pattern === D3_DNA_ROUTE_PATTERN);
  if (dnaRoutes.length !== 1 || dnaRoutes[0].script !== WORKER_NAME) {
    throw new Error("Post-route verification failed after create: route not correctly applied.");
  }
  return {
    pattern: D3_DNA_ROUTE_PATTERN,
    action: "created",
    routeId: created.id,
    pattern: created.pattern,
    script: dnaRoutes[0].script,
    changed: true,
    verified: true,
    routesAfter: dnaRoutes.map((r) => ({ pattern: r.pattern, script: r.script }))
  };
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

function assertStateless(bindings) {
  const list = Array.isArray(bindings) ? bindings : [];
  if (list.some((b) => b.type === "d1" || b.type === "kv_namespace")) {
    throw new Error("Refusing deployment: D3 DNA edge Worker must remain stateless (no D1/KV bindings).");
  }
  if (list.some((b) => b.name === "INTEL_DB" || b.name === "ENABLE_INTELLIGENCE_LEDGER")) {
    throw new Error("Refusing deployment: Intelligence Ledger binding or toggle detected on D3 DNA Worker.");
  }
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

  // Preserve existing non-secret bindings so existing configuration is never
  // silently dropped. We carry forward all pre-existing non-secret bindings
  // and merge in the required D3 DNA bindings (deduped by name). Secret
  // values are never read or printed.
  const existingNonSecretBindings = (settings.bindings || []).filter((b) => b.type !== "secret_text");
  const existingBindingNames = new Set(existingNonSecretBindings.map((b) => b.name));
  const requiredBindings = [
    { name: "ORIGIN", type: "service", service: D3_DNA_ORIGIN_WORKER_NAME },
    { name: "DNA_EXCLUDE_HEADERS", type: "plain_text", value: D3_DNA_EXCLUDE_HEADERS.join(",") },
    { name: "DNA_EXCLUDE_COOKIES", type: "plain_text", value: D3_DNA_EXCLUDE_COOKIES.join(",") }
  ];
  const preservedBindings = [...existingNonSecretBindings];
  for (const required of requiredBindings) {
    if (!existingBindingNames.has(required.name)) {
      preservedBindings.push(required);
      existingBindingNames.add(required.name);
    }
  }

  // Preserve existing secret_text bindings using Cloudflare's documented
  // keep_bindings mechanism. Per the official Cloudflare docs
  // (https://developers.cloudflare.com/workers/configuration/multipart-upload-metadata/),
  // `keep_bindings` is an array of binding TYPES to preserve from the most
  // recently uploaded Worker version without re-supplying their values.
  // Passing ["secret_text"] preserves existing secrets (e.g. DNA_API_KEY)
  // during code-only uploads. WITHOUT this, uploading a new version via the
  // multipart REST API can silently drop existing secrets. Secret VALUES
  // are never read, printed or logged — only the binding type is specified,
  // and Cloudflare preserves the encrypted values server-side.
  const secretBindingNames = (settings.bindings || [])
    .filter((b) => b.type === "secret_text")
    .map((b) => b.name)
    .sort();
  const keepBindings = ["secret_text"];

  const compatibilityFlags = Array.isArray(settings.compatibility_flags) ? settings.compatibility_flags : [];
  if (!compatibilityFlags.includes("nodejs_compat")) {
    compatibilityFlags.push("nodejs_compat");
  }

  const metadata = {
    main_module: "worker.js",
    compatibility_date: settings.compatibility_date || "2026-12-20",
    compatibility_flags: compatibilityFlags,
    usage_model: settings.usage_model || "standard",
    // Bindings: preserved existing + required D3 DNA bindings (deduped).
    // Secret_text bindings are NOT listed here (their values must never be
    // supplied); they are preserved via keep_bindings below.
    bindings: preservedBindings,
    // keep_bindings: Cloudflare documented secret preservation mechanism for
    // multipart version uploads. Preserves existing secret_text bindings
    // (e.g. DNA_API_KEY) from the previous version without re-supplying
    // values. Without this, a code-only upload can drop existing secrets.
    keep_bindings: keepBindings,
    annotations: {
      "workers/commit_sha": process.env.GITHUB_SHA || "manual",
      "workers/message": "Deploy D3 DNA edge Worker in front of CrytoEdge origin (real D3 DNA integration). Pre-existing non-secret bindings preserved; existing secrets preserved via keep_bindings=[\"secret_text\"].",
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
  if (!deployedExcludeHeaders || !deployedExcludeHeaders.value) {
    throw new Error("Post-deployment verification failed: DNA_EXCLUDE_HEADERS env var not found on deployed Worker.");
  }
  const deployedExcludeCookies = deployedBindings.find((b) => b.name === "DNA_EXCLUDE_COOKIES");
  if (!deployedExcludeCookies || !deployedExcludeCookies.value) {
    throw new Error("Post-deployment verification failed: DNA_EXCLUDE_COOKIES env var not found on deployed Worker.");
  }
  // Verify the deployed values match the configured exclusions.
  if (deployedExcludeHeaders.value !== D3_DNA_EXCLUDE_HEADERS.join(",")) {
    throw new Error("Post-deployment verification failed: DNA_EXCLUDE_HEADERS value mismatch. Expected " + D3_DNA_EXCLUDE_HEADERS.join(",") + ", got " + deployedExcludeHeaders.value);
  }
  if (deployedExcludeCookies.value !== D3_DNA_EXCLUDE_COOKIES.join(",")) {
    throw new Error("Post-deployment verification failed: DNA_EXCLUDE_COOKIES value mismatch. Expected " + D3_DNA_EXCLUDE_COOKIES.join(",") + ", got " + deployedExcludeCookies.value);
  }

  // Post-deployment verification: pre-existing non-secret bindings must have
  // been preserved (not silently dropped). Compare binding NAMES before vs
  // after. Secret values are never compared or printed.
  const afterNonSecretBindings = deployedBindings.filter((b) => b.type !== "secret_text");
  const afterBindingNames = new Set(afterNonSecretBindings.map((b) => b.name));
  const droppedBindingNames = [...existingBindingNames].filter((name) => !afterBindingNames.has(name));
  if (droppedBindingNames.length > 0) {
    throw new Error("Post-deployment verification failed: pre-existing bindings were silently dropped: " +
      droppedBindingNames.join(", ") + ". Existing configuration must be preserved.");
  }

  // Post-deployment verification: secret_text bindings must have survived the
  // version upload (preserved via keep_bindings). Cloudflare does NOT return
  // secret values, but it DOES return the binding NAME and TYPE (secret_text)
  // in the settings response. Compare the set of secret_text binding NAMES
  // before vs after — if any pre-existing secret (e.g. DNA_API_KEY) was
  // dropped, the deployment must fail. Secret values are never read, printed
  // or logged.
  const afterSecretBindings = deployedBindings.filter((b) => b.type === "secret_text");
  const afterSecretNames = new Set(afterSecretBindings.map((b) => b.name));
  const droppedSecretNames = secretBindingNames.filter((name) => !afterSecretNames.has(name));
  if (droppedSecretNames.length > 0) {
    throw new Error("Post-deployment verification failed: pre-existing secrets were silently dropped: " +
      droppedSecretNames.join(", ") + ". Existing secrets must be preserved via keep_bindings.");
  }

  return {
    version: version.id,
    versionNumber: version.number,
    deployment: deployment.id,
    trafficPercent: liveVersion.percentage,
    compatibilityFlags,
    bindings: [{ name: "ORIGIN", type: "service", service: D3_DNA_ORIGIN_WORKER_NAME }],
    bindingsPreserved: existingBindingNames.size,
    bindingsPreservedNames: [...existingBindingNames].sort(),
    secretsPreserved: secretBindingNames.length,
    secretsPreservedNames: secretBindingNames,
    keepBindings: keepBindings
  };
}

async function main() {
  // 1. Load and validate the bundle (local, always — no Cloudflare calls).
  const { bundleSource, manifest } = await validateBundle();

  // 2. Read existing Worker settings (GET only, always).
  // workerSettings() throws on any non-404 error — only 404 means "not found".
  const settingsResult = await workerSettings();
  const settings = settingsResult.settings || null;

  const preDeployState = {
    workerExists: !!settings,
    bindings: settings?.bindings || [],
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
      script: WORKER_NAME,
      changed: false,
      verified: false,
      note: "CLOUDFLARE_ZONE_ID not set — route not checked. The endpoint will be reachable only after a route is created (APPLY_ROUTE=1 with CLOUDFLARE_ZONE_ID)."
    };
  }

  console.log(JSON.stringify({
    worker: WORKER_NAME,
    originWorker: D3_DNA_ORIGIN_WORKER_NAME,
    host: D3_DNA_HOST,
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
    secretsPreserved: deployResult?.secretsPreserved || 0,
    secretsPreservedNames: deployResult?.secretsPreservedNames || [],
    keepBindings: deployResult?.keepBindings || [],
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
      ? "D3 DNA edge Worker deployed (APPLY_DEPLOY=1). Set DNA_API_KEY as a Worker secret to activate DNA. Route was NOT modified by this deploy."
      : "Validated D3 DNA edge Worker (read-only). No Cloudflare mutation performed. Set APPLY_DEPLOY=1 to deploy and APPLY_ROUTE=1 to create/update the route."
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
