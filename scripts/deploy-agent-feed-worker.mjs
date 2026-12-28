import { readFile } from "node:fs/promises";

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const WORKER_NAME = "domacatcher-agent-feed";
const API_BASE = "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT_ID;

if (!ACCOUNT_ID || !API_TOKEN) throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.");

async function request(path, options = {}) {
  const headers = { Authorization: "Bearer " + API_TOKEN, ...(options.headers || {}) };
  const response = await fetch(API_BASE + path, { method: options.method || "GET", headers, body: options.body });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; } catch { throw new Error("Cloudflare returned non-JSON: " + raw.slice(0, 500)); }
  if (!response.ok || data.success === false) throw new Error("Cloudflare API failed (" + response.status + "): " + JSON.stringify(data.errors || data).slice(0, 1200));
  return data.result;
}

const settings = await request("/workers/scripts/" + WORKER_NAME + "/settings");
const bindings = Array.isArray(settings.bindings) ? settings.bindings : [];
const dbBinding = bindings.find((binding) => binding.name === "DB" && binding.type === "d1" && binding.database_id === "ab427abd-38a7-4ed4-ac60-98020a1d197d");
if (!dbBinding) throw new Error("Refusing to deploy: existing D1 DB binding was not found exactly as expected.");

const source = await readFile(new URL("../workers/agent-feed/worker.js", import.meta.url), "utf8");
const metadata = {
  main_module: "worker.js",
  compatibility_date: settings.compatibility_date || "2026-12-20",
  compatibility_flags: settings.compatibility_flags || [],
  bindings,
  usage_model: settings.usage_model || "standard",
  tags: settings.tags || [],
  logpush: settings.logpush === true,
  placement: settings.placement || {}
};
const form = new FormData();
form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
form.append("worker.js", new Blob([source], { type: "application/javascript+module" }), "worker.js");
await request("/workers/scripts/" + WORKER_NAME, { method: "PUT", body: form });

const deployments = await request("/workers/scripts/" + WORKER_NAME + "/deployments?per_page=1");
const latest = deployments.deployments?.[0];
if (!latest?.versions?.length || Math.abs(latest.versions.reduce((sum, item) => sum + item.percentage, 0) - 100) > 0.001) {
  throw new Error("Upload returned but latest Worker deployment does not account for 100% traffic.");
}
console.log("Deployed " + WORKER_NAME + " with existing D1 binding preserved; deployment " + latest.id + " routes 100% traffic.");
