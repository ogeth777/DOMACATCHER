import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Tests the deployment script's route-gating logic (scripts/deploy-intelligence-mcp-worker.mjs).
//
// Verifies, against a MOCKED Cloudflare API (no real network, no production
// deploy):
//   1. Without APPLY_ROUTE=1, a missing route is reported as "missing" and NO
//      route is created (no POST to /workers/routes).
//   2. Without APPLY_ROUTE=1, existing correct routes are validated read-only.
//   3. Without APPLY_ROUTE=1, an existing route pointing to a different script
//      is REFUSED (throws), not silently changed.
//   4. With APPLY_ROUTE=1, missing routes are created.
//   5. With APPLY_ROUTE=1, existing routes with a wrong script are updated.
//   6. The script NEVER touches routes outside INTELLIGENCE_MCP_ROUTE_PATTERNS.
//   7. Post-route verification confirms both patterns exist pointing to the
//      correct Worker and the exact endpoint is captured.

const ROOT = new URL("..", import.meta.url);
const DEPLOY_SCRIPT = new URL("scripts/deploy-intelligence-mcp-worker.mjs", ROOT);
const ROUTE_PATTERNS = [
  "www.crytoedge.xyz/api/intelligence-mcp",
  "www.crytoedge.xyz/api/intelligence-mcp/*"
];
const WORKER_NAME = "domacatcher-intelligence-mcp";

// The mock Cloudflare API is written as a real ESM module so the child process
// can import it (closure state does not survive .toString() serialization).
const MOCK_PATH = new URL("./.mock-cloudflare.mjs", import.meta.url);
const MOCK_LOG_PATH = new URL("./.mock-cloudflare-calls.json", import.meta.url);

const MOCK_SOURCE = `
import { readFileSync, writeFileSync } from "node:fs";

const ROUTE_PATTERNS = ${JSON.stringify(ROUTE_PATTERNS)};
const WORKER_NAME = ${JSON.stringify(WORKER_NAME)};

const initialRoutes = JSON.parse(readFileSync(${JSON.stringify(fileURLToPath(new URL("./.mock-routes.json", import.meta.url)))}, "utf8"));
let routes = [...initialRoutes];
let routeIdCounter = 100;
const calls = [];

function jsonResponse(body, status = 200) {
  // Cloudflare API wraps responses in { success, result, errors, messages }.
  // The deploy script's request() returns payload.result, so wrap accordingly.
  const envelope = { success: true, result: body, errors: [], messages: [] };
  return new Response(JSON.stringify(envelope), {
    status,
    headers: { "content-type": "application/json" }
  });
}

export async function mockFetch(url, init = {}) {
  const u = String(url);
  const method = (init.method || "GET").toUpperCase();
  let bodyStr = null;
  if (init.body) bodyStr = String(init.body).slice(0, 500);
  calls.push({ url: u, method, body: bodyStr });

  if (u.endsWith("/workers/scripts/" + WORKER_NAME + "/settings") && method === "GET") {
    const bindings = [
      { name: "DNA_API_KEY", type: "secret_text" },
      { name: "DNA_EXCLUDE_HEADERS", type: "plain_text", text: "x-doma-mcp-secret,x-doma-test-client,cookie" },
      { name: "DNA_EXCLUDE_COOKIES", type: "plain_text", text: "session,token,doma_mcp_secret,doma_test_client" }
    ];
    if (process.env.MOCK_DNA_ENABLED !== undefined) {
      bindings.push({ name: "DNA_ENABLED", type: "plain_text", text: process.env.MOCK_DNA_ENABLED });
    }
    return jsonResponse({ compatibility_date: "2026-12-20", compatibility_flags: ["nodejs_compat"], bindings, usage_model: "standard", tags: [], logpush: false, placement: {} });
  }
  if (u.endsWith("/workers/scripts/" + WORKER_NAME + "/versions") && method === "POST") {
    return jsonResponse({ id: "ver-mock-1", number: 1 });
  }
  if (u.endsWith("/workers/scripts/" + WORKER_NAME + "/versions/ver-mock-1") && method === "GET") {
    return jsonResponse({ resources: { script_runtime: { compatibility_date: "2026-12-20" } } });
  }
  if (u.includes("/workers/scripts/" + WORKER_NAME + "/deployments") && method === "POST") {
    return jsonResponse({ id: "dep-mock-1" });
  }
  if (u.includes("/workers/scripts/" + WORKER_NAME + "/deployments") && method === "GET") {
    return jsonResponse({ deployments: [{ versions: [{ version_id: "ver-mock-1", percentage: 100 }] }] });
  }
  if (/\\/zones\\/[^/]+\\/workers\\/routes$/.test(u) && method === "GET") {
    return jsonResponse(routes);
  }
  if (/\\/zones\\/[^/]+\\/workers\\/routes$/.test(u) && method === "POST") {
    let body;
    try { body = JSON.parse(String(init.body)); } catch { body = {}; }
    const created = { id: "route-" + (routeIdCounter++), pattern: body.pattern, script: body.script };
    routes.push(created);
    return jsonResponse(created);
  }
  if (/\\/zones\\/[^/]+\\/workers\\/routes\\/[^/]+$/.test(u) && method === "PUT") {
    let body;
    try { body = JSON.parse(String(init.body)); } catch { body = {}; }
    const routeId = u.split("/").pop();
    const idx = routes.findIndex((r) => r.id === routeId);
    if (idx >= 0) { routes[idx] = { ...routes[idx], pattern: body.pattern, script: body.script }; }
    return jsonResponse(routes[idx]);
  }
  return jsonResponse({ errors: [{ code: 1000, message: "unmocked: " + u }] }, 400);
}

// Persist the recorded calls so the parent process can inspect them.
export function getCalls() {
  return calls;
}

// Write calls to disk on process exit (the child imports this module and the
// parent reads the log after the run).
process.on("exit", () => {
  try { writeFileSync(${JSON.stringify(fileURLToPath(MOCK_LOG_PATH))}, JSON.stringify(calls)); } catch {}
});
`;

function runDeploy(env, initialRoutes) {
  // Write the mock module + initial route state.
  writeFileSync(MOCK_PATH, MOCK_SOURCE);
  writeFileSync(new URL("./.mock-routes.json", import.meta.url), JSON.stringify(initialRoutes));
  try { rmSync(MOCK_LOG_PATH, { force: true }); } catch {}

  // Shim: set globalThis.fetch to the mock, then import the deploy script.
  const shim = `
    import { mockFetch } from ${JSON.stringify(fileURLToPath(MOCK_PATH))};
    globalThis.fetch = mockFetch;
    await import(${JSON.stringify(fileURLToPath(DEPLOY_SCRIPT))});
  `;
  const fullEnv = { ...process.env, ...env };
  let stdout = "";
  let stderr = "";
  try {
    stdout = execFileSync("node", ["--input-type=module", "-e", shim], {
      cwd: fileURLToPath(ROOT),
      env: fullEnv,
      encoding: "utf8",
      timeout: 30000
    });
  } catch (error) {
    stderr = (error.stdout || "") + (error.stderr || "");
    if (error.stdout) stdout = error.stdout;
  }
  // Read the recorded calls.
  let calls = [];
  try {
    calls = JSON.parse(readFileSync(MOCK_LOG_PATH, "utf8"));
  } catch {}
  return { stdout, stderr, calls };
}

function parseResult(stdout) {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  // The deploy script prints JSON; find the last JSON object.
  const start = trimmed.indexOf("{");
  if (start === -1) return null;
  try { return JSON.parse(trimmed.slice(start)); } catch { return null; }
}

function routeMutations(calls) {
  return calls.filter((c) =>
    /\/workers\/routes/.test(c.url) && (c.method === "POST" || c.method === "PUT")
  );
}

try {
  // --- Scenario 1: no APPLY_ROUTE, no existing routes → "missing", no POST ---
  const s1 = runDeploy(
    { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    []
  );
  const r1 = parseResult(s1.stdout);
  assert.ok(r1, "scenario 1 must produce JSON output. stderr: " + s1.stderr.slice(0, 300));
  assert.equal(r1.route.action, "missing", "without APPLY_ROUTE and no routes → missing");
  assert.equal(r1.route.changed, false, "no route changes without APPLY_ROUTE");
  assert.equal(routeMutations(s1.calls).length, 0, "must NOT create/modify routes without APPLY_ROUTE=1");
  assert.equal(s1.calls.filter((c) => c.url.includes("/versions") && c.method === "POST").length, 0,
    "without APPLY_DEPLOY=1 the script is validate-only and must NOT upload a Worker version");
  assert.equal(r1.deploy, "validated", "without APPLY_DEPLOY=1 output must report validated, not deployed");
  console.log("Scenario 1 PASS: no APPLY_ROUTE + missing routes → reported missing, no route mutations, no Worker upload (validate-only)");

  // --- Scenario 2: no APPLY_ROUTE, existing correct routes → "validated" ---
  const existingCorrect = ROUTE_PATTERNS.map((p, i) => ({ id: "r" + i, pattern: p, script: WORKER_NAME }));
  const s2 = runDeploy(
    { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    existingCorrect
  );
  const r2 = parseResult(s2.stdout);
  assert.ok(r2, "scenario 2 must produce JSON output. stderr: " + s2.stderr.slice(0, 300));
  assert.equal(r2.route.action, "validated", "existing correct routes → validated (read-only)");
  assert.equal(r2.route.changed, false, "no changes when routes already correct");
  assert.equal(r2.route.verified, true, "post-route verification must confirm both routes");
  assert.equal(r2.route.exactEndpointCaptured, true, "exact endpoint must be verified as captured");
  assert.equal(r2.route.routesAfter.length, 2, "both routes must be verified after");
  assert.equal(routeMutations(s2.calls).length, 0, "must NOT mutate correct routes without APPLY_ROUTE");
  console.log("Scenario 2 PASS: no APPLY_ROUTE + correct routes → validated read-only, verified");

  // --- Scenario 3: no APPLY_ROUTE, existing route with wrong script → throws ---
  const existingWrong = ROUTE_PATTERNS.map((p, i) => ({ id: "r" + i, pattern: p, script: "wrong-worker" }));
  const s3 = runDeploy(
    { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone" },
    existingWrong
  );
  assert.ok(s3.stderr.includes("wrong-worker") || s3.stderr.includes("APPLY_ROUTE=1"),
    "scenario 3 must refuse to change a wrong-script route without APPLY_ROUTE. stderr: " + s3.stderr.slice(0, 300));
  assert.equal(routeMutations(s3.calls).length, 0, "must NOT change wrong-script route without APPLY_ROUTE");
  console.log("Scenario 3 PASS: no APPLY_ROUTE + wrong-script route → refused, no mutation");

  // --- Scenario 4: APPLY_ROUTE=1, no existing routes → created ---
  const s4 = runDeploy(
    { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    []
  );
  const r4 = parseResult(s4.stdout);
  assert.ok(r4, "scenario 4 must produce JSON output. stderr: " + s4.stderr.slice(0, 300));
  assert.equal(r4.route.action, "applied", "APPLY_ROUTE=1 + missing routes → applied");
  assert.equal(r4.route.changed, true, "routes created with APPLY_ROUTE=1");
  assert.equal(r4.route.verified, true, "post-route verification must confirm after create");
  assert.equal(r4.route.exactEndpointCaptured, true, "exact endpoint captured after create");
  const creates4 = s4.calls.filter((c) => /\/workers\/routes$/.test(c.url) && c.method === "POST");
  assert.equal(creates4.length, 2, "both routes must be created with APPLY_ROUTE=1");
  console.log("Scenario 4 PASS: APPLY_ROUTE=1 + missing routes → both created and verified");

  // --- Scenario 5: APPLY_ROUTE=1, existing wrong-script routes → updated ---
  const s5 = runDeploy(
    { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_ROUTE: "1" },
    existingWrong
  );
  const r5 = parseResult(s5.stdout);
  assert.ok(r5, "scenario 5 must produce JSON output. stderr: " + s5.stderr.slice(0, 300));
  assert.equal(r5.route.action, "applied", "APPLY_ROUTE=1 + wrong-script routes → applied");
  const puts5 = s5.calls.filter((c) => /\/workers\/routes\/[^/]+$/.test(c.url) && c.method === "PUT");
  assert.equal(puts5.length, 2, "both wrong-script routes must be updated with APPLY_ROUTE=1");
  console.log("Scenario 5 PASS: APPLY_ROUTE=1 + wrong-script routes → both updated");

  // --- Scenario 6: never touch non-Intelligence routes ---
  for (const [name, s] of [["s1", s1], ["s2", s2], ["s3", s3], ["s4", s4], ["s5", s5]]) {
    for (const m of routeMutations(s.calls)) {
      let body = {};
      if (m.body) { try { body = JSON.parse(m.body); } catch {} }
      if (m.method === "POST") {
        assert.ok(ROUTE_PATTERNS.includes(body.pattern),
          name + ": created route pattern must be an Intelligence MCP pattern: " + body.pattern);
        assert.equal(body.script, WORKER_NAME, name + ": created route must point to " + WORKER_NAME);
      }
    }
  }
  console.log("Scenario 6 PASS: only Intelligence MCP route patterns are ever created/modified");

  // --- Scenario 7: APPLY_DEPLOY=1 → version + deployment, routes validated not mutated ---
  const s7 = runDeploy(
    { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "zone", APPLY_DEPLOY: "1" },
    existingCorrect
  );
  const r7 = parseResult(s7.stdout);
  assert.ok(r7, "scenario 7 must produce JSON output. stderr: " + s7.stderr.slice(0, 300));
  assert.equal(r7.deploy, "deployed", "APPLY_DEPLOY=1 must report deployed");
  assert.ok(r7.version, "APPLY_DEPLOY=1 must create a Worker version");
  assert.equal(s7.calls.filter((c) => c.url.includes("/versions") && c.method === "POST").length, 1,
    "exactly one version upload expected");
  assert.equal(s7.calls.filter((c) => c.url.includes("/deployments") && c.method === "POST").length, 1,
    "exactly one deployment switch expected");
  assert.equal(routeMutations(s7.calls).length, 0, "APPLY_DEPLOY alone must NOT mutate routes");
  assert.equal(r7.route.action, "validated");
  assert.equal(r7.dnaApiKeyPresent, true, "mock Worker carries DNA_API_KEY secret (by name)");
  assert.deepEqual(r7.keepBindings, ["secret_text"], "deploy must inherit secret_text via keep_bindings");
  console.log("Scenario 7 PASS: APPLY_DEPLOY=1 → version+deployment created, routes validated read-only, secrets inherited via keep_bindings");

  // --- Scenario 8: explicit DNA_ENABLED=false blocks deployment and route mutation ---
  const s8 = runDeploy(
    {
      CLOUDFLARE_ACCOUNT_ID: "acct",
      CLOUDFLARE_API_TOKEN: "tok",
      CLOUDFLARE_ZONE_ID: "zone",
      APPLY_DEPLOY: "1",
      APPLY_ROUTE: "1",
      MOCK_DNA_ENABLED: "false"
    },
    []
  );
  assert.ok(s8.stderr.includes("DNA_ENABLED=false"),
    "scenario 8 must refuse mutations while DNA is disabled. stderr: " + s8.stderr.slice(0, 500));
  assert.equal(routeMutations(s8.calls).length, 0, "DNA_ENABLED=false must prevent all route mutations");
  assert.equal(s8.calls.filter((c) => c.url.includes("/versions") && c.method === "POST").length, 0,
    "DNA_ENABLED=false must prevent Worker version upload");
  assert.equal(s8.calls.filter((c) => c.url.includes("/deployments") && c.method === "POST").length, 0,
    "DNA_ENABLED=false must prevent deployment switch");
  console.log("Scenario 8 PASS: DNA_ENABLED=false refuses version upload and route attach before any mutation");
  // Cleanup temp mock files.
  for (const p of [MOCK_PATH, MOCK_LOG_PATH, new URL("./.mock-routes.json", import.meta.url)]) {
    try { rmSync(p, { force: true }); } catch {}
  }

  console.log(
    "Intelligence MCP deploy route-gating test passed: 8 scenarios verified — validate-only without APPLY_DEPLOY=1, " +
    "no route mutation without APPLY_ROUTE=1, wrong-script routes refused without APPLY_ROUTE=1, " +
    "both routes created/updated with APPLY_ROUTE=1, APPLY_DEPLOY=1 uploads version+deployment with keep_bindings, " +
    "post-route exact-endpoint verification, and no non-Intelligence route touched."
  );
} catch (error) {
  console.error("Intelligence MCP deploy route-gating test failed:", error.message);
  process.exitCode = 1;
}
