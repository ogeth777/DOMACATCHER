import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const WORKER_NAME = "crytoedge-market-api";
const WORKERS_SUBDOMAIN = process.env.CLOUDFLARE_WORKERS_SUBDOMAIN || "aleksandrovich-nft";
const API_BASE = "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT_ID;
const ROOT = new URL("../", import.meta.url);

if (!ACCOUNT_ID || !API_TOKEN) throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.");

const ASSET_FILES = [
  { path: "market", mime: "text/html; charset=utf-8" },
  { path: "market.css", mime: "text/css; charset=utf-8" },
  { path: "market.js", mime: "text/javascript; charset=utf-8" },
  { path: "market-agent.json", mime: "application/json; charset=utf-8" },
  { path: "market-server.json", mime: "application/json; charset=utf-8" },
  { path: "market-skill.md", mime: "text/markdown; charset=utf-8" }
];

async function cloudflareJson(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (!headers.has("Authorization")) headers.set("Authorization", "Bearer " + API_TOKEN);
  let body = options.body;
  if (body && !(body instanceof FormData) && typeof body !== "string") {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(body);
  }
  const response = await fetch(API_BASE + path, { ...options, headers, body });
  const raw = await response.text();
  let payload = {};
  try { payload = raw ? JSON.parse(raw) : {}; } catch { payload = { raw }; }
  if (!response.ok || payload.success === false) {
    const details = (payload.errors || []).map((item) => item.message || JSON.stringify(item)).join("; ");
    throw new Error("Cloudflare API " + response.status + " for " + path + (details ? ": " + details : ""));
  }
  return payload.result;
}

async function buildAssets() {
  const assets = [];
  const manifest = {};
  const byHash = new Map();
  for (const item of ASSET_FILES) {
    const bytes = await readFile(new URL("market-worker/assets/" + item.path, ROOT));
    const hash = createHash("sha256").update(bytes).digest("hex");
    const asset = { path: item.path, mime: item.mime, bytes, size: bytes.length, hash };
    assets.push(asset);
    byHash.set(hash, asset);
    manifest["/" + item.path] = { hash, size: bytes.length };
  }
  return { assets, manifest, byHash };
}

async function ensureScript(workerSource) {
  try {
    await cloudflareJson("/workers/scripts/" + WORKER_NAME);
    return;
  } catch (error) {
    if (!String(error.message).includes("404")) throw error;
  }
  const form = new FormData();
  const metadata = { main_module: "worker.js", compatibility_date: "2026-12-27", bindings: [] };
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("worker.js", new Blob([workerSource], { type: "application/javascript+module" }), "worker.js");
  await cloudflareJson("/workers/scripts/" + WORKER_NAME, { method: "PUT", body: form });
}

async function uploadAssets(manifest, byHash) {
  const session = await cloudflareJson("/workers/scripts/" + WORKER_NAME + "/assets-upload-session", {
    method: "POST",
    body: { manifest }
  });
  const uploadJwt = session.jwt;
  if (!uploadJwt || !Array.isArray(session.buckets)) throw new Error("Cloudflare did not return a valid market asset upload session.");
  let completionJwt = uploadJwt;

  for (let index = 0; index < session.buckets.length; index++) {
    const form = new FormData();
    for (const hash of session.buckets[index]) {
      const asset = byHash.get(hash);
      if (!asset) throw new Error("Cloudflare requested an unknown market asset hash: " + hash);
      const encoded = asset.bytes.toString("base64");
      form.append(hash, new Blob([encoded], { type: asset.mime }), asset.path.split("/").pop());
    }
    const result = await cloudflareJson("/workers/assets/upload?base64=true", {
      method: "POST",
      body: form,
      headers: { Authorization: "Bearer " + uploadJwt }
    });
    if (result.jwt) completionJwt = result.jwt;
    console.log("Uploaded market asset bucket " + (index + 1) + "/" + session.buckets.length + ".");
  }
  return completionJwt;
}

async function enableWorkersDev() {
  try {
    const current = await cloudflareJson("/workers/scripts/" + WORKER_NAME + "/subdomain");
    if (current?.enabled) return;
  } catch {}
  await cloudflareJson("/workers/scripts/" + WORKER_NAME + "/subdomain", {
    method: "POST",
    body: { enabled: true, previews_enabled: true }
  });
}

async function verifyWorker() {
  const base = "https://" + WORKER_NAME + "." + WORKERS_SUBDOMAIN + ".workers.dev";
  const healthResponse = await fetch(base + "/api/market/health");
  if (!healthResponse.ok) throw new Error("Market Worker health check failed: HTTP " + healthResponse.status);
  const health = await healthResponse.json();
  if (!health.ok || health.readOnly !== true || health.transactionsSupported !== false) {
    throw new Error("Market Worker health response does not confirm the read-only boundary.");
  }

  const pageResponse = await fetch(base + "/market");
  const page = await pageResponse.text();
  if (!pageResponse.ok || !page.includes("DOMAIN") || !page.includes("market.js")) {
    throw new Error("Market page asset did not load from the new Worker.");
  }

  const domainsResponse = await fetch(base + "/api/market/domains?limit=1");
  if (!domainsResponse.ok) throw new Error("Doma registry smoke test failed: HTTP " + domainsResponse.status);
  const domains = await domainsResponse.json();
  if (!Array.isArray(domains.items) || domains.items.length < 1 || Number(domains.totalCount) < 1) {
    throw new Error("Doma registry smoke test returned no live records.");
  }

  const mcpResponse = await fetch(base + "/api/market-mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json, text/event-stream", "MCP-Protocol-Version": "2025-03-26" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
  });
  if (!mcpResponse.ok) throw new Error("Market MCP smoke test failed: HTTP " + mcpResponse.status);
  const mcp = await mcpResponse.json();
  const names = (mcp.result?.tools || []).map((tool) => tool.name);
  for (const name of ["search_doma_domains", "list_doma_fractional_tokens", "list_doma_marketplace_listings", "get_doma_market_overview"]) {
    if (!names.includes(name)) throw new Error("Market MCP is missing read-only tool " + name);
  }
  if (names.some((name) => /buy|swap|bridge|wallet|sign|transaction|transfer|approve/i.test(name))) {
    throw new Error("A transaction-capable tool was exposed by the market MCP endpoint.");
  }
  console.log("Verified market Worker at " + base);
  console.log("Live Doma tokenized-domain records: " + domains.totalCount);
  console.log("Read-only MCP tools: " + names.length);
}

async function deploy() {
  const workerSource = await readFile(new URL("market-worker/worker.js", ROOT), "utf8");
  const { assets, manifest, byHash } = await buildAssets();
  await ensureScript(workerSource);
  const completionJwt = await uploadAssets(manifest, byHash);

  const workerFirst = ["/market*", "/api/market*", "/", "/sitemap.xml", "/agent-sitemap.xml", "/llms.txt"];
  const assetConfig = {
    html_handling: "drop-trailing-slash",
    not_found_handling: "none",
    static_routing: { user_worker: workerFirst },
    serve_directly: true,
    raw_run_worker_first: workerFirst,
    base_path: "/"
  };
  const metadata = {
    main_module: "worker.js",
    compatibility_date: "2026-12-27",
    compatibility_flags: [],
    usage_model: "standard",
    assets: { jwt: completionJwt, config: assetConfig },
    bindings: [{ name: "ASSETS", type: "assets" }],
    annotations: {
      "workers/commit_sha": process.env.GITHUB_SHA || "manual",
      "workers/message": "Deploy CrytoEdge Doma Market read-only marketplace and MCP endpoint.",
      "workers/repository_url": "https://github.com/ogeth777/DOMACATCHER",
      "workers/triggered_by": process.env.GITHUB_ACTIONS ? "github-actions" : "manual"
    }
  };
  const versionForm = new FormData();
  versionForm.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  versionForm.append("worker.js", new Blob([workerSource], { type: "application/javascript+module" }), "worker.js");
  const version = await cloudflareJson("/workers/scripts/" + WORKER_NAME + "/versions", { method: "POST", body: versionForm });
  if (!version.id) throw new Error("Cloudflare did not return a market Worker version ID.");

  const deployment = await cloudflareJson("/workers/scripts/" + WORKER_NAME + "/deployments", {
    method: "POST",
    body: { strategy: "percentage", versions: [{ version_id: version.id, percentage: 100 }] }
  });
  if (!deployment.id) throw new Error("Cloudflare did not confirm the market Worker deployment.");

  await enableWorkersDev();
  const current = await cloudflareJson("/workers/scripts/" + WORKER_NAME + "/deployments?per_page=1");
  const live = current.deployments?.[0];
  const liveVersion = live?.versions?.find((item) => item.version_id === version.id);
  if (!liveVersion || liveVersion.percentage !== 100) throw new Error("Market Worker rollout is not confirmed at 100%.");

  await verifyWorker();
  console.log("Market Worker version: " + version.id);
  console.log("Market Worker deployment: " + deployment.id);
  console.log("Market assets: " + assets.length);
}

deploy().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
