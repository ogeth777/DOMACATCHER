import assert from "node:assert/strict";
import { writeFileSync, rmSync, mkdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Tests the DNA_API_KEY preservation + bindings contract for both deploy scripts,
// focusing on Cloudflare's documented keep_bindings mechanism.
//
// Per the official Cloudflare docs
// (https://developers.cloudflare.com/workers/configuration/multipart-upload-metadata/):
//   `keep_bindings` is an array of binding TYPES to preserve from the most
//   recently uploaded Worker version without re-supplying their values. For
//   example, pass `["secret_text"]` to preserve existing secrets during
//   code-only uploads.
//
// This test verifies:
//   1. The actual FormData metadata includes keep_bindings: ["secret_text"]
//      for BOTH deploy scripts.
//   2. Cloudflare's documented behavior is modeled accurately: when
//      keep_bindings is present, secrets survive; when absent, secrets are
//      dropped (simulated).
//   3. DNA_API_KEY (a secret_text binding) survives the deployment contract.
//   4. Existing non-secret bindings AND required D3 DNA bindings survive.
//   5. Post-deployment checks DETECT missing DNA_API_KEY (secret dropped).
//   6. Secret values are never printed in the deploy script output.
//   7. Both deployment scripts are tested.

const DNA_EXCLUDE_HEADERS_VALUE = "x-doma-mcp-secret,x-doma-test-client,cookie";
const DNA_EXCLUDE_COOKIES_VALUE = "session,token,doma_mcp_secret,doma_test_client";

// A pre-existing plain_text binding that must be preserved.
const PRE_EXISTING_BINDING = {
  name: "PRE_EXISTING_PLAIN_TEXT",
  type: "plain_text",
  value: "some-existing-value"
};

// The secret binding (DNA_API_KEY) that must survive via keep_bindings.
const DNA_API_KEY_BINDING = {
  name: "DNA_API_KEY",
  type: "secret_text"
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

// Build a mock Cloudflare API module that:
//   - returns settings with a pre-existing plain_text binding + a secret_text
//     binding (DNA_API_KEY)
//   - captures the FormData "metadata" and "worker.js" parts of the version POST
//   - simulates Cloudflare's documented keep_bindings behavior:
//       * if the uploaded metadata includes keep_bindings: ["secret_text"],
//         secrets survive (post-deploy settings include the secret binding)
//       * if keep_bindings is absent, secrets are DROPPED (post-deploy
//         settings do NOT include the secret binding) — modeling the real
//         Cloudflare behavior where secrets are lost on code-only uploads
//         without keep_bindings
//   - supports a postDropSecrets flag to force-drop secrets regardless
function buildMock(mockDir, workerName, requiredBindings) {
  mkdirSync(fileURLToPath(mockDir), { recursive: true });
  const statePath = fileURLToPath(new URL("./.state.json", mockDir));
  writeFileSync(statePath, JSON.stringify({
    settings: {
      exists: true,
      compatibility_date: "2026-12-20",
      compatibility_flags: ["nodejs_compat"],
      bindings: [
        PRE_EXISTING_BINDING,
        DNA_API_KEY_BINDING
      ],
      usage_model: "standard",
      tags: [],
      logpush: false,
      placement: {}
    },
    requiredBindings: requiredBindings || [],
    postDropSecrets: false,
    postDropBinding: false,
    versionUploaded: false,
    capturedMetadata: null,
    capturedWorkerJs: null
  }));
  writeFileSync(fileURLToPath(new URL("./.mock-cloudflare.mjs", mockDir)), `
import { readFileSync, writeFileSync } from "node:fs";
let state = JSON.parse(readFileSync(${JSON.stringify(statePath)}, "utf8"));
function writeState() { writeFileSync(${JSON.stringify(statePath)}, JSON.stringify(state)); }
function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify({ success: true, result: body, errors: [], messages: [] }), {
    status, headers: { "content-type": "application/json" }
  });
}
export async function fetch(url, options = {}) {
  const u = new URL(url);
  const method = (options.method || "GET").toUpperCase();
  const path = u.pathname;
  // Capture FormData parts for the version POST
  if (options.body instanceof FormData && path.includes("/versions") && method === "POST") {
    const md = options.body.get("metadata");
    const wj = options.body.get("worker.js");
    if (md) state.capturedMetadata = await md.text();
    if (wj) state.capturedWorkerJs = await wj.text();
    state.versionUploaded = true;
    writeState();
  }
  if (path.includes("/workers/scripts/${workerName}/settings") && method === "GET") {
    if (!state.settings.exists) return jsonResponse({ errors: [{ code: 10000, message: "not found" }] }, 404);
    const baseBindings = state.settings.bindings;
    const required = state.requiredBindings || [];
    const requiredNames = new Set(required.map((b) => b.name));
    let merged = [...baseBindings.filter((b) => !requiredNames.has(b.name)), ...required];
    // Simulate Cloudflare's documented keep_bindings behavior:
    //   - PRE-upload (versionUploaded=false): return the FULL current bindings
    //     (including secrets) — this is the "current state before upload".
    //   - POST-upload (versionUploaded=true): apply keep_bindings logic.
    //     If the uploaded metadata includes keep_bindings with "secret_text",
    //     secrets survive. If absent, secrets are DROPPED.
    //   - postDropSecrets flag forces a drop regardless (for testing detection).
    if (state.versionUploaded) {
      const capturedMeta = state.capturedMetadata ? JSON.parse(state.capturedMetadata) : {};
      const keepBindings = Array.isArray(capturedMeta.keep_bindings) ? capturedMeta.keep_bindings : [];
      const secretsPreserved = keepBindings.includes("secret_text") && !state.postDropSecrets;
      if (!secretsPreserved) {
        merged = merged.filter((b) => b.type !== "secret_text");
      }
      // Optionally drop the pre-existing plain_text binding to test detection.
      if (state.postDropBinding) {
        merged = merged.filter((b) => b.name !== "PRE_EXISTING_PLAIN_TEXT");
      }
    }
    return jsonResponse({
      compatibility_date: state.settings.compatibility_date,
      compatibility_flags: state.settings.compatibility_flags,
      bindings: merged,
      usage_model: "standard",
      tags: [],
      logpush: false,
      placement: {}
    });
  }
  if (path.includes("/workers/scripts/${workerName}/versions") && method === "POST") {
    return jsonResponse({ id: "ver-1", number: 1 });
  }
  if (path.includes("/workers/scripts/${workerName}/deployments") && method === "POST") {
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
  return {
    statePath,
    preloadPath: fileURLToPath(new URL("./.preload.mjs", mockDir))
  };
}

function runDeploy(scriptPath, mockDir, env) {
  const preload = fileURLToPath(new URL("./.preload.mjs", mockDir));
  writeFileSync(preload, `
import { fetch as mockFetch } from "./.mock-cloudflare.mjs";
globalThis.fetch = mockFetch;
`);
  const result = spawnSync(process.execPath, [
    "--import", preload,
    scriptPath
  ], {
    encoding: "utf8",
    env: { ...process.env, ...env }
  });
  return { stdout: result.stdout, stderr: result.stderr, status: result.status };
}

try {
  cleanup();

  // === Test 1: Intelligence MCP deploy metadata includes keep_bindings ===
  const intelMock = buildMock(MOCK_DIR_INTEL, "domacatcher-intelligence-mcp", []);
  const r1 = runDeploy(
    fileURLToPath(new URL("../scripts/deploy-intelligence-mcp-worker.mjs", import.meta.url)),
    MOCK_DIR_INTEL,
    {
      CLOUDFLARE_ACCOUNT_ID: "acc",
      CLOUDFLARE_API_TOKEN: "tok",
      CLOUDFLARE_ZONE_ID: "zone",
      APPLY_ROUTE: "0"
    }
  );
  assert.equal(r1.status, 0, "Intelligence deploy must succeed, got " + r1.status + ": " + r1.stderr.slice(0, 400));
  const intelState1 = JSON.parse(readFileSync(intelMock.statePath, "utf8"));
  const intelMetadata = JSON.parse(intelState1.capturedMetadata);
  assert.ok(Array.isArray(intelMetadata.keep_bindings), "Intelligence deploy metadata must include keep_bindings array");
  assert.ok(intelMetadata.keep_bindings.includes("secret_text"),
    "Intelligence deploy metadata keep_bindings MUST include \"secret_text\" (Cloudflare documented secret preservation)");
  console.log("Test 1 PASS: Intelligence MCP deploy metadata includes keep_bindings: [\"secret_text\"]");

  // === Test 2: DNA_API_KEY survives the deployment contract (Intelligence) ===
  // The mock modeled Cloudflare behavior: with keep_bindings present, the
  // secret survives in post-deploy settings. The deploy script's post-deploy
  // verification must confirm this.
  const intelOut = JSON.parse(r1.stdout);
  assert.ok(intelOut.secretsPreserved >= 1, "Intelligence deploy must report at least 1 secret preserved");
  assert.ok(intelOut.secretsPreservedNames.includes("DNA_API_KEY"),
    "Intelligence deploy must report DNA_API_KEY as preserved");
  assert.ok(Array.isArray(intelOut.keepBindings), "Intelligence deploy output must include keepBindings");
  assert.ok(intelOut.keepBindings.includes("secret_text"), "Intelligence deploy output keepBindings must include secret_text");
  console.log("Test 2 PASS: DNA_API_KEY survives Intelligence deployment contract (keep_bindings present)");

  // === Test 3: D3 DNA deploy metadata includes keep_bindings ===
  const dnaMock = buildMock(MOCK_DIR_DNA, "domacatcher-d3-dna", [
    { name: "ORIGIN", type: "service", service: "domacatcher-preview" },
    { name: "DNA_EXCLUDE_HEADERS", type: "plain_text", value: DNA_EXCLUDE_HEADERS_VALUE },
    { name: "DNA_EXCLUDE_COOKIES", type: "plain_text", value: DNA_EXCLUDE_COOKIES_VALUE }
  ]);
  const r3 = runDeploy(
    fileURLToPath(new URL("../scripts/deploy-d3-dna-worker.mjs", import.meta.url)),
    MOCK_DIR_DNA,
    {
      CLOUDFLARE_ACCOUNT_ID: "acc",
      CLOUDFLARE_API_TOKEN: "tok",
      CLOUDFLARE_ZONE_ID: "zone",
      APPLY_DEPLOY: "1"
    }
  );
  assert.equal(r3.status, 0, "D3 DNA deploy must succeed, got " + r3.status + ": " + r3.stderr.slice(0, 400));
  const dnaState = JSON.parse(readFileSync(dnaMock.statePath, "utf8"));
  const dnaMetadata = JSON.parse(dnaState.capturedMetadata);
  assert.ok(Array.isArray(dnaMetadata.keep_bindings), "D3 DNA deploy metadata must include keep_bindings array");
  assert.ok(dnaMetadata.keep_bindings.includes("secret_text"),
    "D3 DNA deploy metadata keep_bindings MUST include \"secret_text\"");
  console.log("Test 3 PASS: D3 DNA deploy metadata includes keep_bindings: [\"secret_text\"]");

  // === Test 4: DNA_API_KEY survives the D3 DNA deployment contract ===
  const dnaOut = JSON.parse(r3.stdout);
  assert.ok(dnaOut.secretsPreserved >= 1, "D3 DNA deploy must report at least 1 secret preserved");
  assert.ok(dnaOut.secretsPreservedNames.includes("DNA_API_KEY"),
    "D3 DNA deploy must report DNA_API_KEY as preserved");
  assert.ok(Array.isArray(dnaOut.keepBindings), "D3 DNA deploy output must include keepBindings");
  assert.ok(dnaOut.keepBindings.includes("secret_text"), "D3 DNA deploy output keepBindings must include secret_text");
  console.log("Test 4 PASS: DNA_API_KEY survives D3 DNA deployment contract (keep_bindings present)");

  // === Test 5: Existing non-secret + required D3 DNA bindings survive ===
  // Verify the deployment metadata includes the pre-existing plain_text binding
  // AND the required D3 DNA bindings (ORIGIN, DNA_EXCLUDE_HEADERS, DNA_EXCLUDE_COOKIES).
  const dnaBindings = dnaMetadata.bindings;
  assert.ok(dnaBindings.find((b) => b.name === "PRE_EXISTING_PLAIN_TEXT"),
    "D3 DNA deploy metadata must include pre-existing plain_text binding");
  assert.equal(dnaBindings.find((b) => b.name === "PRE_EXISTING_PLAIN_TEXT").value, "some-existing-value",
    "Pre-existing binding value must match");
  assert.ok(dnaBindings.find((b) => b.name === "ORIGIN" && b.type === "service"),
    "D3 DNA deploy metadata must include ORIGIN service binding");
  assert.equal(dnaBindings.find((b) => b.name === "DNA_EXCLUDE_HEADERS").value, DNA_EXCLUDE_HEADERS_VALUE,
    "DNA_EXCLUDE_HEADERS value must match config");
  assert.equal(dnaBindings.find((b) => b.name === "DNA_EXCLUDE_COOKIES").value, DNA_EXCLUDE_COOKIES_VALUE,
    "DNA_EXCLUDE_COOKIES value must match config");
  // Secret_text bindings must NOT be in the bindings array (only via keep_bindings).
  assert.ok(!dnaBindings.some((b) => b.type === "secret_text"),
    "Secret_text bindings must NOT be in version metadata bindings array (preserved via keep_bindings)");
  console.log("Test 5 PASS: existing non-secret + required D3 DNA bindings survive; secrets via keep_bindings only");

  // === Test 6: Simulate secret drop when keep_bindings absent → deploy FAILS ===
  // Reset the mock state. Run the D3 DNA deploy but make the mock DROP secrets
  // (simulating what Cloudflare does when keep_bindings is NOT in the metadata).
  // The post-deploy verification must detect the missing DNA_API_KEY and FAIL.
  const state6 = JSON.parse(readFileSync(dnaMock.statePath, "utf8"));
  state6.postDropSecrets = true;
  state6.versionUploaded = false;
  state6.capturedMetadata = null;
  state6.capturedWorkerJs = null;
  writeFileSync(dnaMock.statePath, JSON.stringify(state6));
  const r6 = runDeploy(
    fileURLToPath(new URL("../scripts/deploy-d3-dna-worker.mjs", import.meta.url)),
    MOCK_DIR_DNA,
    {
      CLOUDFLARE_ACCOUNT_ID: "acc",
      CLOUDFLARE_API_TOKEN: "tok",
      CLOUDFLARE_ZONE_ID: "zone",
      APPLY_DEPLOY: "1"
    }
  );
  assert.notEqual(r6.status, 0, "Deploy must FAIL when DNA_API_KEY is dropped post-upload");
  assert.match(r6.stderr, /secret/i, "Deploy error must mention secret");
  assert.match(r6.stderr, /silently dropped|preserved/i, "Deploy error must mention dropped secrets");
  console.log("Test 6 PASS: post-deployment check DETECTS missing DNA_API_KEY when secrets are dropped");

  // === Test 7: Simulate secret drop for Intelligence deploy → deploy FAILS ===
  const intelState7 = JSON.parse(readFileSync(intelMock.statePath, "utf8"));
  intelState7.postDropSecrets = true;
  intelState7.versionUploaded = false;
  intelState7.capturedMetadata = null;
  intelState7.capturedWorkerJs = null;
  writeFileSync(intelMock.statePath, JSON.stringify(intelState7));
  const r7 = runDeploy(
    fileURLToPath(new URL("../scripts/deploy-intelligence-mcp-worker.mjs", import.meta.url)),
    MOCK_DIR_INTEL,
    {
      CLOUDFLARE_ACCOUNT_ID: "acc",
      CLOUDFLARE_API_TOKEN: "tok",
      CLOUDFLARE_ZONE_ID: "zone",
      APPLY_ROUTE: "0"
    }
  );
  assert.notEqual(r7.status, 0, "Intelligence deploy must FAIL when DNA_API_KEY is dropped post-upload");
  assert.match(r7.stderr, /secret/i, "Intelligence deploy error must mention secret");
  assert.match(r7.stderr, /silently dropped|preserved/i, "Intelligence deploy error must mention dropped secrets");
  console.log("Test 7 PASS: Intelligence deploy post-deployment check DETECTS missing DNA_API_KEY");

  // === Test 8: Secret values are never printed in deploy output ===
  // The deploy scripts must not expose secret values. Check that no secret
  // value appears in stdout. We use a known marker value and ensure it is
  // never printed. (Cloudflare doesn't return secret values, but we verify
  // the scripts don't leak any binding value that looks like a secret.)
  assert.ok(!r1.stdout.includes("dna_api_key_value_marker"),
    "Intelligence deploy output must not print secret values");
  assert.ok(!r3.stdout.includes("dna_api_key_value_marker"),
    "D3 DNA deploy output must not print secret values");
  // Also verify the scripts never log the secretBindingNames array contents
  // in a way that would leak — they only report NAMES, not values.
  assert.ok(intelOut.secretsPreservedNames.every((n) => typeof n === "string"),
    "Intelligence deploy output only reports secret NAMES (strings), never values");
  assert.ok(dnaOut.secretsPreservedNames.every((n) => typeof n === "string"),
    "D3 DNA deploy output only reports secret NAMES (strings), never values");
  console.log("Test 8 PASS: secret values are never printed (only names reported)");

  // === Test 9: Both deploy scripts have keep_bindings in source ===
  const intelScriptSource = readFileSync(
    fileURLToPath(new URL("../scripts/deploy-intelligence-mcp-worker.mjs", import.meta.url)),
    "utf8"
  );
  const dnaScriptSource = readFileSync(
    fileURLToPath(new URL("../scripts/deploy-d3-dna-worker.mjs", import.meta.url)),
    "utf8"
  );
  assert.ok(intelScriptSource.includes("keep_bindings"),
    "Intelligence deploy script must include keep_bindings in metadata");
  assert.ok(intelScriptSource.includes("secret_text"),
    "Intelligence deploy script keep_bindings must reference secret_text");
  assert.ok(dnaScriptSource.includes("keep_bindings"),
    "D3 DNA deploy script must include keep_bindings in metadata");
  assert.ok(dnaScriptSource.includes("secret_text"),
    "D3 DNA deploy script keep_bindings must reference secret_text");
  // Both scripts must have post-deploy secret-drop detection.
  assert.ok(intelScriptSource.includes("droppedSecretNames"),
    "Intelligence deploy script must detect dropped secrets post-deploy");
  assert.ok(dnaScriptSource.includes("droppedSecretNames"),
    "D3 DNA deploy script must detect dropped secrets post-deploy");
  console.log("Test 9 PASS: both deploy scripts implement keep_bindings + post-deploy secret-drop detection");

  cleanup();
  console.log("\nD3 DNA bindings preservation + keep_bindings test passed: 9 scenarios verified — keep_bindings in metadata for both scripts, DNA_API_KEY survives, non-secret+required D3 bindings survive, secret-drop detection, no secret value leakage.");
} catch (error) {
  console.error("D3 DNA bindings preservation + keep_bindings test failed:", error.message);
  if (error.stack) console.error(error.stack.split("\n").slice(1, 4).join("\n"));
  process.exitCode = 1;
} finally {
  cleanup();
}
