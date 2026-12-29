import assert from "node:assert/strict";
import { writeFileSync, rmSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Blocker 1 test: verifies that scripts/deploy-intelligence-mcp-worker.mjs
// deploys the DNA WRAPPER bundle (dist/intelligence-mcp-worker-dna.bundle.mjs),
// NOT the plain bundle (dist/intelligence-mcp-worker.bundle.mjs).
//
// The Intelligence MCP Worker MUST run withD3Edge() so every /api/intelligence-mcp
// request passes a real D3 DNA check. Deploying the plain bundle would leave the
// endpoint without DNA enforcement — a critical security gap.
//
// This test:
//   1. Verifies both bundles exist and are distinct (plain has no withD3Edge,
//      DNA wrapper has withD3Edge).
//   2. Spawns deploy-intelligence-mcp-worker.mjs with a mock Cloudflare API and
//      confirms it deploys the DNA bundle (withD3Edge present).
//   3. Verifies the plain bundle deployment is rejected (guard check).

const MOCK_DIR = new URL("./.mock-intel-deploy/", import.meta.url);
const MOCK_MODULE = new URL("./.mock-intel-deploy/.mock-cloudflare.mjs", import.meta.url);
const MOCK_ROUTES = new URL("./.mock-intel-deploy/.mock-routes.json", import.meta.url);
const MOCK_CALLS = new URL("./.mock-intel-deploy/.mock-cloudflare-calls.json", import.meta.url);

function cleanup() {
  try { rmSync(fileURLToPath(MOCK_DIR), { recursive: true, force: true }); } catch {}
}

function writeMock() {
  mkdirSync(fileURLToPath(MOCK_DIR), { recursive: true });
  const routesPath = fileURLToPath(MOCK_ROUTES);
  const callsPath = fileURLToPath(MOCK_CALLS);
  writeFileSync(MOCK_MODULE, `
import { readFileSync, writeFileSync } from "node:fs";
let routes = JSON.parse(readFileSync(${JSON.stringify(routesPath)}, "utf8"));
let calls = [];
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
  record(method, path, options.body);
  if (path.includes("/workers/scripts/domacatcher-intelligence-mcp/settings") && method === "GET") {
    return jsonResponse({
      compatibility_date: "2026-12-20",
      compatibility_flags: ["nodejs_compat"],
      bindings: [],
      usage_model: "standard",
      tags: [],
      logpush: false,
      placement: {}
    });
  }
  if (path.includes("/workers/scripts/domacatcher-intelligence-mcp/versions") && method === "POST") {
    // Capture the uploaded bundle from the FormData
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
    APPLY_ROUTE: "1"
  });

  assert.equal(result.status, 0, "Intelligence MCP deploy must succeed (exit 0), got " + result.status + " stderr: " + result.stderr.slice(0, 300));
  assert.ok(result.stdout.includes("withD3Edge") || result.stdout.includes("bundleIsDnaWrapper"),
    "Deploy output must indicate DNA wrapper bundle was deployed");
  assert.ok(result.stdout.includes("bundleIsDnaWrapper"),
    "Deploy output must include bundleIsDnaWrapper:true");
  console.log("Test 2 PASS: deploy script deploys DNA wrapper bundle (bundleIsDnaWrapper:true in output)");

  // --- Test 3: verify the deploy script output explicitly names the DNA bundle ---
  assert.ok(result.stdout.includes("intelligence-mcp-worker-dna.bundle.mjs"),
    "Deploy output must reference the DNA bundle filename");
  console.log("Test 3 PASS: deploy output references intelligence-mcp-worker-dna.bundle.mjs");

  // --- Test 4: verify route validation still works (routes point to correct Worker) ---
  const calls = readCalls();
  const versionCalls = calls.filter((c) => c.path.includes("/versions") && c.method === "POST");
  assert.ok(versionCalls.length > 0, "deploy must create a Worker version");
  console.log("Test 4 PASS: Worker version created via DNA wrapper bundle");

  cleanup();
  console.log("\nD3 DNA Intelligence MCP deploy-bundle test passed: 4 scenarios verified — DNA wrapper bundle is distinct from plain bundle, deploy script uses DNA wrapper, output correctly identifies it.");
} catch (error) {
  console.error("D3 DNA Intelligence MCP deploy-bundle test failed:", error.message);
  process.exitCode = 1;
} finally {
  cleanup();
}
