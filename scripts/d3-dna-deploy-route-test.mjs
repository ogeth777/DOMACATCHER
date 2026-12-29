import assert from "node:assert/strict";
import { writeFileSync, rmSync, mkdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// D3 DNA edge Worker deploy route-gating test.
//
// Verifies that scripts/deploy-d3-dna-worker.mjs NEVER creates or modifies a
// Cloudflare route without an explicit APPLY_ROUTE=1 opt-in, mirroring the
// Intelligence MCP deploy script's safety gating.
//
// The deploy script's ensureRoute() is read-only by default: it validates that
// a correct route already exists, reports missing, or refuses a wrong-script
// route. Only APPLY_ROUTE=1 opts in to creating/updating the route.
//
// This test spawns the deploy script as a child process with a mock Cloudflare
// API module injected via a temp file, and checks stdout/stderr/exit code.

const MOCK_DIR = new URL("./.mock-d3-dna/", import.meta.url);
const MOCK_MODULE = new URL("./.mock-d3-dna/.mock-cloudflare.mjs", import.meta.url);
const MOCK_ROUTES = new URL("./.mock-d3-dna/.mock-routes.json", import.meta.url);
const MOCK_CALLS = new URL("./.mock-d3-dna/.mock-cloudflare-calls.json", import.meta.url);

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
  return new Response(JSON.stringify(envelope), {
    status,
    headers: { "content-type": "application/json" }
  });
}
export async function fetch(url, options = {}) {
  const u = new URL(url);
  const method = (options.method || "GET").toUpperCase();
  const path = u.pathname;
  record(method, path, options.body);
  if (path.includes("/workers/scripts/domacatcher-d3-dna/settings")) {
    return jsonResponse({ compatibility_date: "2026-12-20", compatibility_flags: ["nodejs_compat"], bindings: [], usage_model: "standard", tags: [], logpush: false, placement: {} });
  }
  if (path.includes("/workers/scripts/domacatcher-d3-dna/versions") && method === "POST") return jsonResponse({ id: "ver-1", number: 1 });
  if (path.includes("/workers/scripts/domacatcher-d3-dna/deployments") && method === "POST") return jsonResponse({ id: "dep-1" });
  if (path.includes("/workers/scripts/domacatcher-d3-dna/deployments") && method === "GET") return jsonResponse({ deployments: [{ versions: [{ version_id: "ver-1", percentage: 100 }] }] });
  if (path.includes("/zones/") && path.includes("/workers/routes") && method === "GET") return jsonResponse(routes);
  if (path.includes("/zones/") && path.includes("/workers/routes") && method === "POST") {
    const body = JSON.parse(options.body);
    routes.push({ id: "route-" + (routes.length + 1), pattern: body.pattern, script: body.script });
    writeFileSync(${JSON.stringify(routesPath)}, JSON.stringify(routes));
    return jsonResponse({ id: "route-" + (routes.length), pattern: body.pattern, script: body.script });
  }
  if (path.includes("/zones/") && path.includes("/workers/routes/") && method === "PUT") {
    // Find the route id in the path and update it.
    const routeId = u.pathname.split("/workers/routes/")[1];
    const idx = routes.findIndex((r) => r.id === routeId);
    if (idx >= 0) {
      routes[idx] = { ...routes[idx], script: "domacatcher-d3-dna" };
      writeFileSync(${JSON.stringify(routesPath)}, JSON.stringify(routes));
    }
    return jsonResponse({ id: routeId, pattern: "www.crytoedge.xyz/*", script: "domacatcher-d3-dna" });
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
  // The deploy script reads fetch from globalThis. We inject the mock module
  // by setting NODE_OPTIONS to preload it, or by using a wrapper. The simplest
  // reliable approach: set an env var the deploy script checks, OR use a
  // wrapper that sets globalThis.fetch before importing. Since the deploy
  // script is ESM, we spawn it with a small preload.
  const preload = new URL("./.mock-d3-dna/.preload.mjs", import.meta.url);
  writeFileSync(preload, `
import { fetch as mockFetch } from "./.mock-cloudflare.mjs";
globalThis.fetch = mockFetch;
`);
  const result = spawnSync(process.execPath, [
    "--import", fileURLToPath(preload),
    fileURLToPath(new URL("../scripts/deploy-d3-dna-worker.mjs", import.meta.url))
  ], {
    encoding: "utf8",
    env: { ...process.env, ...env }
  });
  return { stdout: result.stdout, stderr: result.stderr, status: result.status, calls: readCalls() };
}

const SCENARIOS = [
  {
    name: "no APPLY_ROUTE + missing routes → reported missing, no route mutations",
    setup: () => setRoutes([]),
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    expectNoRouteMutation: true,
    expectSuccess: true
  },
  {
    name: "no APPLY_ROUTE + correct route → validated read-only",
    setup: () => setRoutes([{ id: "r1", pattern: "www.crytoedge.xyz/*", script: "domacatcher-d3-dna" }]),
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    expectNoRouteMutation: true,
    expectSuccess: true
  },
  {
    name: "no APPLY_ROUTE + wrong-script route → refused, no mutation",
    setup: () => setRoutes([{ id: "r1", pattern: "www.crytoedge.xyz/*", script: "wrong-worker" }]),
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    expectNoRouteMutation: true,
    expectSuccess: false
  },
  {
    name: "APPLY_ROUTE=1 + missing routes → route created",
    setup: () => setRoutes([]),
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    expectRouteMutation: true,
    expectSuccess: true
  },
  {
    name: "APPLY_ROUTE=1 + wrong-script route → route updated",
    setup: () => setRoutes([{ id: "r1", pattern: "www.crytoedge.xyz/*", script: "wrong-worker" }]),
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    expectRouteMutation: true,
    expectSuccess: true
  }
];

try {
  cleanup();
  writeMock();

  for (const scenario of SCENARIOS) {
    scenario.setup();
    writeFileSync(fileURLToPath(MOCK_CALLS), "[]");
    const result = runDeploy(scenario.env);
    const calls = result.calls;
    const routeCalls = calls.filter((c) => c.path.includes("/workers/routes") && (c.method === "POST" || c.method === "PUT"));

    if (scenario.expectNoRouteMutation) {
      assert.equal(routeCalls.length, 0, scenario.name + ": no route mutations expected, got " + routeCalls.length);
    }
    if (scenario.expectRouteMutation) {
      assert.ok(routeCalls.length > 0, scenario.name + ": route mutation expected");
    }
    if (scenario.expectSuccess) {
      assert.equal(result.status, 0, scenario.name + ": deploy must succeed (exit 0), got " + result.status + " stderr: " + result.stderr.slice(0, 200));
    } else {
      assert.notEqual(result.status, 0, scenario.name + ": deploy must fail (non-zero exit)");
      assert.match(result.stderr, /APPLY_ROUTE=1/, scenario.name + ": error must mention APPLY_ROUTE=1, got: " + result.stderr.slice(0, 200));
    }
    console.log("Scenario PASS: " + scenario.name);
  }

  cleanup();
  console.log("D3 DNA deploy route-gating test passed: 5 scenarios verified — no route mutation without APPLY_ROUTE=1, wrong-script routes refused without APPLY_ROUTE=1, route created/updated with APPLY_ROUTE=1.");
} catch (error) {
  console.error("D3 DNA deploy route-gating test failed:", error.message);
  process.exitCode = 1;
} finally {
  cleanup();
}
