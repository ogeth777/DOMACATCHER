import { readFile } from "node:fs/promises";

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const WORKER_NAME = "crytoedge-market-pulse";
const EXPECTED_KV_ID = "52660a65fae34a879ff68c929b6df351";
const ZONE_ID = "82303a8827d323f601edd9ad97f877c4";
const BASE = "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT_ID;

if (!ACCOUNT_ID || !API_TOKEN) {
  throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.");
}

async function zoneRoutes() {
  const response = await fetch("https://api.cloudflare.com/client/v4/zones/" + ZONE_ID + "/workers/routes", {
    headers: { Authorization: "Bearer " + API_TOKEN },
    signal: AbortSignal.timeout(30000)
  });
  const raw = await response.text();
  let payload;
  try { payload = raw ? JSON.parse(raw) : {}; } catch { throw new Error("Cloudflare returned non-JSON from Worker routes: " + raw.slice(0, 500)); }
  if (!response.ok || payload.success === false) throw new Error("Cloudflare Worker routes query failed: " + JSON.stringify(payload.errors || payload).slice(0, 1200));
  return payload.result || [];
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

async function main() {
  const workerSource = await readFile(new URL("../workers/market-pulse/worker.js", import.meta.url), "utf8");
  const ledgerSource = await readFile(new URL("../workers/market-pulse/ledger.js", import.meta.url), "utf8");
  const indexSource = await readFile(new URL("../workers/market-pulse/history-index.js", import.meta.url), "utf8");

  if (workerSource.includes("PULSE_HISTORY.list(")) {
    throw new Error("Refusing deployment: Market Pulse worker still uses KV.list() in its normal request handler.");
  }
  if (!workerSource.includes('env.ENABLE_INTELLIGENCE_LEDGER !== "true"') ||
      !workerSource.includes('env.ENABLE_INTELLIGENCE_LEDGER === "true"')) {
    throw new Error("Refusing deployment: staged Intelligence Ledger must remain disabled unless an explicit D3-approved toggle is enabled.");
  }
  if (!indexSource.includes("history:index") || !indexSource.includes("report:index")) {
    throw new Error("Refusing deployment: both daily-history and report indexes are required.");
  }

  const [settings, schedules, routes, deployments] = await Promise.all([
    request("/workers/scripts/" + WORKER_NAME + "/settings"),
    request("/workers/scripts/" + WORKER_NAME + "/schedules"),
    zoneRoutes(),
    request("/workers/scripts/" + WORKER_NAME + "/deployments?per_page=1")
  ]);

  const bindings = settings.bindings || [];
  if (bindings.length !== 1 || bindings[0].name !== "PULSE_HISTORY" ||
      bindings[0].type !== "kv_namespace" || bindings[0].namespace_id !== EXPECTED_KV_ID) {
    throw new Error("Refusing deployment: existing PULSE_HISTORY KV binding differs from the verified production configuration.");
  }
  if (bindings.some((binding) => binding.name === "INTEL_DB" || binding.name === "ENABLE_INTELLIGENCE_LEDGER")) {
    throw new Error("Refusing deployment: unexpected Intelligence Ledger binding or toggle detected.");
  }
  if (!Array.isArray(schedules) || schedules.length !== 1 || schedules[0].cron !== "15 0 * * *") {
    throw new Error("Refusing deployment: existing single Market Pulse cron must remain 15 0 * * *.");
  }
  const workerRoutes = (routes || []).filter((route) => route.script === WORKER_NAME);
  const oldDeployment = deployments.deployments?.[0];
  if (!oldDeployment?.versions?.some((version) => version.percentage === 100)) {
    throw new Error("Refusing deployment: previous Market Pulse version does not have confirmed 100% traffic.");
  }
  const routeIds = workerRoutes.map((route) => route.id).sort();

  // Safe-by-default gate (repo standard): preflight above is read-only;
  // without APPLY_DEPLOY=1 nothing is uploaded or deployed.
  if (process.env.APPLY_DEPLOY !== "1") {
    console.log(JSON.stringify({
      validateOnly: true,
      worker: WORKER_NAME,
      kvBindingPreserved: true,
      cron: schedules[0].cron,
      routeCount: routeIds.length,
      intelligenceLedgerEnabled: false,
      note: "Validate-only: no deployment was made. Set APPLY_DEPLOY=1 to deploy."
    }, null, 2));
    return;
  }

  const metadata = {
    main_module: "worker.js",
    compatibility_date: settings.compatibility_date,
    compatibility_flags: settings.compatibility_flags || [],
    usage_model: settings.usage_model || "standard",
    tags: settings.tags || [],
    logpush: settings.logpush === true,
    placement: settings.placement || {},
    tail_consumers: settings.tail_consumers || [],
    bindings: [{ name: "PULSE_HISTORY", type: "kv_namespace", namespace_id: EXPECTED_KV_ID }],
    annotations: {
      "workers/commit_sha": process.env.GITHUB_SHA || "manual",
      "workers/message": "Optimize Market Pulse history/report KV access with indexed keys; preserve PULSE_HISTORY and existing cron. Ledger remains disabled pending D3 policy review.",
      "workers/repository_url": "https://github.com/ogeth777/DOMACATCHER"
    }
  };

  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("worker.js", new Blob([workerSource], { type: "application/javascript+module" }), "worker.js");
  form.append("ledger.js", new Blob([ledgerSource], { type: "application/javascript+module" }), "ledger.js");
  form.append("history-index.js", new Blob([indexSource], { type: "application/javascript+module" }), "history-index.js");

  const version = await request("/workers/scripts/" + WORKER_NAME + "/versions", { method: "POST", body: form });
  if (!version.id) throw new Error("Cloudflare did not return a Worker version ID.");
  const deployment = await request("/workers/scripts/" + WORKER_NAME + "/deployments", {
    method: "POST",
    body: { strategy: "percentage", versions: [{ version_id: version.id, percentage: 100 }] }
  });
  if (!deployment.id) throw new Error("Cloudflare did not confirm the new Worker deployment.");

  let liveVersion = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const current = await request("/workers/scripts/" + WORKER_NAME + "/deployments?per_page=1");
    liveVersion = current.deployments?.[0]?.versions?.find((item) => item.version_id === version.id) || null;
    if (liveVersion?.percentage === 100) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (liveVersion?.percentage !== 100) {
    throw new Error("Worker version was uploaded but 100% traffic could not be verified.");
  }

  const [afterSettings, afterSchedules, afterRoutes, afterVersion] = await Promise.all([
    request("/workers/scripts/" + WORKER_NAME + "/settings"),
    request("/workers/scripts/" + WORKER_NAME + "/schedules"),
    zoneRoutes(),
    request("/workers/scripts/" + WORKER_NAME + "/versions/" + version.id)
  ]);  const afterBindings = afterSettings.bindings || [];
  const afterCron = afterSchedules.schedules || [];
  const afterRouteIds = (afterRoutes || []).filter((route) => route.script === WORKER_NAME).map((route) => route.id).sort();
  if (afterBindings.length !== 1 || afterBindings[0].name !== "PULSE_HISTORY" ||
      afterBindings[0].namespace_id !== EXPECTED_KV_ID) {
    throw new Error("Post-deployment verification failed: original KV binding was not preserved.");
  }
  if (afterCron.length !== 1 || afterCron[0].cron !== "15 0 * * *") {
    throw new Error("Post-deployment verification failed: original 00:15 UTC cron was not preserved.");
  }
  if (JSON.stringify(afterRouteIds) !== JSON.stringify(routeIds)) {
    throw new Error("Post-deployment verification failed: existing Worker routes changed.");
  }
  if (afterBindings.some((binding) => binding.name === "INTEL_DB" || binding.name === "ENABLE_INTELLIGENCE_LEDGER")) {
    throw new Error("Post-deployment verification failed: Intelligence Ledger was unexpectedly enabled.");
  }

  console.log(JSON.stringify({
    worker: WORKER_NAME,
    version: version.id,
    versionNumber: version.number,
    deployment: deployment.id,
    trafficPercent: liveVersion.percentage,
    sourceCommit: process.env.GITHUB_SHA || "manual",
    compatibilityDate: afterVersion.resources?.script_runtime?.compatibility_date,
    kvBindingPreserved: true,
    cronPreserved: afterCron[0].cron,
    routeCountPreserved: afterRouteIds.length,
    routesUnchanged: true,
    intelligenceLedgerEnabled: false
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
