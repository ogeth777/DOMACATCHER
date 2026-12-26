import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const WORKER_NAME = "domacatcher-preview";
const API_BASE = "https://api.cloudflare.com/client/v4/accounts/" + (ACCOUNT_ID || "missing");
const DRY_RUN = process.argv.includes("--dry-run");

const ROOT_JSON = new Set([
  "agent.json",
  "agent-quickstart.json",
  "agent-challenge.json",
  "agent-missions.json",
  "server.json",
  "openapi.json",
  "domain-api.json",
  "market-data.json",
  "knowledge-articles.json"
]);
const ROOT_TEXT = new Set([
  "robots.txt",
  "llms.txt",
  "llms-install.md",
  "a47746d648a0b0807415f9eaec9af250.txt"
]);
const ROOT_JS = new Set(["game.js", "domain-catalog.js", "theme.js", "analytics.js"]);
const ROOT_CSS = new Set(["style.css", "theme.css"]);
const ROOT_IMAGES = new Set(["logo.jpg", "logo.png"]);

function isPublicAsset(path) {
  if (path.startsWith(".well-known/")) return /\.(json|txt|xml)$/i.test(path);
  if (path.startsWith("knowledge/")) return /\.html$/i.test(path);
  if (path.startsWith("skills/")) return /\.md$/i.test(path);
  if (path.includes("/")) return false;
  if (/\.html$/i.test(path)) return true;
  if (ROOT_JSON.has(path) || ROOT_TEXT.has(path) || ROOT_JS.has(path) || ROOT_CSS.has(path) || ROOT_IMAGES.has(path)) return true;
  if (path === "sitemap.xml" || path === "agent-sitemap.xml") return true;
  if (/\.svg$/i.test(path)) return true;
  return false;
}

function mimeType(path) {
  const ext = path.split(".").pop().toLowerCase();
  const types = {
    html: "text/html; charset=utf-8",
    css: "text/css; charset=utf-8",
    js: "application/javascript; charset=utf-8",
    json: "application/json; charset=utf-8",
    xml: "application/xml; charset=utf-8",
    txt: "text/plain; charset=utf-8",
    md: "text/markdown; charset=utf-8",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    svg: "image/svg+xml"
  };
  return types[ext] || "application/octet-stream";
}

function changedFilesSince(commitSha) {
  try {
    return execFileSync("git", ["diff", "--name-only", commitSha + "...HEAD"], { encoding: "utf8" })
      .split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  } catch (error) {
    throw new Error("Could not compare the deployed Worker commit with HEAD. Use a full git checkout. " + error.message);
  }
}

function isWorkerRuntimePath(path) {
  return path.startsWith("api/") ||
    path.startsWith("workers/") ||
    ["domain-catalog.js", "domain-intelligence.js", "domain-watchlist.js", "knowledge-base.js", "package.json"].includes(path);
}

async function buildAssets() {
  const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
    .split("\0").filter(Boolean);
  const paths = tracked.filter(isPublicAsset).sort();
  const required = [
    "index.html",
    "agents.html",
    "domain-watchlist.html",
    "llms.txt",
    "agent-quickstart.json",
    "skills/doma-catcher/SKILL.md",
    "game.js",
    "domain-catalog.js",
    "theme.css",
    "theme.js",
    "sitemap.xml",
    "agent-sitemap.xml",
    ".well-known/agentroot.json"
  ];
  const missing = required.filter((path) => !paths.includes(path));
  if (missing.length) throw new Error("Public asset allowlist is missing required files: " + missing.join(", "));

  const assets = [];
  const manifest = {};
  const byHash = new Map();
  for (const path of paths) {
    const bytes = await readFile(path);
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 32);
    const entry = { path, hash, size: bytes.byteLength, mime: mimeType(path), bytes };
    assets.push(entry);
    manifest["/" + path] = { hash, size: bytes.byteLength };
    byHash.set(hash, entry);
  }
  return { assets, manifest, byHash };
}

async function cloudflareJson(path, options = {}) {
  const headers = { Authorization: "Bearer " + API_TOKEN, ...(options.headers || {}) };
  let body = options.body;
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const response = await fetch(API_BASE + path, { method: options.method || "GET", headers, body });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; } catch { throw new Error("Cloudflare returned non-JSON from " + path + ": " + raw.slice(0, 500)); }
  if (!response.ok || data.success === false) {
    throw new Error("Cloudflare API " + (options.method || "GET") + " " + path + " failed (" + response.status + "): " + JSON.stringify(data.errors || data).slice(0, 1500));
  }
  return data.result;
}

async function cloudflareRaw(path) {
  const response = await fetch(API_BASE + path, { headers: { Authorization: "Bearer " + API_TOKEN } });
  if (!response.ok) throw new Error("Cloudflare API GET " + path + " failed (" + response.status + "): " + (await response.text()).slice(0, 1000));
  return response;
}

async function verifyPublicPages() {
  const checks = [
    ["https://www.crytoedge.xyz/", "DOMA CATCHER"],
    ["https://www.crytoedge.xyz/agents.html", "MCP unavailable or policy-gated? Use the public"],
    ["https://www.crytoedge.xyz/domain-watchlist.html", "No MCP? An agent can call the public"],
    ["https://www.crytoedge.xyz/llms.txt", "Public REST fallback for repeat visits (no MCP required)"],
    ["https://www.crytoedge.xyz/skills/doma-catcher/SKILL.md", "Public REST fallback when MCP is unavailable"]
  ];
  for (const [url, marker] of checks) {
    let verified = false;
    let lastError = null;
    for (let attempt = 1; attempt <= 6; attempt++) {
      try {
        const response = await fetch(url + (url.includes("?") ? "&" : "?") + "_deploy_check=" + Date.now() + "_" + attempt, {
          headers: { "Cache-Control": "no-cache" }
        });
        const body = await response.text();
        if (!response.ok) throw new Error("HTTP " + response.status);
        if (!body.includes(marker)) throw new Error("Expected content marker is not visible yet");
        verified = true;
        break;
      } catch (error) {
        lastError = error;
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
    if (!verified) throw new Error("Production content verification failed for " + url + ": " + (lastError?.message || "unknown error"));
    console.log("Verified production page: " + url);
  }
}

async function deploy() {
  if (!ACCOUNT_ID || !API_TOKEN) throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN before deploying.");
  const { assets, manifest, byHash } = await buildAssets();
  console.log("Prepared " + assets.length + " public assets (" + assets.reduce((sum, item) => sum + item.size, 0) + " bytes).");

  const deployments = await cloudflareJson("/workers/scripts/" + WORKER_NAME + "/deployments?per_page=1");
  const latestDeployment = deployments.deployments?.[0];
  const deployedVersionId = latestDeployment?.versions?.[0]?.version_id;
  if (!deployedVersionId) throw new Error("Could not identify the currently deployed Worker version.");
  const currentVersion = await cloudflareJson("/workers/scripts/" + WORKER_NAME + "/versions/" + deployedVersionId);
  const deployedCommit = currentVersion.annotations?.["workers/commit_sha"];
  if (!deployedCommit) throw new Error("The current Worker version has no workers/commit_sha annotation; refusing an unsafe asset-only deployment.");

  const runtimeChanges = changedFilesSince(deployedCommit).filter(isWorkerRuntimePath);
  if (runtimeChanges.length) {
    throw new Error("Worker runtime files changed since the deployed Worker commit. This workflow only syncs static assets; deploy the Worker runtime separately first. Changed runtime files: " + runtimeChanges.join(", "));
  }

  const assetConfig = currentVersion.resources?.script_runtime?.assets;
  if (!assetConfig || typeof assetConfig !== "object") throw new Error("Could not read the current Worker asset-routing configuration.");

  const session = await cloudflareJson("/workers/scripts/" + WORKER_NAME + "/assets-upload-session", {
    method: "POST",
    body: { manifest }
  });
  const uploadJwt = session.jwt;
  if (!uploadJwt || !Array.isArray(session.buckets)) throw new Error("Cloudflare did not return a valid asset upload session.");

  let completionJwt = uploadJwt;
  for (let index = 0; index < session.buckets.length; index++) {
    const bucket = session.buckets[index];
    const form = new FormData();
    for (const hash of bucket) {
      const asset = byHash.get(hash);
      if (!asset) throw new Error("Cloudflare requested an unknown asset hash: " + hash);
      const encoded = asset.bytes.toString("base64");
      form.append(hash, new Blob([encoded], { type: asset.mime }), asset.path.split("/").pop());
    }
    const result = await cloudflareJson("/workers/assets/upload?base64=true", {
      method: "POST",
      body: form,
      headers: { Authorization: "Bearer " + uploadJwt }
    });
    if (result.jwt) completionJwt = result.jwt;
    console.log("Uploaded asset bucket " + (index + 1) + "/" + session.buckets.length + ".");
  }

  const scriptResponse = await cloudflareRaw("/workers/scripts/" + WORKER_NAME);
  const scriptForm = await scriptResponse.formData();
  const metadataPart = scriptForm.get("metadata");
  let existingMetadata = {};
  if (typeof metadataPart === "string") {
    try { existingMetadata = JSON.parse(metadataPart); } catch {}
  } else if (metadataPart && typeof metadataPart.text === "function") {
    try { existingMetadata = JSON.parse(await metadataPart.text()); } catch {}
  }
  const mainModule = existingMetadata.main_module || "worker.js";
  const moduleParts = [];
  for (const [name, value] of scriptForm.entries()) {
    if (name === "metadata" || !value) continue;
    if (typeof value === "string") {
      const type = name.endsWith(".map") ? "application/json" : "application/javascript+module";
      moduleParts.push({ name, blob: new Blob([value], { type }) });
    } else if (typeof value.arrayBuffer === "function") {
      moduleParts.push({ name, blob: value });
    }
  }
  if (!moduleParts.some((part) => part.name === mainModule)) {
    throw new Error("Could not recover the current Worker main module (" + mainModule + "); refusing to replace the production runtime.");
  }

  const runtime = currentVersion.resources?.script_runtime || {};
  const versionMetadata = {
    main_module: mainModule,
    compatibility_date: runtime.compatibility_date,
    compatibility_flags: runtime.compatibility_flags || [],
    usage_model: runtime.usage_model || "standard",
    assets: { jwt: completionJwt, config: assetConfig },
    bindings: [{ name: "ASSETS", type: "assets" }],
    keep_bindings: ["d1", "secret_text", "plain_text"],
    annotations: {
      "workers/commit_sha": process.env.GITHUB_SHA || "manual",
      "workers/message": "Sync CrytoEdge public static assets; preserve the existing Worker runtime and bindings.",
      "workers/repository_url": "https://github.com/ogeth777/DOMACATCHER",
      "workers/triggered_by": "github-actions"
    }
  };

  const versionForm = new FormData();
  versionForm.append("metadata", new Blob([JSON.stringify(versionMetadata)], { type: "application/json" }));
  for (const part of moduleParts) versionForm.append(part.name, part.blob, part.name);
  const version = await cloudflareJson("/workers/scripts/" + WORKER_NAME + "/versions", {
    method: "POST",
    body: versionForm
  });
  if (!version.id) throw new Error("Cloudflare did not return a new Worker version ID.");

  const deployment = await cloudflareJson("/workers/scripts/" + WORKER_NAME + "/deployments", {
    method: "POST",
    body: { strategy: "percentage", versions: [{ version_id: version.id, percentage: 100 }] }
  });
  if (!deployment.id) throw new Error("Cloudflare did not confirm the production deployment.");

  const verification = await cloudflareJson("/workers/scripts/" + WORKER_NAME + "/deployments?per_page=1");
  const live = verification.deployments?.[0];
  const liveVersion = live?.versions?.find((item) => item.version_id === version.id);
  if (!liveVersion || liveVersion.percentage !== 100) {
    throw new Error("Deployment was created but the latest Worker rollout is not confirmed at 100%.");
  }
  await verifyPublicPages();
  console.log("Production Worker updated: " + WORKER_NAME);
  console.log("Version: " + version.id);
  console.log("Deployment: " + deployment.id);
  console.log("Assets: " + assets.length);
}

async function main() {
  const { assets } = await buildAssets();
  if (DRY_RUN) {
    console.log("Cloudflare production asset manifest is valid.");
    console.log("Assets: " + assets.length);
    for (const asset of assets) console.log("/" + asset.path + " (" + asset.size + " bytes)");
    return;
  }
  await deploy();
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
