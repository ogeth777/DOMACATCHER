// Behavioral safety-gate test for the production-mutating scripts.
//
// Repo standard (see scripts/cloudflare-bindings.mjs): every script that can
// mutate Cloudflare production must be validate-only BY DEFAULT and mutate
// only with an explicit opt-in (APPLY_DEPLOY=1 / APPLY_MIGRATIONS=1).
// The D3 DNA deploy scripts were already gated this way; this test locks in
// the same property for the remaining scripts that previously deployed (or
// migrated) on a bare invocation:
//
//   scripts/deploy-agent-feed-worker.mjs        (APPLY_DEPLOY)
//   scripts/deploy-market-pulse-worker.mjs      (APPLY_DEPLOY)
//   scripts/deploy-cloudflare-assets.mjs        (APPLY_DEPLOY; --dry-run kept)
//   scripts/migrate-intelligence-ledger.mjs     (APPLY_MIGRATIONS)
//
// Method: spawn each script as a subprocess with globalThis.fetch replaced by
// a mock Cloudflare API (the same preload technique as
// d3-dna-deploy-route-test.mjs). Without the opt-in the scripts must exit 0
// having made ZERO mutating calls; with the opt-in they must reach the
// mutation calls exactly as before.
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

function record(method, url) {
  if (callsFile) appendFileSync(callsFile, JSON.stringify({ method, url: String(url) }) + "\\n");
}
function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
function ok(result) { return json({ success: true, result }); }

const AGENT_FEED_SETTINGS = {
  bindings: [{ name: "DB", type: "d1", database_id: "ab427abd-38a7-4ed4-ac60-98020a1d197d" }],
  compatibility_date: "2026-12-20",
  compatibility_flags: [],
  usage_model: "standard",
  tags: [],
  logpush: false,
  placement: {}
};
const PULSE_SETTINGS = {
  bindings: [{ name: "PULSE_HISTORY", type: "kv_namespace", namespace_id: "52660a65fae34a879ff68c929b6df351" }],
  compatibility_date: "2026-01-01",
  compatibility_flags: [],
  usage_model: "standard"
};

export async function fetch(input, init = {}) {
  const url = String(input && input.url ? input.url : input);
  const method = String(init.method || "GET").toUpperCase();
  record(method, url);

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
  if (url.includes("/workers/scripts/domacatcher-agent-feed/settings")) {
    return ok(AGENT_FEED_SETTINGS);
  }
  if (url.includes("/workers/scripts/domacatcher-agent-feed/deployments")) {
    return ok({ deployments: [{ id: "d1", versions: [{ version_id: "v1", percentage: 100 }] }] });
  }
  if (url.includes("/workers/scripts/domacatcher-agent-feed")) {
    return ok({}); // script PUT upload
  }
  if (url.includes("/workers/scripts/crytoedge-market-pulse/settings")) {
    return ok(PULSE_SETTINGS);
  }
  if (url.includes("/workers/scripts/crytoedge-market-pulse/schedules")) {
    schedulesCalls += 1;
    // Script reads an array pre-deploy and { schedules } post-deploy.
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
    timeout: 120000,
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
  console.log('PASS agent-feed deploy: APPLY_DEPLOY=1 uploads exactly once');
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
  console.log('PASS market-pulse deploy: APPLY_DEPLOY=1 uploads version + deployment once');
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
  assert.ok(applied.calls.length >= 1, 'APPLY_DEPLOY=1 must enter the deploy path (network attempted)');
  console.log('PASS assets deploy: APPLY_DEPLOY=1 enters deploy path');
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

console.log('\nDeploy safety-gates test passed: every production-mutating script is validate-only by default and mutates only behind its explicit opt-in.');
process.exit(0);
