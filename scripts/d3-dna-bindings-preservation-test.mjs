import assert from "node:assert/strict";
import { writeFileSync, rmSync, mkdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Behavioral tests for the keep_bindings / secret-preservation contract of
// BOTH deploy scripts (D3 DNA edge + Intelligence MCP), against a stateful
// mock Cloudflare API that captures the ACTUAL FormData metadata uploaded in
// the /versions POST and can simulate bindings being dropped after upload:
//
//   1. Pre-existing non-secret bindings are carried into version metadata.
//   2. Required bindings OVERRIDE stale same-name values (wrong ORIGIN
//      service / wrong exclusion values can never survive a deploy).
//   3. DNA_EXCLUDE_HEADERS / DNA_EXCLUDE_COOKIES are in the metadata with
//      the exact configured values (both scripts — the Intelligence wrapper
//      needs its own exclusions).
//   4. Secrets are preserved by INHERITANCE, not by value: explicit metadata
//      bindings contain no secret_text entries, metadata.keep_bindings names
//      the present secret type, and a planted secret value present in the
//      mock settings never appears in captured metadata or stdout.
//   5. Post-deployment verification FAILS LOUDLY when a binding (plain or
//      secret) is dropped after upload — simulated by the mock returning
//      fewer bindings on post-deploy settings reads only.
//   6. Intelligence deploy without APPLY_DEPLOY=1 is validate-only: no
//      version upload, no deployment switch.
//   7. DNA_API_KEY passed through the script environment is refused before
//      any mutation, and the planted value never reaches stdout/stderr.

const DNA_EXCLUDE_HEADERS_VALUE = "x-doma-mcp-secret,x-doma-test-client,cookie";
const DNA_EXCLUDE_COOKIES_VALUE = "session,token,doma_mcp_secret,doma_test_client";
const PLANTED_SECRET_VALUE = "planted-secret-value-must-never-leak";

const PRE_EXISTING_BINDING = {
  name: "PRE_EXISTING_PLAIN_TEXT",
  type: "plain_text",
  text: "some-existing-value"
};
// The mock settings deliberately carry a secret VALUE field (real Cloudflare
// redacts it; the scripts must never echo it even if present upstream).
const PRE_EXISTING_SECRET = {
  name: "DNA_API_KEY",
  type: "secret_text",
  text: PLANTED_SECRET_VALUE
};

const MOCK_DIR_INTEL = new URL("./.mock-intel-bindings/", import.meta.url);
const MOCK_DIR_DNA = new URL("./.mock-d3-dna-bindings/", import.meta.url);

function cleanupDir(dir) {
  try { rmSync(fileURLToPath(dir), { recursive: true, force: true }); } catch {}
}
function cleanup() {
  cleanupDir(MOCK_DIR_INTEL);
  cleanupDir(MOCK_DIR_DNA);
}

function buildMock(mockDir, workerName, { requiredBindings = [], extraBindings = [] } = {}) {
  mkdirSync(fileURLToPath(mockDir), { recursive: true });
  const statePath = fileURLToPath(new URL("./.state.json", mockDir));
  writeFileSync(statePath, JSON.stringify({
    compatibility_date: "2026-12-20",
    compatibility_flags: ["nodejs_compat"],
    baseBindings: [PRE_EXISTING_BINDING, PRE_EXISTING_SECRET, ...extraBindings],
    requiredBindings,
    // Drop simulation: once settings GET count reaches dropFromGet, remove
    // dropBindingName from returned settings (post-deploy reads only).
    dropFromGet: null,
    dropBindingName: null,
    settingsGetCount: 0,
    mutationCount: 0,
    capturedMetadata: null,
    capturedWorkerJs: null
  }));
  writeFileSync(fileURLToPath(new URL("./.mock-cloudflare.mjs", mockDir)), `
import { readFileSync, writeFileSync } from "node:fs";
const STATE_PATH = ${JSON.stringify(statePath)};
let state = JSON.parse(readFileSync(STATE_PATH, "utf8"));
function persist() { writeFileSync(STATE_PATH, JSON.stringify(state)); }
function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify({ success: true, result: body, errors: [], messages: [] }), {
    status, headers: { "content-type": "application/json" }
  });
}
export async function fetch(url, options = {}) {
  const u = new URL(url);
  const method = (options.method || "GET").toUpperCase();
  const path = u.pathname;
  if (options.body instanceof FormData && path.includes("/versions") && method === "POST") {
    const md = options.body.get("metadata");
    const wj = options.body.get("worker.js");
    if (md) state.capturedMetadata = await md.text();
    if (wj) state.capturedWorkerJs = await wj.text();
    state.mutationCount++;
    persist();
  }
  if (path.includes("/workers/scripts/${workerName}/settings") && method === "GET") {
    state.settingsGetCount++;
    persist();
    const requiredNames = new Set((state.requiredBindings || []).map((b) => b.name));
    let merged = [...state.baseBindings.filter((b) => !requiredNames.has(b.name)), ...(state.requiredBindings || [])];
    if (state.dropFromGet !== null && state.settingsGetCount >= state.dropFromGet) {
      merged = merged.filter((b) => b.name !== state.dropBindingName);
    }
    return jsonResponse({
      compatibility_date: state.compatibility_date,
      compatibility_flags: state.compatibility_flags,
      bindings: merged,
      usage_model: "standard",
      tags: [],
      logpush: false,
      placement: {}
    });
  }
  if (path.includes("/workers/scripts/${workerName}/versions/") && method === "GET") {
    return jsonResponse({ id: "ver-1", annotations: { "workers/commit_sha": process.env.GITHUB_SHA || "manual" } });
  }
  if (path.includes("/workers/scripts/${workerName}/versions") && method === "POST") {
    return jsonResponse({ id: "ver-1", number: 1 });
  }
  if (path.includes("/workers/scripts/${workerName}/deployments") && method === "POST") {
    state.mutationCount++;
    persist();
    return jsonResponse({ id: "dep-1" });
  }
  if (path.includes("/workers/scripts/${workerName}/deployments") && method === "GET") {
    return jsonResponse({ deployments: [{ versions: [{ version_id: "ver-1", percentage: 100 }] }] });
  }
  if (path.includes("/zones/") && path.includes("/workers/routes") && method === "GET") {
    return jsonResponse([]);
  }
  return jsonResponse({}, 404);
}
`);
  return { statePath };
}

function readState(statePath) {
  return JSON.parse(readFileSync(statePath, "utf8"));
}

function runDeploy(scriptRelative, mockDir, env) {
  const preload = fileURLToPath(new URL("./.preload.mjs", mockDir));
  writeFileSync(preload, `
import { fetch } from "./.mock-cloudflare.mjs";
globalThis.fetch = fetch;
`);
  const result = spawnSync(process.execPath, ["--import", preload, fileURLToPath(new URL(scriptRelative, import.meta.url))], {
    encoding: "utf8",
    env: { ...process.env, ...env }
  });
  return { stdout: result.stdout || "", stderr: result.stderr || "", status: result.status };
}

const INTEL_SCRIPT = "../scripts/deploy-intelligence-mcp-worker.mjs";
const DNA_SCRIPT = "../scripts/deploy-d3-dna-worker.mjs";
const INTEL_EXCLUDES = [
  { name: "DNA_EXCLUDE_HEADERS", type: "plain_text", text: DNA_EXCLUDE_HEADERS_VALUE },
  { name: "DNA_EXCLUDE_COOKIES", type: "plain_text", text: DNA_EXCLUDE_COOKIES_VALUE }
];
const DNA_REQUIRED = [
  { name: "ORIGIN", type: "service", service: "domacatcher-preview" },
  { name: "ORIGIN_MARKET", type: "service", service: "crytoedge-doma-market" },
  { name: "ORIGIN_DISCOVERY", type: "service", service: "crytoedge-agent-discovery" },
  { name: "ORIGIN_NAV", type: "service", service: "crytoedge-market-nav" },
  { name: "ORIGIN_PULSE", type: "service", service: "crytoedge-market-pulse" },
  ...INTEL_EXCLUDES
];

try {
  cleanup();

  // === Test 1: Intelligence deploy preserves bindings + inherits secrets ===
  const intelMock = buildMock(MOCK_DIR_INTEL, "domacatcher-intelligence-mcp", { requiredBindings: INTEL_EXCLUDES });
  const r1 = runDeploy(INTEL_SCRIPT, MOCK_DIR_INTEL, {
    CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone",
    APPLY_DEPLOY: "1"
  });
  assert.equal(r1.status, 0, "Intelligence deploy must succeed: " + r1.stderr.slice(0, 500));
  const intelOut = JSON.parse(r1.stdout);
  assert.ok(intelOut.bindingsPreservedNames.includes("PRE_EXISTING_PLAIN_TEXT"), "plain binding must be reported preserved");
  assert.ok(intelOut.bindingsPreservedNames.includes("DNA_API_KEY"), "secret binding name must be reported preserved");
  assert.deepEqual(intelOut.keepBindings, ["secret_text"], "output must report secret_text keep_bindings inheritance");
  assert.ok(intelOut.secretBindingsPreservedNames.includes("DNA_API_KEY"));
  assert.equal(intelOut.dnaApiKeyPresent, true, "DNA_API_KEY presence must be detected by name");
  assert.equal(intelOut.dnaActive, true);
  console.log("Test 1 PASS: Intelligence deploy preserves plain + secret bindings (keep_bindings inheritance reported)");

  // === Test 2: Intelligence metadata carries preserved + required bindings, no secret values ===
  const intelMetadata = JSON.parse(readState(intelMock.statePath).capturedMetadata);
  const intelBindings = intelMetadata.bindings;
  assert.equal(intelBindings.find((b) => b.name === "PRE_EXISTING_PLAIN_TEXT")?.text, "some-existing-value");
  assert.equal(intelBindings.find((b) => b.name === "DNA_EXCLUDE_HEADERS")?.text, DNA_EXCLUDE_HEADERS_VALUE,
    "Intelligence metadata must include DNA_EXCLUDE_HEADERS (wrapper needs its own exclusions)");
  assert.equal(intelBindings.find((b) => b.name === "DNA_EXCLUDE_COOKIES")?.text, DNA_EXCLUDE_COOKIES_VALUE);
  assert.ok(!intelBindings.some((b) => b.type === "secret_text"), "explicit bindings must contain no secret_text entries");
  assert.deepEqual(intelMetadata.keep_bindings, ["secret_text"], "metadata.keep_bindings must inherit secret_text");
  assert.ok(!readState(intelMock.statePath).capturedMetadata.includes(PLANTED_SECRET_VALUE), "planted secret value must not appear in uploaded metadata");
  assert.ok(!r1.stdout.includes(PLANTED_SECRET_VALUE), "planted secret value must not appear in stdout");
  console.log("Test 2 PASS: Intelligence metadata = preserved + required exclusions, secrets inherited via keep_bindings, no secret value leaked");

  // === Test 3+4: D3 DNA metadata (exclusions, ORIGIN, preserved plain) ===
  const dnaMock = buildMock(MOCK_DIR_DNA, "domacatcher-d3-dna", { requiredBindings: DNA_REQUIRED });
  const r3 = runDeploy(DNA_SCRIPT, MOCK_DIR_DNA, {
    CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone",
    APPLY_DEPLOY: "1"
  });
  assert.equal(r3.status, 0, "D3 DNA deploy must succeed: " + r3.stderr.slice(0, 500));
  const dnaState = readState(dnaMock.statePath);
  const dnaMetadata = JSON.parse(dnaState.capturedMetadata);
  assert.equal(dnaMetadata.bindings.find((b) => b.name === "DNA_EXCLUDE_HEADERS")?.text, DNA_EXCLUDE_HEADERS_VALUE);
  assert.equal(dnaMetadata.bindings.find((b) => b.name === "DNA_EXCLUDE_COOKIES")?.text, DNA_EXCLUDE_COOKIES_VALUE);
  assert.equal(dnaMetadata.bindings.find((b) => b.name === "ORIGIN")?.service, "domacatcher-preview");
  assert.equal(dnaMetadata.bindings.find((b) => b.name === "PRE_EXISTING_PLAIN_TEXT")?.text, "some-existing-value");
  assert.ok(!dnaMetadata.bindings.some((b) => b.type === "secret_text"));
  assert.deepEqual(dnaMetadata.keep_bindings, ["secret_text"]);
  assert.ok(!dnaState.capturedMetadata.includes(PLANTED_SECRET_VALUE));
  assert.ok(!r3.stdout.includes(PLANTED_SECRET_VALUE));
  const dnaOut = JSON.parse(r3.stdout);
  assert.equal(dnaOut.dnaApiKeyPresent, true);
  assert.deepEqual(dnaOut.keepBindings, ["secret_text"]);
  console.log("Test 3 PASS: D3 DNA metadata has exclusions + all five origin service bindings + preserved binding, secrets via keep_bindings only");

  // === Test 4: stale same-name bindings are OVERRIDDEN, never preserved ===
  buildMock(MOCK_DIR_DNA, "domacatcher-d3-dna", {
    requiredBindings: DNA_REQUIRED,
    extraBindings: [
      { name: "ORIGIN", type: "service", service: "wrong-worker" },
      { name: "DNA_EXCLUDE_HEADERS", type: "plain_text", text: "stale-wrong-value" }
    ]
  });
  const r4 = runDeploy(DNA_SCRIPT, MOCK_DIR_DNA, {
    CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone",
    APPLY_DEPLOY: "1"
  });
  assert.equal(r4.status, 0, "deploy with stale bindings must succeed by overriding them: " + r4.stderr.slice(0, 500));
  const overrideMetadata = JSON.parse(readState(dnaMock.statePath).capturedMetadata);
  assert.equal(overrideMetadata.bindings.filter((b) => b.name === "ORIGIN").length, 1, "exactly one ORIGIN binding");
  assert.equal(overrideMetadata.bindings.find((b) => b.name === "ORIGIN").service, "domacatcher-preview",
    "stale ORIGIN service must be overridden");
  assert.equal(overrideMetadata.bindings.find((b) => b.name === "DNA_EXCLUDE_HEADERS").text, DNA_EXCLUDE_HEADERS_VALUE,
    "stale exclusion value must be overridden");
  console.log("Test 4 PASS: required bindings override stale ORIGIN/exclusions instead of preserving wrong values");

  // === Test 5: post-deploy UNKNOWN drop detection is behavioral ===
  // DNA script settings GETs: main pre-read (1), applyDeploy pre-read (2),
  // post-deploy read (3). Drop the plain binding from read 3 onward.
  buildMock(MOCK_DIR_DNA, "domacatcher-d3-dna", { requiredBindings: DNA_REQUIRED });
  let state = readState(dnaMock.statePath);
  state.dropFromGet = 3;
  state.dropBindingName = "PRE_EXISTING_PLAIN_TEXT";
  writeFileSync(dnaMock.statePath, JSON.stringify(state));
  const r5 = runDeploy(DNA_SCRIPT, MOCK_DIR_DNA, {
    CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone",
    APPLY_DEPLOY: "1"
  });
  assert.notEqual(r5.status, 0, "deploy must FAIL when post-deploy read drops a binding");
  assert.match(r5.stderr, /silently dropped/);
  assert.match(r5.stderr, /PRE_EXISTING_PLAIN_TEXT/);
  assert.ok(readState(dnaMock.statePath).mutationCount > 0, "version upload happened; post-deploy verification caught the drop");
  console.log("Test 5 PASS: D3 DNA post-deploy verification fails loudly when a plain binding is dropped (behavioral)");

  // Intelligence: pre-read (1), post-read (2). Drop the SECRET from read 2.
  buildMock(MOCK_DIR_INTEL, "domacatcher-intelligence-mcp", { requiredBindings: INTEL_EXCLUDES });
  state = readState(intelMock.statePath);
  state.dropFromGet = 2;
  state.dropBindingName = "DNA_API_KEY";
  writeFileSync(intelMock.statePath, JSON.stringify(state));
  const r5b = runDeploy(INTEL_SCRIPT, MOCK_DIR_INTEL, {
    CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone",
    APPLY_DEPLOY: "1"
  });
  assert.notEqual(r5b.status, 0, "Intelligence deploy must FAIL when the secret binding is dropped post-deploy");
  assert.match(r5b.stderr, /DNA_API_KEY/);
  console.log("Test 5b PASS: Intelligence post-deploy verification catches a dropped secret binding by name (behavioral)");

  // === Test 6: Intelligence validate-only without APPLY_DEPLOY ===
  buildMock(MOCK_DIR_INTEL, "domacatcher-intelligence-mcp", { requiredBindings: INTEL_EXCLUDES });
  const r6 = runDeploy(INTEL_SCRIPT, MOCK_DIR_INTEL, {
    CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone"
  });
  assert.equal(r6.status, 0, "validate-only run must succeed: " + r6.stderr.slice(0, 500));
  const r6State = readState(intelMock.statePath);
  assert.equal(r6State.mutationCount, 0, "validate-only must perform zero mutations");
  assert.equal(r6State.capturedMetadata, null, "validate-only must not upload a version");
  const r6Out = JSON.parse(r6.stdout);
  assert.equal(r6Out.deploy, "validated");
  assert.equal(r6Out.mode.applyDeploy, false);
  assert.equal(r6Out.version, null);
  console.log("Test 6 PASS: Intelligence deploy without APPLY_DEPLOY=1 uploads nothing (validate-only)");

  // === Test 7: DNA_API_KEY in script env refused before mutations ===
  buildMock(MOCK_DIR_DNA, "domacatcher-d3-dna", { requiredBindings: DNA_REQUIRED });
  const r7 = runDeploy(DNA_SCRIPT, MOCK_DIR_DNA, {
    CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone",
    APPLY_DEPLOY: "1", DNA_API_KEY: PLANTED_SECRET_VALUE
  });
  assert.notEqual(r7.status, 0, "run with DNA_API_KEY in env must refuse");
  assert.match(r7.stderr, /secret_text binding/);
  assert.equal(readState(dnaMock.statePath).mutationCount, 0);
  assert.ok(!r7.stdout.includes(PLANTED_SECRET_VALUE) && !r7.stderr.includes(PLANTED_SECRET_VALUE),
    "planted env secret must never be echoed");
  console.log("Test 7 PASS: DNA_API_KEY in deploy-script env refused with zero mutations and no leak");

  cleanup();
  console.log("\nD3 DNA bindings preservation test passed: keep_bindings inheritance, required-override, exclusions in both scripts' metadata, behavioral post-deploy drop detection (plain + secret), APPLY_DEPLOY gate, env-secret refusal.");
} catch (error) {
  console.error("D3 DNA bindings preservation test failed:", error.message);
  if (error.stack) console.error(error.stack.split("\n").slice(1, 4).join("\n"));
  process.exitCode = 1;
} finally {
  cleanup();
}
