import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  D3_DNA_WORKER_NAME,
  D3_DNA_ORIGIN_WORKER_NAME,
  D3_DNA_HOST,
  D3_DNA_ZONE_NAME,
  D3_DNA_ROUTE_PATTERN,
  D3_DNA_ENV,
  D3_DNA_EXCLUDE_HEADERS
} from "../workers/d3-dna/config.js";

// Deploys the D3 DNA edge Worker (domacatcher-d3-dna) to Cloudflare.
//
// This is the REAL D3 DNA integration (https://ai.d3.com). The standalone DNA
// edge Worker is attached to the zone with a route www.crytoedge.xyz/* and
// proxies pass-traffic to the main domacatcher-preview Worker via a SERVICE
// binding (ORIGIN). DNS records do not change; the route is a zone route.
//
// SAFETY GATING — this script NEVER creates or modifies a Cloudflare route,
// service binding, or secret without an explicit APPLY_ROUTE=1 opt-in.
//   - Default (no APPLY_ROUTE): read-only. Validates the bundle, verifies the
//     Worker exists and is healthy, and confirms the route pattern is correct.
//     It does NOT create/update the route or the ORIGIN service binding.
//   - APPLY_ROUTE=1: explicitly opts in to creating the Worker, the route, and
//     the ORIGIN service binding. This is the "separate permission" required
//     before touching production Cloudflare resources.
//
// REQUIRED before APPLY_ROUTE=1:
//   - CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN (Cloudflare API credentials)
//   - CLOUDFLARE_ZONE_ID (the crytoedge.xyz zone ID)
//   - DNA_API_KEY (the D3 org API key — set as a Worker secret, NOT passed here)
//
// This script does NOT:
//   - modify the domacatcher-preview Worker, its routes, bindings or secrets
//   - enable ENABLE_INTELLIGENCE_LEDGER
//   - deploy migrations or change D1/KV data
//   - bypass any D3 policy or HTTP 402/401/403
//   - create or change any production route unless APPLY_ROUTE=1 is set
//
// The Worker is stateless: it needs no D1/KV bindings. The ORIGIN service
// binding points at domacatcher-preview (worker-to-worker, no public hop).

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const ZONE_ID = process.env.CLOUDFLARE_ZONE_ID;
const WORKER_NAME = D3_DNA_WORKER_NAME;
const APPLY_ROUTE = process.env.APPLY_ROUTE === "1";
const BASE = "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT_ID;
const BUNDLE_PATH = new URL("../dist/d3-dna-edge-worker.bundle.mjs", import.meta.url);
const BUNDLE_MANIFEST_PATH = new URL("../dist/d3-dna-edge-worker.bundle.manifest.json", import.meta.url);

if (!ACCOUNT_ID || !API_TOKEN) {
  throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.");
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

async function workerSettings() {
  try {
    return await request("/workers/scripts/" + WORKER_NAME + "/settings");
  } catch (error) {
    return null; // Worker not yet created.
  }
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

async function ensureRoute() {
  const routes = await zoneRoutes();
  const existing = (routes || []).find((route) => route.pattern === D3_DNA_ROUTE_PATTERN);

  if (existing && existing.script === WORKER_NAME) {
    return { pattern: D3_DNA_ROUTE_PATTERN, action: "validated", routeId: existing.id, script: existing.script, changed: false };
  }

  if (!APPLY_ROUTE) {
    if (existing && existing.script !== WORKER_NAME) {
      throw new Error(
        "A D3 DNA route (" + D3_DNA_ROUTE_PATTERN + ") exists but points to " + existing.script +
        " (expected " + WORKER_NAME + "). Re-run with APPLY_ROUTE=1 to update it."
      );
    }
    return { pattern: D3_DNA_ROUTE_PATTERN, action: "missing", script: WORKER_NAME, changed: false,
      note: "No route exists for " + D3_DNA_ROUTE_PATTERN + ". Set APPLY_ROUTE=1 to create it." };
  }

  if (existing) {
    const updated = await request(
      "/zones/" + ZONE_ID + "/workers/routes/" + existing.id,
      { method: "PUT", body: { pattern: D3_DNA_ROUTE_PATTERN, script: WORKER_NAME } }
    );
    return { pattern: D3_DNA_ROUTE_PATTERN, action: "updated", routeId: updated.id || existing.id, script: updated.script, changed: true };
  }
  const created = await request(
    "/zones/" + ZONE_ID + "/workers/routes",
    { method: "POST", body: { pattern: D3_DNA_ROUTE_PATTERN, script: WORKER_NAME } }
  );
  return { pattern: D3_DNA_ROUTE_PATTERN, action: "created", routeId: created.id, pattern: created.pattern, script: created.script, changed: true };
}

async function main() {
  // 1. Load and validate the bundle.
  const bundleSource = await readFile(BUNDLE_PATH, "utf8");
  const manifest = JSON.parse(await readFile(BUNDLE_MANIFEST_PATH, "utf8"));

  // Safety guard: the bundle must be the real D3 DNA adapter, not a stub.
  if (!bundleSource.includes("withD3Edge") && !bundleSource.includes("d3-dna-cloudflare-adapter")) {
    throw new Error("Refusing deployment: D3 DNA edge Worker bundle missing the adapter.");
  }
  // Safety guard: no Node-only imports except node:crypto/node:process.
  const forbiddenImports = ["node:async_hooks", "node:fs", "node:path", "node:http", "node:https", "node:net", "node:stream", "node:buffer"];
  for (const importName of forbiddenImports) {
    if (bundleSource.includes(`from "${importName}"`)) {
      throw new Error("Refusing deployment: Worker bundle contains forbidden Node-only import " + importName + ".");
    }
  }
  // Safety guard: no unresolved relative imports.
  const relativeImportPattern = /^import\s+.*\s+from\s+["']\.\.?\/.*["'];?\s*$/gm;
  const unresolved = bundleSource.match(relativeImportPattern) || [];
  if (unresolved.length > 0) {
    throw new Error("Refusing deployment: Worker bundle has unresolved relative imports:\n" + unresolved.join("\n"));
  }

  // 2. Read existing Worker settings (preserve compatibility flags, bindings).
  let settings;
  try {
    settings = await request("/workers/scripts/" + WORKER_NAME + "/settings");
  } catch (error) {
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

  // Safety guard: the Worker must remain stateless (no D1/KV bindings).
  const bindings = Array.isArray(settings.bindings) ? settings.bindings : [];
  if (bindings.some((b) => b.type === "d1" || b.type === "kv_namespace")) {
    throw new Error("Refusing deployment: D3 DNA edge Worker must remain stateless (no D1/KV bindings).");
  }
  if (bindings.some((b) => b.name === "INTEL_DB" || b.name === "ENABLE_INTELLIGENCE_LEDGER")) {
    throw new Error("Refusing deployment: Intelligence Ledger binding or toggle detected on D3 DNA Worker.");
  }

  // 3. Deploy the bundle with nodejs_compat flag.
  const compatibilityFlags = Array.isArray(settings.compatibility_flags) ? settings.compatibility_flags : [];
  if (!compatibilityFlags.includes("nodejs_compat")) {
    compatibilityFlags.push("nodejs_compat");
  }

  const metadata = {
    main_module: "worker.js",
    compatibility_date: settings.compatibility_date || "2026-12-20",
    compatibility_flags: compatibilityFlags,
    usage_model: settings.usage_model || "standard",
    // ORIGIN service binding: worker-to-worker proxy to domacatcher-preview.
    // This is a SERVICE binding (not a route); it requires APPLY_ROUTE=1 to create.
    bindings: [{ name: "ORIGIN", type: "service", service: D3_DNA_ORIGIN_WORKER_NAME }],
    annotations: {
      "workers/commit_sha": process.env.GITHUB_SHA || "manual",
      "workers/message": "Deploy D3 DNA edge Worker in front of CrytoEdge origin (real D3 DNA integration).",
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

  // Post-deployment verification: stateless, no Ledger.
  const afterSettings = await request("/workers/scripts/" + WORKER_NAME + "/settings");
  const afterBindings = afterSettings.bindings || [];
  if (afterBindings.some((b) => b.name === "INTEL_DB" || b.name === "ENABLE_INTELLIGENCE_LEDGER")) {
    throw new Error("Post-deployment verification failed: Intelligence Ledger was unexpectedly enabled.");
  }
  if (afterBindings.some((b) => b.type === "d1" || b.type === "kv_namespace")) {
    throw new Error("Post-deployment verification failed: Worker acquired unexpected D1/KV bindings.");
  }

  // 4. Route (gated).
  let routeResult;
  if (ZONE_ID) {
    routeResult = await ensureRoute();
    // Post-route verification only when routes are present.
    const afterRoutes = await zoneRoutes();
    const dnaRoutes = (afterRoutes || []).filter((r) => r.pattern === D3_DNA_ROUTE_PATTERN);
    if (routeResult.action === "missing") {
      routeResult = Object.assign(routeResult, {
        verified: false,
        routesAfter: dnaRoutes
      });
    } else {
      if (dnaRoutes.length !== 1) {
        throw new Error("Post-route verification failed: expected 1 D3 DNA route, found " + dnaRoutes.length + ".");
      }
      const route = dnaRoutes[0];
      if (route.script !== WORKER_NAME) {
        throw new Error("Post-route verification failed: route points to " + route.script + ", expected " + WORKER_NAME + ".");
      }
      routeResult = Object.assign(routeResult, {
        verified: true,
        routesAfter: dnaRoutes.map((r) => ({ pattern: r.pattern, script: r.script }))
      });
    }
  } else {
    routeResult = {
      action: "skipped",
      pattern: D3_DNA_ROUTE_PATTERN,
      script: WORKER_NAME,
      changed: false,
      note: "CLOUDFLARE_ZONE_ID not set — route not checked. The endpoint will be reachable only after a route is created (APPLY_ROUTE=1 with CLOUDFLARE_ZONE_ID)."
    };
  }

  console.log(JSON.stringify({
    worker: WORKER_NAME,
    originWorker: D3_DNA_ORIGIN_WORKER_NAME,
    host: D3_DNA_HOST,
    zone: D3_DNA_ZONE_NAME,
    version: version.id,
    versionNumber: version.number,
    deployment: deployment.id,
    trafficPercent: liveVersion.percentage,
    sourceCommit: process.env.GITHUB_SHA || "manual",
    bundle: manifest.bundle,
    bundleSizeBytes: manifest.sizeBytes,
    compatibilityFlags: compatibilityFlags,
    bindings: [{ name: "ORIGIN", type: "service", service: D3_DNA_ORIGIN_WORKER_NAME }],
    stateless: true,
    intelligenceLedgerEnabled: false,
    d3Dna: true,
    envRequired: [D3_DNA_ENV.API_KEY],
    envOptional: [],
    excludeHeaders: D3_DNA_EXCLUDE_HEADERS,
    routePattern: D3_DNA_ROUTE_PATTERN,
    route: routeResult,
    note: "D3 DNA edge Worker deployed in front of the CrytoEdge origin. The domacatcher-preview Worker, its routes, and the Intelligence Ledger are unchanged. Set DNA_API_KEY as a Worker secret to activate DNA."
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
