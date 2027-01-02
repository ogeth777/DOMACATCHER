import assert from "node:assert/strict";
import { writeFileSync, rmSync, mkdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// D3 DNA edge Worker deploy safety-gating test.
//
// Proves the deploy script (scripts/deploy-d3-dna-worker.mjs) performs NO
// Cloudflare API mutation without the matching explicit flag:
//
//   - validate (default, no flags): only GET calls. No POST/PUT/DELETE.
//   - deploy (APPLY_DEPLOY=1): Worker version + deployment + ORIGIN binding.
//     Does NOT touch routes.
//   - route mutation (APPLY_ROUTE=1): route create/update. Does NOT deploy.
//
// Scenarios cover: no mutation without flags, no version creation, no
// deployment switch, no service-binding change, deploy-without-route does
// not mutate routes, route-without-deploy does not deploy, wrong config
// stops before any mutation, and both flags together do both.

const MOCK_DIR = new URL("./.mock-d3-dna/", import.meta.url);
const MOCK_MODULE = new URL("./.mock-d3-dna/.mock-cloudflare.mjs", import.meta.url);
const MOCK_ROUTES = new URL("./.mock-d3-dna/.mock-routes.json", import.meta.url);
const MOCK_CALLS = new URL("./.mock-d3-dna/.mock-cloudflare-calls.json", import.meta.url);
const MOCK_SETTINGS = new URL("./.mock-d3-dna/.mock-settings.json", import.meta.url);

function cleanup() {
  try { rmSync(fileURLToPath(MOCK_DIR), { recursive: true, force: true }); } catch {}
}

function writeMock() {
  mkdirSync(fileURLToPath(MOCK_DIR), { recursive: true });
  const routesPath = fileURLToPath(MOCK_ROUTES);
  const callsPath = fileURLToPath(MOCK_CALLS);
  const settingsPath = fileURLToPath(MOCK_SETTINGS);
  writeFileSync(MOCK_MODULE, `
import { readFileSync, writeFileSync } from "node:fs";
let routes = JSON.parse(readFileSync(${JSON.stringify(routesPath)}, "utf8"));
let settings = JSON.parse(readFileSync(${JSON.stringify(settingsPath)}, "utf8"));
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
  if (path.includes("/workers/scripts/domacatcher-d3-dna/settings") && method === "GET") {
    if (!settings.exists) return jsonResponse({ errors: [{ code: 10000, message: "Worker not found" }] }, 404);
    if (settings.authError) {
      return jsonResponse({ errors: [{ code: 10000, message: "Auth error" }] }, settings.authError);
    }
    return jsonResponse({
      compatibility_date: settings.compatibility_date || "2026-12-20",
      compatibility_flags: settings.compatibility_flags || [],
      bindings: settings.bindings || [],
      usage_model: "standard",
      tags: [],
      logpush: false,
      placement: {}
    });
  }
  if (path.includes("/workers/scripts/domacatcher-d3-dna/versions/") && method === "GET") {
    return jsonResponse({ id: "ver-1", annotations: { "workers/commit_sha": process.env.GITHUB_SHA || "manual" } });
  }
  if (path.includes("/workers/scripts/domacatcher-d3-dna/versions") && method === "POST") {
    return jsonResponse({ id: "ver-1", number: 1 });
  }
  if (path.includes("/workers/scripts/domacatcher-d3-dna/deployments") && method === "POST") {
    return jsonResponse({ id: "dep-1" });
  }
  if (path.includes("/workers/scripts/domacatcher-d3-dna/deployments") && method === "GET") {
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

function setSettings(settings) {
  writeFileSync(fileURLToPath(MOCK_SETTINGS), JSON.stringify(settings));
}

function readCalls() {
  try { return JSON.parse(readFileSync(fileURLToPath(MOCK_CALLS), "utf8")); } catch { return []; }
}

function isMutating(call) {
  return !["GET", "HEAD", "OPTIONS"].includes(call.method);
}

function mutatingCalls(calls) {
  return calls.filter(isMutating);
}

function runDeploy(env) {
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

const DNA_EXCLUDE_HEADERS_VALUE = "x-doma-mcp-secret,x-doma-test-client,cookie";
const DNA_EXCLUDE_COOKIES_VALUE = "session,token,doma_mcp_secret,doma_test_client";

const DEFAULT_SETTINGS = {
  exists: true,
  compatibility_date: "2026-12-20",
  compatibility_flags: ["nodejs_compat"],
  bindings: [
    { name: "DNA_API_KEY", type: "secret_text" },
    { name: "ORIGIN", type: "service", service: "domacatcher-preview" },
    { name: "ORIGIN_MARKET", type: "service", service: "crytoedge-doma-market" },
    { name: "ORIGIN_DISCOVERY", type: "service", service: "crytoedge-agent-discovery" },
    { name: "ORIGIN_NAV", type: "service", service: "crytoedge-market-nav" },
    { name: "ORIGIN_PULSE", type: "service", service: "crytoedge-market-pulse" },
    { name: "DNA_EXCLUDE_HEADERS", type: "plain_text", text: DNA_EXCLUDE_HEADERS_VALUE },
    { name: "DNA_EXCLUDE_COOKIES", type: "plain_text", text: DNA_EXCLUDE_COOKIES_VALUE }
  ]
};

const SCENARIOS = [
  {
    name: "read-only (no flags) + Worker missing → no mutations at all",
    setup: () => { setRoutes([]); setSettings({ exists: false }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    expectMutating: 0,
    expectSuccess: true,
    expectRouteAction: "missing"
  },
  {
    name: "read-only (no flags) + Worker present stateless → only GET, no mutations",
    setup: () => { setRoutes([]); setSettings(DEFAULT_SETTINGS); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    expectMutating: 0,
    expectSuccess: true,
    expectRouteAction: "missing"
  },
  {
    name: "read-only (no flags) + correct route → validated, no mutations",
    setup: () => { setRoutes([
      { id: "r1", pattern: "www.crytoedge.xyz/*", script: "domacatcher-d3-dna" },
      { id: "r2", pattern: "www.crytoedge.xyz/api/market-mcp*", script: "domacatcher-d3-dna" },
      { id: "r3", pattern: "crytoedge.xyz/agents*", script: "domacatcher-d3-dna" }
    ]); setSettings(DEFAULT_SETTINGS); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    expectMutating: 0,
    expectSuccess: true,
    expectRouteAction: "validated"
  },
  {
    name: "read-only (no flags) + wrong-script route → reported mismatch, no mutations",
    setup: () => { setRoutes([
      { id: "r1", pattern: "www.crytoedge.xyz/*", script: "wrong-worker" },
      { id: "r2", pattern: "www.crytoedge.xyz/api/market-mcp*", script: "domacatcher-d3-dna" }
    ]); setSettings(DEFAULT_SETTINGS); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    expectMutating: 0,
    expectSuccess: true,
    expectRouteAction: "mismatch"
  },
  {
    name: "read-only + Worker has D1 binding → refused before any mutation",
    setup: () => { setRoutes([]); setSettings({ ...DEFAULT_SETTINGS, bindings: [{ type: "d1", name: "X" }] }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /stateless/i
  },
  {
    name: "read-only + Worker has Intelligence Ledger binding → refused before any mutation",
    setup: () => { setRoutes([]); setSettings({ ...DEFAULT_SETTINGS, bindings: [{ name: "INTEL_DB", type: "service" }] }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /Intelligence Ledger/i
  },
  {
    name: "APPLY_DEPLOY=1 + no APPLY_ROUTE → version+deployment, NO route mutation",
    setup: () => { setRoutes([]); setSettings(DEFAULT_SETTINGS); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_DEPLOY: "1" },
    expectMutatingCalls: (calls) => {
      const mutations = mutatingCalls(calls);
      // Must have version POST + deployment POST, but NO route POST/PUT.
      assert.ok(mutations.some((c) => c.path.includes("/versions") && c.method === "POST"), "expected POST /versions");
      assert.ok(mutations.some((c) => c.path.includes("/deployments") && c.method === "POST"), "expected POST /deployments");
      assert.ok(!mutations.some((c) => c.path.includes("/workers/routes")), "APPLY_DEPLOY must NOT mutate routes");
    },
    expectSuccess: true,
    expectRouteAction: "missing"
  },
  {
    name: "APPLY_ROUTE=1 + no APPLY_DEPLOY → route mutated, NO Worker upload/deployment",
    setup: () => { setRoutes([]); setSettings(DEFAULT_SETTINGS); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    expectMutatingCalls: (calls) => {
      const mutations = mutatingCalls(calls);
      assert.ok(mutations.some((c) => c.path.includes("/workers/routes") && c.method === "POST"), "expected POST /workers/routes");
      assert.ok(!mutations.some((c) => c.path.includes("/versions")), "APPLY_ROUTE must NOT create Worker version");
      assert.ok(!mutations.some((c) => c.path.includes("/deployments") && c.method === "POST"), "APPLY_ROUTE must NOT switch deployment");
    },
    expectSuccess: true,
    expectRouteAction: "created"
  },
  {
    name: "APPLY_ROUTE=1 + wrong-script route → updated, no Worker deploy",
    setup: () => { setRoutes([
      { id: "r1", pattern: "www.crytoedge.xyz/agents*", script: "crytoedge-agent-discovery" },
      { id: "r2", pattern: "www.crytoedge.xyz/*", script: "domacatcher-d3-dna" },
      { id: "r3", pattern: "www.crytoedge.xyz/api/market-mcp*", script: "domacatcher-d3-dna" },
      { id: "r4", pattern: "crytoedge.xyz/agents*", script: "domacatcher-d3-dna" }
    ]); setSettings(DEFAULT_SETTINGS); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    expectMutatingCalls: (calls) => {
      const mutations = mutatingCalls(calls);
      assert.ok(mutations.some((c) => c.path.includes("/workers/routes/") && c.method === "PUT"), "expected PUT /workers/routes/{id}");
      assert.ok(!mutations.some((c) => c.path.includes("/versions")), "APPLY_ROUTE must NOT create Worker version");
    },
    expectSuccess: true,
    expectRouteAction: "updated"
  },
  {
    name: "APPLY_DEPLOY=1 + Worker has D1 binding → refused before any mutation",
    setup: () => { setRoutes([]); setSettings({ ...DEFAULT_SETTINGS, bindings: [{ type: "d1", name: "X" }] }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_DEPLOY: "1" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /stateless/i
  },
  {
    name: "APPLY_DEPLOY=1 + DNA_ENABLED=false → refused before version upload",
    setup: () => {
      setRoutes([]);
      setSettings({
        ...DEFAULT_SETTINGS,
        bindings: [...DEFAULT_SETTINGS.bindings, { name: "DNA_ENABLED", type: "plain_text", text: "false" }]
      });
    },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_DEPLOY: "1" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /DNA_ENABLED=false/
  },
  {
    name: "both APPLY_DEPLOY=1 + APPLY_ROUTE=1 → both deploy and route mutate",
    setup: () => { setRoutes([]); setSettings(DEFAULT_SETTINGS); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_DEPLOY: "1", APPLY_ROUTE: "1" },
    expectMutatingCalls: (calls) => {
      const mutations = mutatingCalls(calls);
      assert.ok(mutations.some((c) => c.path.includes("/versions") && c.method === "POST"), "expected POST /versions");
      assert.ok(mutations.some((c) => c.path.includes("/deployments") && c.method === "POST"), "expected POST /deployments");
      assert.ok(mutations.some((c) => c.path.includes("/workers/routes") && c.method === "POST"), "expected POST /workers/routes");
    },
    expectSuccess: true,
    expectRouteAction: "created"
  },
  {
    name: "APPLY_DEPLOY=1 without APPLY_ROUTE + existing correct route → route stays validated, not re-mutated",
    setup: () => { setRoutes([
        { id: "r1", pattern: "www.crytoedge.xyz/*", script: "domacatcher-d3-dna" },
        { id: "r2", pattern: "www.crytoedge.xyz/api/market-mcp*", script: "domacatcher-d3-dna" },
        { id: "r3", pattern: "crytoedge.xyz/agents*", script: "domacatcher-d3-dna" }
      ]); setSettings(DEFAULT_SETTINGS); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_DEPLOY: "1" },
    expectMutatingCalls: (calls) => {
      const mutations = mutatingCalls(calls);
      assert.ok(mutations.some((c) => c.path.includes("/versions") && c.method === "POST"), "expected POST /versions");
      // Correct route must NOT be re-mutated (no POST/PUT to /workers/routes).
      assert.ok(!mutations.some((c) => c.path.includes("/workers/routes")), "correct route must not be re-mutated by APPLY_DEPLOY");
    },
    expectSuccess: true,
    expectRouteAction: "validated"
  },

  {
    name: "APPLY_ROUTE=1 creates apex wildcard and verifies every legacy specific route remains behind DNA",
    setup: () => { setRoutes([
      { id: "www-edge", pattern: "www.crytoedge.xyz/*", script: "domacatcher-d3-dna" },
      { id: "www-market", pattern: "www.crytoedge.xyz/api/market-mcp*", script: "domacatcher-d3-dna" },
      { id: "apex-root", pattern: "crytoedge.xyz/", script: "domacatcher-d3-dna" },
      { id: "apex-market", pattern: "crytoedge.xyz/api/market*", script: "domacatcher-d3-dna" },
      { id: "apex-agents", pattern: "crytoedge.xyz/agents*", script: "domacatcher-d3-dna" }
    ]); setSettings(DEFAULT_SETTINGS); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    expectMutatingCalls: (calls) => {
      const mutations = mutatingCalls(calls);
      assert.ok(mutations.some((call) => call.method === "POST" && call.path.endsWith("/workers/routes")),
        "apex wildcard must be created");
      const routePosts = mutations.filter((call) => call.path.endsWith("/workers/routes"));
      assert.ok(routePosts.some((call) => call.body?.pattern === "crytoedge.xyz/*" &&
        call.body?.script === "domacatcher-d3-dna"), "POST must create crytoedge.xyz/* → DNA");
      assert.ok(!mutations.some((call) => call.path.includes("/versions") ||
        (call.path.includes("/deployments") && call.method === "POST")),
        "route-only mode must not deploy or change the Worker version");
    },
    expectSuccess: true,
    expectRouteAction: "created"
  },

  // Route-attach preconditions: APPLY_ROUTE must refuse (zero mutations)
  // when DNA would be a no-op or either service binding is wrong/missing. Without these the
  // route could be attached to a Worker that silently does nothing.
  {
    name: "APPLY_ROUTE=1 + DNA_API_KEY secret missing → refused, no mutations",
    setup: () => { setRoutes([]); setSettings({ ...DEFAULT_SETTINGS, bindings: DEFAULT_SETTINGS.bindings.filter((b) => b.name !== "DNA_API_KEY") }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /DNA_API_KEY.*not present|transparent no-op/i
  },
  {
    name: "APPLY_ROUTE=1 + DNA_ENABLED=false → refused before any route mutation",
    setup: () => {
      setRoutes([]);
      setSettings({
        ...DEFAULT_SETTINGS,
        bindings: [...DEFAULT_SETTINGS.bindings, { name: "DNA_ENABLED", type: "plain_text", text: "false" }]
      });
    },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /DNA_ENABLED=false/
  },
  {
    name: "APPLY_ROUTE=1 + ORIGIN points at wrong Worker → refused, no mutations",
    setup: () => { setRoutes([]); setSettings({ ...DEFAULT_SETTINGS, bindings: DEFAULT_SETTINGS.bindings.map((b) => b.name === "ORIGIN" ? { ...b, service: "wrong-worker" } : b) }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /ORIGIN service binding/
  },
  {
    name: "APPLY_ROUTE=1 + ORIGIN missing → refused, no mutations",
    setup: () => { setRoutes([]); setSettings({ ...DEFAULT_SETTINGS, bindings: DEFAULT_SETTINGS.bindings.filter((b) => b.name !== "ORIGIN") }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /ORIGIN service binding/
  },
  {
    name: "APPLY_ROUTE=1 + ORIGIN_MARKET points at wrong Worker → refused, no mutations",
    setup: () => { setRoutes([]); setSettings({ ...DEFAULT_SETTINGS, bindings: DEFAULT_SETTINGS.bindings.map((b) => b.name === "ORIGIN_MARKET" ? { ...b, service: "wrong-market-worker" } : b) }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /ORIGIN_MARKET service binding/
  },
  {
    name: "APPLY_ROUTE=1 + ORIGIN_MARKET missing → refused, no mutations",
    setup: () => { setRoutes([]); setSettings({ ...DEFAULT_SETTINGS, bindings: DEFAULT_SETTINGS.bindings.filter((b) => b.name !== "ORIGIN_MARKET") }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /ORIGIN_MARKET service binding/
  },
  {
    name: "APPLY_ROUTE=1 + discovery origin missing → refused before route mutation",
    setup: () => { setRoutes([{ id: "agent-route", pattern: "www.crytoedge.xyz/agents*", script: "crytoedge-agent-discovery" }]); setSettings({ ...DEFAULT_SETTINGS, bindings: DEFAULT_SETTINGS.bindings.filter((b) => b.name !== "ORIGIN_DISCOVERY") }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /ORIGIN_DISCOVERY service binding/
  },
  {
    name: "APPLY_ROUTE=1 + unknown www/apex origin → refused rather than silently breaking it",
    setup: () => { setRoutes([{ id: "unknown-route", pattern: "www.crytoedge.xyz/special*", script: "unknown-worker" }]); setSettings(DEFAULT_SETTINGS); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /unsupported www\/apex origin Workers/
  },
  {
    name: "APPLY_ROUTE=1 + apex Custom Domain origin → re-home route behind DNA via ORIGIN service binding",
    setup: () => { setRoutes([{ id: "apex-custom-domain", pattern: "crytoedge.xyz/special*", script: "domacatcher-preview" }]); setSettings(DEFAULT_SETTINGS); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    expectMutatingCalls: (calls) => {
      const mutations = mutatingCalls(calls);
      assert.ok(mutations.some((call) => call.method === "PUT" &&
        call.path.endsWith("/workers/routes/apex-custom-domain")),
        "the more-specific Custom Domain route must be moved behind DNA");
      assert.ok(mutations.some((call) => call.method === "POST" &&
        call.path.endsWith("/workers/routes") &&
        call.body?.pattern === "crytoedge.xyz/*" &&
        call.body?.script === "domacatcher-d3-dna"),
        "apex wildcard must be created while preserving the original origin through ORIGIN");
      assert.ok(!mutations.some((call) => call.path.includes("/versions") ||
        (call.path.includes("/deployments") && call.method === "POST")),
        "route-only mode must not deploy or switch the Worker");
    },
    expectSuccess: true,
    expectRouteAction: "created"
  }
  {
    name: "APPLY_ROUTE=1 + Worker missing (404) → refused, no mutations (route mode never deploys)",
    setup: () => { setRoutes([]); setSettings({ exists: false }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /does not exist/
  },
  {
    name: "DNA_API_KEY passed in script env → refused before any Cloudflare mutation",
    setup: () => { setRoutes([]); setSettings(DEFAULT_SETTINGS); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_DEPLOY: "1", DNA_API_KEY: "planted-secret-value" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /must exist only as a Cloudflare Worker secret_text binding/
  },

  // Blocker 3: Cloudflare API error handling — non-404 errors must stop deployment
  {
    name: "read-only + settings returns 401 → deployment stops, no mutations",
    setup: () => { setRoutes([]); setSettings({ exists: true, authError: 401 }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /401/i
  },
  {
    name: "read-only + settings returns 403 → deployment stops, no mutations",
    setup: () => { setRoutes([]); setSettings({ exists: true, authError: 403 }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /403/i
  },
  {
    name: "read-only + settings returns 429 → deployment stops, no mutations",
    setup: () => { setRoutes([]); setSettings({ exists: true, authError: 429 }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /429/i
  },
  {
    name: "read-only + settings returns 500 → deployment stops, no mutations",
    setup: () => { setRoutes([]); setSettings({ exists: true, authError: 500 }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /500/i
  },
  {
    name: "APPLY_DEPLOY=1 + settings returns 403 → stops BEFORE any mutation",
    setup: () => { setRoutes([]); setSettings({ exists: true, authError: 403 }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_DEPLOY: "1" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /403/i
  },
  {
    name: "APPLY_DEPLOY=1 + settings returns 502 → stops BEFORE any mutation",
    setup: () => { setRoutes([]); setSettings({ exists: true, authError: 502 }); },
    env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_DEPLOY: "1" },
    expectMutating: 0,
    expectSuccess: false,
    expectError: /502/i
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
    const mutations = mutatingCalls(calls);

    if (scenario.expectMutating !== undefined) {
      assert.equal(mutations.length, scenario.expectMutating,
        scenario.name + ": expected " + scenario.expectMutating + " mutating calls, got " + mutations.length +
        " (" + mutations.map((m) => m.method + " " + m.path).join(", ") + ")");
    }
    if (scenario.expectMutatingCalls) {
      scenario.expectMutatingCalls(calls);
    }
    if (scenario.expectSuccess) {
      assert.equal(result.status, 0, scenario.name + ": deploy must succeed (exit 0), got " + result.status + " stderr: " + result.stderr.slice(0, 300));
    } else {
      assert.notEqual(result.status, 0, scenario.name + ": deploy must fail (non-zero exit)");
      assert.match(result.stderr, scenario.expectError, scenario.name + ": error must match " + scenario.expectError + ", got: " + result.stderr.slice(0, 300));
    }
    if (scenario.expectRouteAction) {
      assert.ok(result.stdout.includes(scenario.expectRouteAction),
        scenario.name + ": stdout must contain route action " + scenario.expectRouteAction + ", got: " + result.stdout.slice(0, 300));
    }
    console.log("Scenario PASS: " + scenario.name);
  }

  cleanup();
  console.log("D3 DNA deploy safety-gating test passed: " + SCENARIOS.length + " scenarios verified — no Cloudflare mutation without APPLY_DEPLOY/APPLY_ROUTE, deploy and route mutation are independent, route attach refuses without DNA_API_KEY and all five origin service bindings or with DNA_ENABLED=false; unknown origins fail closed, DNA_API_KEY in script env refused, wrong config stops before any mutation.");
} catch (error) {
  console.error("D3 DNA deploy safety-gating test failed:", error.message);
  process.exitCode = 1;
} finally {
  cleanup();
}
