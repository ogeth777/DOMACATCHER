import { readFile } from "node:fs/promises";
import { planVersionBindings, missingBindingNames } from "./cloudflare-bindings.mjs";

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

// VERIFIED_VISIT_SECRET guards the /ingest/verified-visit endpoint. Without
// it the D3 edge Worker's verified-visit writes would be rejected (401),
// so verified agents would not be recorded. This secret must be present
// as a Worker secret_text binding, inherited via keep_bindings.
const verifiedVisitSecretBinding = bindings.find((binding) => binding.name === "VERIFIED_VISIT_SECRET" && binding.type === "secret_text");
if (!verifiedVisitSecretBinding) throw new Error("Refusing to deploy: VERIFIED_VISIT_SECRET secret_text binding is not present. The agent-feed Worker needs this secret to authenticate verified-visit writes from the D3 edge Worker.");

// D3_REPORTING_API_KEY lets the agent-feed Worker call the D3 Reporting API
// (api.d3.com/v1/usage, /requests) to surface aggregated verified statistics
// at /d3-verified. Without it verified stats return 503. This secret must be
// present as a Worker secret_text binding, inherited via keep_bindings.
const d3ReportingKeyBinding = bindings.find((binding) => binding.name === "D3_REPORTING_API_KEY" && binding.type === "secret_text");
if (!d3ReportingKeyBinding) throw new Error("Refusing to deploy: D3_REPORTING_API_KEY secret_text binding is not present. The agent-feed Worker needs this secret to fetch aggregated D3 verified statistics from the D3 Reporting API.");

const source = await readFile(new URL("../workers/agent-feed/worker.js", import.meta.url), "utf8");
// Never send redacted secret bindings back in metadata: explicit bindings
// carry only non-secret entries (the exact D1 binding above among them), and
// secret types present on the Worker are inherited via keep_bindings.
// Sending a secret_text entry without its value risks dropping the secret.
const plan = planVersionBindings(bindings, []);

// Safe-by-default gate (repo standard): without APPLY_DEPLOY=1 this script
// is validate-only — it reads settings, verifies the exact D1 binding and
// prints the plan, but mutates nothing. Production mutation requires the
// explicit opt-in (also set by the gated workflow_dispatch deploy job).
const APPLY_DEPLOY = process.env.APPLY_DEPLOY === "1";
if (!APPLY_DEPLOY) {
  console.log(JSON.stringify({
    validateOnly: true,
    worker: WORKER_NAME,
    dbBindingVerified: true,
    bindingsPreserved: plan.preservedNames.length,
    keepBindings: plan.keepBindings,
    note: "Validate-only: no deployment was made. Set APPLY_DEPLOY=1 to deploy."
  }, null, 2));
  process.exit(0);
}

const metadata = {
  main_module: "worker.js",
  compatibility_date: settings.compatibility_date || "2026-12-20",
  compatibility_flags: settings.compatibility_flags || [],
  bindings: plan.bindings,
  keep_bindings: plan.keepBindings,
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

// Post-deployment verification: every pre-existing binding name (secrets
// included, names only) and the exact D1 binding must still be present.
const afterSettings = await request("/workers/scripts/" + WORKER_NAME + "/settings");
const afterBindings = Array.isArray(afterSettings.bindings) ? afterSettings.bindings : [];
const droppedBindings = missingBindingNames(plan.preservedNames, afterBindings);
if (droppedBindings.length > 0) {
  throw new Error("Post-deployment verification failed: pre-existing bindings were silently dropped: " + droppedBindings.join(", "));
}
const afterDbBinding = afterBindings.find((binding) => binding.name === "DB" && binding.type === "d1" && binding.database_id === "ab427abd-38a7-4ed4-ac60-98020a1d197d");
if (!afterDbBinding) throw new Error("Post-deployment verification failed: D1 DB binding missing or changed.");
const afterVerifiedSecret = afterBindings.find((binding) => binding.name === "VERIFIED_VISIT_SECRET" && binding.type === "secret_text");
if (!afterVerifiedSecret) throw new Error("Post-deployment verification failed: VERIFIED_VISIT_SECRET secret_text binding missing after deploy.");
const afterD3Key = afterBindings.find((binding) => binding.name === "D3_REPORTING_API_KEY" && binding.type === "secret_text");
if (!afterD3Key) throw new Error("Post-deployment verification failed: D3_REPORTING_API_KEY secret_text binding missing after deploy.");
console.log("Deployed " + WORKER_NAME + " with existing D1 binding preserved (all " + plan.preservedNames.length + " binding names verified, keep_bindings: " + (plan.keepBindings.join(",") || "(none)") + "); deployment " + latest.id + " routes 100% traffic.");
