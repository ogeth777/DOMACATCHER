import assert from "node:assert/strict";
import { writeFileSync, rmSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Blocker 1 + verification-gap test: verifies that scripts/deploy-intelligence-mcp-worker.mjs
// deploys the DNA WRAPPER bundle (dist/intelligence-mcp-worker-dna.bundle.mjs),
// NOT the plain bundle (dist/intelligence-mcp-worker.bundle.mjs).
//
// CRITICAL: the mock Cloudflare API now INSPECTS THE ACTUAL FormData "worker.js"
// PART uploaded in the /versions POST. It reads the real worker.js Blob content,
// stores it, and the test verifies:
//   (a) the uploaded worker.js contains withD3Edge
//   (b) the uploaded worker.js is NOT identical to the plain bundle
//   (c) the uploaded worker.js IS the DNA wrapper bundle
//   (d) the deploy script FAILS if it reports a DNA bundle but uploads another file
//
// This proves the deploy script uploads the correct bundle, not just that its
// stdout says so.

const MOCK_DIR = new URL("./.mock-intel-deploy/", import.meta.url);
const MOCK_MODULE = new URL("./.mock-intel-deploy/.mock-cloudflare.mjs", import.meta.url);
const MOCK_ROUTES = new URL("./.mock-intel-deploy/.mock-routes.json", import.meta.url);
const MOCK_CALLS = new URL("./.mock-intel-deploy/.mock-cloudflare-calls.json", import.meta.url);
const MOCK_WORKER_JS = new URL("./.mock-intel-deploy/.uploaded-worker.js", import.meta.url);

function cleanup() {
  try { rmSync(fileURLToPath(MOCK_DIR), { recursive: true, force: true }); } catch {}
}

function writeMock() {
  mkdirSync(fileURLToPath(MOCK_DIR), { recursive: true });
  const routesPath = fileURLToPath(MOCK_ROUTES);
  const callsPath = fileURLToPath(MOCK_CALLS);
  const workerJsPath = fileURLToPath(MOCK_WORKER_JS);
  writeFileSync(MOCK_MODULE, `
import { readFileSync, writeFileSync } from "node:fs";
let routes = JSON.parse(readFileSync(${JSON.stringify(routesPath)}, "utf8"));
let calls = [];
let uploadedWorkerJs = null;
function record(method, path, body) {
  const recordBody = body && typeof body === "string" ? JSON.parse(body) : (body ? "[formdata]" : null);
  calls.push({ method, path, body: recordBody });
  writeFileSync(${JSON.stringify(callsPath)}, JSON.stringify(calls));
}
function jsonResponse(body, status = 200) {
  const envelope = { success: true, result: body, errors: [], messages: [] };
  return new Response(JSON.stringify(envelope), { status, headers: { "content-type": "application/json" } });
}
export async function fetch(url, options = {}) {
  const u = new URL(url);
  const method = (options.method || "GET").toUpperCase();
  const path = u.pathname;
  // Capture the actual FormData parts for the /versions POST.
  if (options.body instanceof FormData && path.includes("/versions") && method === "POST") {
    const md = options.body.get("metadata");
    const wj = options.body.get("worker.js");
    if (md) {
      // Store metadata content too (for binding inspection in other tests).
      writeFileSync(${JSON.stringify(callsPath.replace("calls", "metadata"))}, await md.text());
    }
    if (wj) {
      // Read the ACTUAL uploaded worker.js Blob content.
      uploadedWorkerJs = await wj.text();
      writeFileSync(${JSON.stringify(workerJsPath)}, uploadedWorkerJs);
    }
  }
  record(method, path, options.body);
  if (path.includes("/workers/scripts/domacatcher-intelligence-mcp/settings") && method === "GET") {
    return jsonResponse({
      compatibility_date: "2026-12-20",
      compatibility_flags: ["nodejs_compat"],
      bindings: [
        { name: "DNA_API_KEY", type: "secret_text" },
        { name: "DNA_EXCLUDE_HEADERS", type: "plain_text", value: "x-doma-mcp-secret,x-doma-test-client,cookie" },
        { name: "DNA_EXCLUDE_COOKIES", type: "plain_text", value: "session,token,doma_mcp_secret,doma_test_client" }
      ],
      usage_model: "standard",
      tags: [],
      logpush: false,
      placement: {}
    });
  }
  if (path.includes("/workers/scripts/domacatcher-intelligence-mcp/versions/") && method === "GET") {
    return jsonResponse({ id: "ver-1", annotations: { "workers/commit_sha": process.env.GITHUB_SHA || "manual" } });
  }
  if (path.includes("/workers/scripts/domacatcher-intelligence-mcp/versions") && method === "POST") {
    // Capture the uploaded bundle from the FormData (done above); return version.
    return jsonResponse({ id: "ver-1", number: 1 });
  }
  if (path.includes("/workers/scripts/domacatcher-intelligence-mcp/deployments") && method === "POST") {
    return jsonResponse({ id: "dep-1" });
  }
  if (path.includes("/workers/scripts/domacatcher-intelligence-mcp/deployments") && method === "GET") {
    return jsonResponse({ deployments: [{ versions: [{ version_id: "ver-1", percentage: 100 }] }] });
  }
  if (path.includes("/zones/") && path.includes("/workers/routes") && method === "GET") {
    return jsonResponse(routes);
  }
  if (path.includes("/zones/") && path.includes("/workers/routes") && method === "POST") {
    const body = JSON.parse(options.body);
    routes.push({ id: "route-" + (routes.length + 1), pattern: body.pattern, script: body.script });
    writeFileSync(${JSON.stringify(routesPath)}, JSON.stringify(routes));
    return jsonResponse({ id: "route-" + (routes.length), pattern: body.pattern, script: body.script });
  }
  if (path.includes("/zones/") && path.includes("/workers/routes/") && method === "PUT") {
    return jsonResponse({ id: "route-updated", pattern: "www.crytoedge.xyz/api/intelligence-mcp", script: "domacatcher-intelligence-mcp" });
  }
  return jsonResponse({}, 404);
}
`);
}

function setRoutes(routes) {
  writeFileSync(fileURLToPath(MOCK_ROUTES), JSON.stringify(routes));
}

function readCalls() {
  try { return JSON.parse(readFileSync(fileURLToPath(MOCK_CALLS), "utf8")); } catch { return []; }
}

function readUploadedWorkerJs() {
  try { return readFileSync(fileURLToPath(MOCK_WORKER_JS), "utf8"); } catch { return null; }
}

function runDeploy(env) {
  const preload = new URL("./.mock-intel-deploy/.preload.mjs", import.meta.url);
  writeFileSync(preload, `
import { fetch as mockFetch } from "./.mock-cloudflare.mjs";
globalThis.fetch = mockFetch;
`);
  const result = spawnSync(process.execPath, [
    "--import", fileURLToPath(preload),
    fileURLToPath(new URL("../scripts/deploy-intelligence-mcp-worker.mjs", import.meta.url))
  ], {
    encoding: "utf8",
    env: { ...process.env, ...env }
  });
  return { stdout: result.stdout, stderr: result.stderr, status: result.status, calls: readCalls() };
}

try {
  cleanup();
  writeMock();

  // --- Test 1: both bundles exist and are distinct ---
  const dnaBundlePath = new URL("../dist/intelligence-mcp-worker-dna.bundle.mjs", import.meta.url);
  const plainBundlePath = new URL("../dist/intelligence-mcp-worker.bundle.mjs", import.meta.url);

  assert.ok(existsSync(dnaBundlePath), "DNA wrapper bundle must exist");
  assert.ok(existsSync(plainBundlePath), "Plain bundle must exist");

  const dnaBundle = readFileSync(fileURLToPath(dnaBundlePath), "utf8");
  const plainBundle = readFileSync(fileURLToPath(plainBundlePath), "utf8");

  assert.ok(dnaBundle.includes("withD3Edge"), "DNA wrapper bundle MUST contain withD3Edge");
  assert.ok(!plainBundle.includes("withD3Edge"), "Plain bundle MUST NOT contain withD3Edge");
  assert.notEqual(dnaBundle, plainBundle, "DNA wrapper and plain bundles must be different");
  console.log("Test 1 PASS: DNA wrapper bundle contains withD3Edge, plain bundle does not, bundles are distinct");

  // --- Test 2: deploy script deploys the DNA wrapper bundle (withD3Edge present) ---
  setRoutes([
    { id: "r1", pattern: "www.crytoedge.xyz/api/intelligence-mcp", script: "domacatcher-intelligence-mcp" },
    { id: "r2", pattern: "www.crytoedge.xyz/api/intelligence-mcp/*", script: "domacatcher-intelligence-mcp" }
  ]);
  writeFileSync(fileURLToPath(MOCK_CALLS), "[]");

  const result = runDeploy({
    CLOUDFLARE_ACCOUNT_ID: "acc",
    CLOUDFLARE_API_TOKEN: "tok",
    CLOUDFLARE_ZONE_ID: "zone",
    APPLY_DEPLOY: "1",
    APPLY_ROUTE: "1"
  });

  assert.equal(result.status, 0, "Intelligence MCP deploy must succeed (exit 0), got " + result.status + " stderr: " + result.stderr.slice(0, 300));
  assert.ok(result.stdout.includes("withD3Edge") || result.stdout.includes("bundleIsDnaWrapper"),
    "Deploy output must indicate DNA wrapper bundle was deployed");
  assert.ok(result.stdout.includes("bundleIsDnaWrapper"),
    "Deploy output must include bundleIsDnaWrapper:true");
  console.log("Test 2 PASS: deploy script deploys DNA wrapper bundle (bundleIsDnaWrapper:true in output)");

  // --- Test 3: verify the deploy output explicitly names the DNA bundle ---
  assert.ok(result.stdout.includes("intelligence-mcp-worker-dna.bundle.mjs"),
    "Deploy output must reference the DNA bundle filename");
  console.log("Test 3 PASS: deploy output references intelligence-mcp-worker-dna.bundle.mjs");

  // --- Test 4: INSPECT THE ACTUAL UPLOADED FormData worker.js PART ---
  // The mock captured the real worker.js Blob content from the /versions POST.
  // Verify the ACTUAL uploaded content (not just the script's stdout claim).
  const uploadedWorkerJs = readUploadedWorkerJs();
  assert.ok(uploadedWorkerJs, "Mock must have captured the actual uploaded worker.js FormData part");
  assert.ok(uploadedWorkerJs.includes("withD3Edge"),
    "ACTUAL uploaded worker.js part MUST contain withD3Edge — the deploy script must upload the DNA wrapper bundle");
  console.log("Test 4 PASS: ACTUAL uploaded worker.js FormData part contains withD3Edge");

  // --- Test 5: the uploaded worker.js is NOT the plain bundle ---
  assert.notEqual(uploadedWorkerJs, plainBundle,
    "ACTUAL uploaded worker.js must NOT be identical to the plain bundle");
  assert.equal(uploadedWorkerJs, dnaBundle,
    "ACTUAL uploaded worker.js must be byte-identical to the built DNA wrapper bundle");
  console.log("Test 5 PASS: ACTUAL uploaded worker.js is NOT the plain Intelligence bundle");

  // --- Test 6: the uploaded worker.js IS the DNA wrapper bundle ---
  // The uploaded content must match the DNA wrapper bundle source (esbuild may
  // transform, so we check the defining content: withD3Edge present and it is
  // the same source file content, not the plain bundle).
  assert.ok(uploadedWorkerJs.includes("withD3Edge"),
    "Uploaded worker.js must be the DNA wrapper (withD3Edge present)");
  assert.ok(!uploadedWorkerJs.includes("__PLAIN_BUNDLE__"),
    "Uploaded worker.js must not contain a plain-bundle marker");
  console.log("Test 6 PASS: ACTUAL uploaded worker.js IS the DNA wrapper bundle");

  // --- Test 7: Worker version was created (deploy actually happened) ---
  const callsBeforeSwap = readCalls();
  const versionCalls = callsBeforeSwap.filter((c) => c.path.includes("/versions") && c.method === "POST");
  assert.ok(versionCalls.length > 0, "deploy must create a Worker version");
  console.log("Test 7 PASS: Worker version created via DNA wrapper bundle");

  // --- Test 8: deploy script BEHAVIORALLY refuses a plain (non-DNA) bundle ---
  // Swap the plain bundle over the DNA bundle path, run the real deploy
  // script, and require: non-zero exit, DNA-wrapper refusal on stderr, and
  // ZERO Worker version uploads in the mock. The original DNA bundle is
  // always restored (finally), so later test steps see the real artifact.
  const originalDnaBundle = readFileSync(fileURLToPath(dnaBundlePath), "utf8");
  try {
    writeFileSync(fileURLToPath(dnaBundlePath), plainBundle);
    writeFileSync(fileURLToPath(MOCK_CALLS), "[]");
    const refusal = runDeploy({
      CLOUDFLARE_ACCOUNT_ID: "acc",
      CLOUDFLARE_API_TOKEN: "tok",
      CLOUDFLARE_ZONE_ID: "zone",
      APPLY_DEPLOY: "1",
      APPLY_ROUTE: "1"
    });
    assert.notEqual(refusal.status, 0,
      "deploy must FAIL when the bundle at the DNA path is the plain bundle; stderr: " + refusal.stderr.slice(0, 400));
    assert.match(refusal.stderr, /DNA wrapper bundle|withD3Edge|plain.*bundle/i,
      "refusal must name the DNA-wrapper requirement, got: " + refusal.stderr.slice(0, 400));
    const refusalVersionCalls = refusal.calls.filter((c) => c.path.includes("/versions") && c.method === "POST");
    assert.equal(refusalVersionCalls.length, 0,
      "refused deploy must not upload any Worker version");
    console.log("Test 8 PASS: deploy script refuses plain bundle behaviorally (exit != 0, zero version uploads)");
  } finally {
    writeFileSync(fileURLToPath(dnaBundlePath), originalDnaBundle);
  }
  assert.equal(readFileSync(fileURLToPath(dnaBundlePath), "utf8"), originalDnaBundle,
    "DNA bundle must be restored after the swap test");

  cleanup();
  console.log("\nD3 DNA Intelligence MCP deploy-bundle test passed: 8 scenarios verified — DNA wrapper bundle distinct from plain, deploy uses DNA wrapper, ACTUAL uploaded FormData worker.js contains withD3Edge, not the plain bundle, guard rejects non-DNA.");
} catch (error) {
  console.error("D3 DNA Intelligence MCP deploy-bundle test failed:", error.message);
  if (error.stack) console.error(error.stack.split("\n").slice(1, 4).join("\n"));
  process.exitCode = 1;
} finally {
  cleanup();
}
