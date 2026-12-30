// Behavioral safety-gate test for the production-mutating scripts.
//
// Repo standard (see scripts/cloudflare-bindings.mjs): every script that can
// mutate Cloudflare production must be validate-only BY DEFAULT and mutate
// only with an explicit opt-in (APPLY_DEPLOY=1 / APPLY_MIGRATIONS=1).
// The D3 DNA deploy scripts were already gated this way; this test locks in
// the same property for the remaining scripts:
//
//   scripts/deploy-agent-feed-worker.mjs        (APPLY_DEPLOY)
//   scripts/deploy-market-pulse-worker.mjs      (APPLY_DEPLOY)
//   scripts/deploy-cloudflare-assets.mjs        (APPLY_DEPLOY; --dry-run kept)
//   scripts/migrate-intelligence-ledger.mjs     (APPLY_MIGRATIONS)
//
// Method: spawn each script as a subprocess with globalThis.fetch replaced by
// a mock Cloudflare API (the same preload technique as
// d3-dna-deploy-route-test.mjs). Without the opt-in the scripts must exit 0
// having made ZERO mutating calls. With the opt-in they must reach the exact
// mutating endpoints (assets-upload-session, versions, deployments, script
// PUT, D1 queries) and their upload metadata must preserve bindings via
// keep_bindings without ever embedding secret bindings/values.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MOCK_DIR = new URL('./.mock-gates/', import.meta.url);
mkdirSync(MOCK_DIR, { recursive: true });
const MOCK_MODULE = new URL('./.mock-gates/.mock-cloudflare.mjs', import.meta.url);
const PRELOAD = new URL('./.mock-gates/.preload.mjs', import.meta.url);
const CALLS_FILE = new URL('./.mock-gates/.calls.jsonl', import.meta.url);

writeFileSync(MOCK_MODULE, `
import { appendFileSync } from "node:fs";

const callsFile = process.env.MOCK_CALLS_FILE;
let deployed = false;
let schedulesCalls = 0;

async function record(method, url, body) {
  if (!callsFile) return;
  const entry = { method, url: String(url) };
  if (body && typeof body === "object" && typeof body.get === "function") {
    const meta = body.get("metadata");
    if (meta) {
      try { entry.metadata = JSON.parse(typeof meta === "string" ? meta : await meta.text()); }
      catch { entry.metadata = null; }
    }
  }
  appendFileSync(callsFile, JSON.stringify(entry) + "\\n");
}
function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
function ok(result) { return json({ success: true, result }); }

const AGENT_FEED_SETTINGS = {
  bindings: [
    { name: "DB", type: "d1", database_id: "ab427abd-38a7-4ed4-ac60-98020a1d197d" },
    { name: "FEED_TEST_SECRET", type: "secret_text" },
    { name: "D3_REPORTING_API_KEY", type: "secret_text" }
  ],
  compatibility_date: "2026-12-20",
  compatibility_flags: [],
  usage_model: "standard",
  tags: [],
  logpush: false,
  placement: {}
};
const PULSE_KV_ID = "52660a65fae34a879ff68c929b6df351";
const PULSE_SETTINGS = {
  bindings: [{ name: "PULSE_HISTORY", type: "kv_namespace", namespace_id: PULSE_KV_ID }],
  compatibility_date: "2026-01-01",
  compatibility_flags: [],
  usage_model: "standard"
};
const SITE_RUNTIME_BINDINGS = [
  { name: "ASSETS", type: "assets" },
  { name: "DB", type: "d1" },
  { name: "API_TOKEN", type: "secret_text" }
];

export async function fetch(input, init = {}) {
  const url = String(input && input.url ? input.url : input);
  const method = String(init.method || "GET").toUpperCase();
  await record(method, url, init.body);

  if (url.includes("/d1/database/")) {
    let sql = "";
    try { sql = JSON.parse(String(init.body || "{}")).sql || ""; } catch { sql = ""; }
    if (sql.includes("sqlite_master")) {
      return ok([{ success: true, results: Array.from({ length: 9 }, (_, i) => ({ name: "intel_mock_" + i })), meta: {} }]);
    }
    return ok([{ success: true, results: [], meta: {} }]);
  }
  if (url.includes("/zones/") && url.includes("/workers/routes")) {
    return ok([]);
  }
  // --- Agent feed ---
  if (url.includes("/workers/scripts/domacatcher-agent-feed/settings")) {
    return ok(AGENT_FEED_SETTINGS);
  }
  if (url.includes("/workers/scripts/domacatcher-agent-feed/deployments")) {
    return ok({ deployments: [{ id: "d1", versions: [{ version_id: "v1", percentage: 100 }] }] });
  }
  if (url.includes("/workers/scripts/domacatcher-agent-feed")) {
    return ok({}); // script PUT upload
  }
  // --- Market Pulse ---
  if (url.includes("/workers/scripts/crytoedge-market-pulse/settings")) {
    return ok(PULSE_SETTINGS);
  }
  if (url.includes("/workers/scripts/crytoedge-market-pulse/schedules")) {
    schedulesCalls += 1;
    return schedulesCalls === 1 ? ok([{ cron: "15 0 * * *" }]) : ok({ schedules: [{ cron: "15 0 * * *" }] });
  }
  if (url.includes("/workers/scripts/crytoedge-market-pulse/deployments")) {
    if (method === "POST") { deployed = true; return ok({ id: "d1" }); }
    return ok({
      deployments: [{
        id: deployed ? "d1" : "d0",
        versions: [{ version_id: deployed ? "v-new" : "v-old", percentage: 100 }]
      }]
    });
  }
  if (url.includes("/workers/scripts/crytoedge-market-pulse/versions")) {
    if (method === "POST") return ok({ id: "v-new", number: 42 });
    return ok({ resources: { script_runtime: { compatibility_date: "2026-01-01" } } });
  }
  // --- Site (domacatcher-preview) asset sync ---
  // Cloudflare Worker Settings is the source of truth for live binding names.
  if (url.includes("/workers/scripts/domacatcher-preview/settings")) {
    return ok({ bindings: SITE_RUNTIME_BINDINGS });
  }
  if (url.includes("/workers/scripts/domacatcher-preview/assets-upload-session")) {
    return ok({ jwt: "mock-upload-jwt", buckets: [] });
  }
  if (url.includes("/workers/scripts/domacatcher-preview/deployments")) {
    if (method === "POST") { deployed = true; return ok({ id: "dep1" }); }
    return ok({
      deployments: [{
        id: deployed ? "dep1" : "dep0",
        versions: [{ version_id: deployed ? "v-new" : "v-old", percentage: 100 }]
      }]
    });
  }
  if (url.includes("/workers/scripts/domacatcher-preview/versions")) {
    if (method === "POST") return ok({ id: "v-new", number: 7 });
    if (url.includes("v-new")) {
      // Cloudflare models static assets separately from inherited named bindings.
      return ok({ resources: { script_runtime: { assets: { config: { html_handling: "auto-trailing-slash" } }, bindings: [] } } });
    }
    if (url.includes("per_page")) {
      return ok([{ id: "v-old" }]);
    }
    return ok({
      annotations: {},
      resources: {
        script_runtime: {
          assets: { config: { html_handling: "auto-trailing-slash" } },
          bindings: SITE_RUNTIME_BINDINGS,
          compatibility_date: "2026-12-20",
          compatibility_flags: [],
          usage_model: "standard"
        }
      }
    });
  }
  if (url.endsWith("/workers/scripts/domacatcher-preview") && method === "GET") {
    const form = new FormData();
    form.append("metadata", new Blob([JSON.stringify({ main_module: "worker.js" })], { type: "application/json" }));
    form.append("worker.js", new Blob(["export default { async fetch() { return new Response('site'); } }"], { type: "application/javascript+module" }), "worker.js");
    return new Response(form, { status: 200 });
  }
  return ok({});
}
`);
writeFileSync(PRELOAD, `
import { fetch as mockFetch } from "./.mock-cloudflare.mjs";
globalThis.fetch = mockFetch;
`);

function readCalls() {
  if (!existsSync(CALLS_FILE)) return [];
  return readFileSync(CALLS_FILE, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
function runScript(scriptRelPath, extraEnv = {}, args = []) {
  writeFileSync(CALLS_FILE, '');
  const result = spawnSync(process.execPath, [
    '--import', fileURLToPath(PRELOAD),
    fileURLToPath(new URL('../' + scriptRelPath, import.meta.url)),
    ...args
  ], {
    encoding: 'utf8',
    timeout: 180000,
    env: {
      ...process.env,
      CLOUDFLARE_ACCOUNT_ID: 'mock-account',
      CLOUDFLARE_API_TOKEN: 'mock-token',
      MOCK_CALLS_FILE: fileURLToPath(CALLS_FILE),
      APPLY_DEPLOY: '',
      APPLY_MIGRATIONS: '',
      ...extraEnv
    }
  });
  return { status: result.status, stdout: result.stdout || '', stderr: result.stderr || '', calls: readCalls() };
}
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const mutating = (calls) => calls.filter((c) => MUTATING.has(c.method));
const metaOf = (calls, method, urlPart) => calls.find((c) => c.method === method && c.url.includes(urlPart))?.metadata;

// --- Agent feed deploy -------------------------------------------------------
{
  const dry = runScript('scripts/deploy-agent-feed-worker.mjs');
  assert.equal(dry.status, 0, 'agent-feed validate-only must exit 0: ' + dry.stderr);
  assert.match(dry.stdout, /validateOnly": true/);
  assert.equal(mutating(dry.calls).length, 0, 'agent-feed validate-only must not mutate: ' + JSON.stringify(dry.calls));
  console.log('PASS agent-feed deploy: validate-only by default (zero mutations)');

  const applied = runScript('scripts/deploy-agent-feed-worker.mjs', { APPLY_DEPLOY: '1' });
  assert.equal(applied.status, 0, 'agent-feed APPLY_DEPLOY=1 must succeed against mock: ' + applied.stderr);
  assert.equal(applied.calls.filter((c) => c.method === 'PUT').length, 1, 'exactly one script PUT expected');
  const metadata = metaOf(applied.calls, 'PUT', '/workers/scripts/domacatcher-agent-feed');
  assert.ok(metadata, 'PUT metadata must be captured');
  assert.deepEqual(metadata.bindings.map((b) => b.name), ['DB'], 'only the non-secret DB binding is uploaded explicitly');
  assert.equal(metadata.bindings[0].database_id, 'ab427abd-38a7-4ed4-ac60-98020a1d197d', 'exact D1 binding preserved');
  assert.ok(metadata.keep_bindings.includes('secret_text'), 'secret types inherited via keep_bindings');
  assert.ok(!JSON.stringify(metadata.bindings).includes('FEED_TEST_SECRET'), 'secret binding never uploaded explicitly');
  console.log('PASS agent-feed deploy: APPLY_DEPLOY=1 uploads once; DB preserved, secret inherited via keep_bindings');
}

// --- Market Pulse deploy -----------------------------------------------------
{
  const dry = runScript('scripts/deploy-market-pulse-worker.mjs');
  assert.equal(dry.status, 0, 'pulse validate-only must exit 0: ' + dry.stderr);
  assert.match(dry.stdout, /validateOnly": true/);
  assert.equal(mutating(dry.calls).length, 0, 'pulse validate-only must not mutate');
  console.log('PASS market-pulse deploy: validate-only by default (zero mutations)');

  const applied = runScript('scripts/deploy-market-pulse-worker.mjs', { APPLY_DEPLOY: '1' });
  assert.equal(applied.status, 0, 'pulse APPLY_DEPLOY=1 must succeed against mock: ' + applied.stderr);
  assert.equal(applied.calls.filter((c) => c.method === 'POST' && c.url.includes('/versions')).length, 1, 'exactly one version POST expected');
  assert.equal(applied.calls.filter((c) => c.method === 'POST' && c.url.includes('/deployments')).length, 1, 'exactly one deployment POST expected');
  const metadata = metaOf(applied.calls, 'POST', '/versions');
  assert.ok(metadata, 'versions POST metadata must be captured');
  assert.deepEqual(metadata.bindings, [{ name: 'PULSE_HISTORY', type: 'kv_namespace', namespace_id: '52660a65fae34a879ff68c929b6df351' }],
    'exact KV binding preserved (script precondition: the only binding)');
  assert.ok(!JSON.stringify(metadata).includes('INTEL_DB'), 'ledger bindings must never appear in pulse metadata');
  console.log('PASS market-pulse deploy: APPLY_DEPLOY=1 uploads version + deployment once; KV binding exact, ledger absent');
}

// --- Cloudflare assets deploy --------------------------------------------------
{
  const dry = runScript('scripts/deploy-cloudflare-assets.mjs');
  assert.equal(dry.status, 0, 'assets validate-only must exit 0: ' + dry.stderr);
  assert.match(dry.stdout, /Validate-only: APPLY_DEPLOY is not set/);
  assert.equal(dry.calls.length, 0, 'assets validate-only must make zero Cloudflare calls: ' + JSON.stringify(dry.calls));
  console.log('PASS assets deploy: bare invocation is validate-only (zero network calls)');

  const flagDry = runScript('scripts/deploy-cloudflare-assets.mjs', {}, ['--dry-run']);
  assert.equal(flagDry.status, 0);
  assert.equal(flagDry.calls.length, 0, '--dry-run must make zero Cloudflare calls');
  console.log('PASS assets deploy: --dry-run preserved (zero network calls)');

  const applied = runScript('scripts/deploy-cloudflare-assets.mjs', { APPLY_DEPLOY: '1' });
  const posts = applied.calls.filter((c) => c.method === 'POST');
  assert.ok(posts.some((c) => c.url.includes('/assets-upload-session')), 'APPLY path must open an assets upload session: ' + JSON.stringify(applied.calls.map((c) => c.method + ' ' + c.url)));
  assert.equal(posts.filter((c) => c.url.includes('/versions')).length, 1, 'exactly one new Worker version expected');
  assert.equal(posts.filter((c) => c.url.includes('/deployments')).length, 1, 'exactly one deployment expected');
  const metadata = metaOf(applied.calls, 'POST', '/versions');
  assert.ok(metadata, 'versions POST metadata must be captured');
  assert.equal(metadata.assets.jwt, 'mock-upload-jwt', 'asset JWT from upload session is bound into the version');
  assert.deepEqual(metadata.bindings, [{ name: 'ASSETS', type: 'assets' }], 'only the explicit ASSETS binding is uploaded');
  assert.ok(metadata.keep_bindings.includes('d1') && metadata.keep_bindings.includes('secret_text'),
    'd1 + secret_text inherited via keep_bindings: ' + JSON.stringify(metadata.keep_bindings));
  assert.ok(!metadata.keep_bindings.includes('assets'), 'assets type is explicit, never inherited');
  assert.ok(!JSON.stringify(metadata.bindings).includes('API_TOKEN'), 'secret binding never uploaded explicitly');
  console.log('PASS assets deploy: APPLY_DEPLOY=1 -> upload-session + version + deployment; keep_bindings preserves d1/secrets');
}

// --- Intelligence Ledger migration ---------------------------------------------
{
  const plan = runScript('scripts/migrate-intelligence-ledger.mjs');
  assert.equal(plan.status, 0, 'migrate plan-only must exit 0: ' + plan.stderr);
  assert.match(plan.stdout, /validateOnly": true/);
  assert.equal(plan.calls.length, 0, 'migrate plan mode must make zero network calls: ' + JSON.stringify(plan.calls));
  console.log('PASS migrate-ledger: plan-only by default (zero network calls)');

  const applied = runScript('scripts/migrate-intelligence-ledger.mjs', { APPLY_MIGRATIONS: '1' });
  assert.equal(applied.status, 0, 'migrate APPLY_MIGRATIONS=1 must run against mock D1: ' + applied.stderr);
  assert.ok(applied.calls.some((c) => c.method === 'POST' && c.url.includes('/d1/')), 'expected D1 query calls');
  console.log('PASS migrate-ledger: APPLY_MIGRATIONS=1 applies against mock D1');
}

const assetDeploySource = readFileSync(new URL("../scripts/deploy-cloudflare-assets.mjs", import.meta.url), "utf8");
for (const path of ["workers/d3-dna/worker.js", "workers/d3-dna/config.js", "workers/agent-discovery/worker.js"]) {
  const prefix = path.slice(0, path.lastIndexOf("/") + 1);
  assert.ok(assetDeploySource.includes('path.startsWith("' + prefix + '")'),
    "asset-only sync must explicitly defer " + prefix + " to its dedicated Worker deployment workflow");
}
assert.ok(assetDeploySource.includes('path.startsWith("workers/")'),
  "unowned Worker runtime files must remain blocked from the asset-only sync");
console.log('\nDeploy safety-gates test passed: validate-only by default; dedicated agent/D3 Workers are delegated; other runtime changes remain blocked.');
process.exit(0);
