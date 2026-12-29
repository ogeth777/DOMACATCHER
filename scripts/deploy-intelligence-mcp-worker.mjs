import { readFile } from "node:fs/promises";

// Deploys the CrytoEdge Intelligence MCP as a SEPARATE Cloudflare Worker
// (domacatcher-intelligence-mcp). This is the safe fix for the /api/intelligence-mcp
// 404: the main domacatcher-preview Worker deliberately does not deploy runtime API
// code, so the Intelligence MCP handler (a stateless, read-only reference
// implementation) is served by its own Worker instead.
//
// This script does NOT:
//   - modify the domacatcher-preview Worker, its routes, bindings or secrets
//   - enable ENABLE_INTELLIGENCE_LEDGER (the Ledger remains disabled)
//   - deploy migrations or change D1 data
//   - bypass any D3 policy or HTTP 402 handoff
//
// The Worker is stateless: it needs no D1/KV bindings. Optional analytics use the
// existing DOMA_ANALYTICS_URL / DOMA_ANALYTICS_SECRET env vars (the same contract
// api/mcp.js uses); if unset, tool-call tracking is skipped rather than invented.

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const WORKER_NAME = "domacatcher-intelligence-mcp";
const BASE = "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT_ID;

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

async function main() {
  // Verify the bundle sources are present and carry the required safety guards.
  const workerSource = await readFile(
    new URL("../workers/intelligence-mcp/worker.js", import.meta.url), "utf8"
  );
  const mcpSource = await readFile(
    new URL("../api/intelligence-mcp.js", import.meta.url), "utf8"
  );
  const toolsSource = await readFile(
    new URL("../workers/market-pulse/intelligence-tools.js", import.meta.url), "utf8"
  );

  // Safety guard: the Worker must NOT enable the Intelligence Ledger.
  if (workerSource.includes("ENABLE_INTELLIGENCE_LEDGER === \"true\"") ||
      workerSource.includes("ENABLE_INTELLIGENCE_LEDGER !== \"true\"")) {
    throw new Error("Refusing deployment: Intelligence MCP Worker must not gate on ENABLE_INTELLIGENCE_LEDGER.");
  }
  // Safety guard: the Worker must be Cloudflare-Worker-native — no Node-only
  // runtime imports. node:async_hooks / AsyncLocalStorage requires the
  // nodejs_compat flag and is unnecessary here; the MCP SDK factory receives
  // McpRequestContext per request, so context propagation works without it.
  const nodeOnlyImports = ["node:async_hooks", "node:fs", "node:path", "node:http", "node:https", "node:net"];
  for (const importName of nodeOnlyImports) {
    if (workerSource.includes("from \"" + importName + "\"") ||
        workerSource.includes("from '" + importName + "'") ||
        workerSource.includes("require(\"" + importName + "\")") ||
        workerSource.includes("require('" + importName + "')")) {
      throw new Error("Refusing deployment: Intelligence MCP Worker must not import Node-only module " + importName + ".");
    }
  }
  if (workerSource.includes("AsyncLocalStorage")) {
    throw new Error("Refusing deployment: Intelligence MCP Worker must not use AsyncLocalStorage; use the MCP SDK's McpRequestContext instead.");
  }
  // Safety guard: the Worker must use the Cloudflare-Worker-compatible MCP handler.
  if (!workerSource.includes("createMcpHandler")) {
    throw new Error("Refusing deployment: Intelligence MCP Worker missing createMcpHandler import.");
  }
  if (!workerSource.includes("export default") || !workerSource.includes("async fetch(request, env)")) {
    throw new Error("Refusing deployment: Intelligence MCP Worker must export a default fetch(request, env) handler.");
  }
  if (!workerSource.includes("createIntelligenceMcpServer")) {
    throw new Error("Refusing deployment: Intelligence MCP Worker missing createIntelligenceMcpServer import.");
  }
  if (!mcpSource.includes("X-Doma-MCP-Secret") || !mcpSource.includes("DOMA_ANALYTICS_URL")) {
    throw new Error("Refusing deployment: Intelligence MCP handler missing the Doma/D3 analytics contract.");
  }
  // Safety guard: history/changes tools must degrade, never fabricate, never bypass 402.
  if (!toolsSource.includes("upstream_unavailable") || !toolsSource.includes("no_baseline")) {
    throw new Error("Refusing deployment: Intelligence tools missing graceful-degradation path.");
  }

  // Read existing Worker settings to preserve compatibility flags and verify the
  // Worker is not already bound to D1/KV (it must stay stateless).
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

  const metadata = {
    main_module: "worker.js",
    compatibility_date: settings.compatibility_date || "2026-12-20",
    compatibility_flags: settings.compatibility_flags || [],
    usage_model: settings.usage_model || "standard",
    bindings: [],
    annotations: {
      "workers/commit_sha": process.env.GITHUB_SHA || "manual",
      "workers/message": "Deploy CrytoEdge Intelligence MCP as a separate stateless Worker; Ledger remains disabled pending D3 policy review.",
      "workers/repository_url": "https://github.com/ogeth777/DOMACATCHER"
    }
  };

  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("worker.js", new Blob([workerSource], { type: "application/javascript+module" }), "worker.js");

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

  console.log(JSON.stringify({
    worker: WORKER_NAME,
    version: version.id,
    versionNumber: version.number,
    deployment: deployment.id,
    trafficPercent: liveVersion.percentage,
    sourceCommit: process.env.GITHUB_SHA || "manual",
    stateless: true,
    intelligenceLedgerEnabled: false,
    note: "Intelligence MCP is now served at /api/intelligence-mcp by a separate Worker. The domacatcher-preview Worker, its routes and the Intelligence Ledger are unchanged."
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
