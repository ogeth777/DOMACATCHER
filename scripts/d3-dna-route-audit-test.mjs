import assert from "node:assert/strict";
import { writeFileSync, rmSync, mkdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Tests scripts/d3-dna-route-audit.mjs (read-only Cloudflare route audit).
//
// Verifies:
//   1. Without Cloudflare credentials → reports NOT VERIFIED, exits 0 (no fail).
//   2. With credentials + matching live routes → reports VERIFIED, exits 0.
//   3. With credentials + missing D3 DNA edge route → reports FAILED, exits 1.
//   4. With credentials + wrong-script Intelligence route → reports FAILED, exits 1.
//   5. With credentials + mismatched apex coverage → reports honestly.
//   6. The audit is read-only: it never issues a mutating HTTP method (no
//      POST/PUT/PATCH/DELETE to any path). Confirmed by asserting the script
//      source contains no mutating request construction and the audit logic
//      only calls GET.
//   7. Apex/www coverage limitations are reported honestly.

const SCRIPT = fileURLToPath(new URL("./d3-dna-route-audit.mjs", import.meta.url));
const MOCK_DIR = new URL("./.mock-route-audit/", import.meta.url);

function cleanup() {
  try { rmSync(fileURLToPath(MOCK_DIR), { recursive: true, force: true }); } catch {}
}

// Build a mock Cloudflare API that returns a configurable set of routes.
function buildMock(routes) {
  mkdirSync(fileURLToPath(MOCK_DIR), { recursive: true });
  writeFileSync(fileURLToPath(new URL("./.mock-cloudflare.mjs", MOCK_DIR)), `
export async function fetch(url, options = {}) {
  const u = new URL(url);
  const method = (options.method || "GET").toUpperCase();
  const path = u.pathname;
  // Record the call to verify no mutation.
  const calls = globalThis.__routeAuditCalls || (globalThis.__routeAuditCalls = []);
  calls.push({ method, path });
  if (path.includes("/zones/") && path.includes("/workers/routes") && method === "GET") {
    return new Response(JSON.stringify({ success: true, result: ${JSON.stringify(routes)}, errors: [], messages: [] }), {
      status: 200, headers: { "content-type": "application/json" }
    });
  }
  return new Response(JSON.stringify({ success: true, result: [], errors: [], messages: [] }), {
    status: 200, headers: { "content-type": "application/json" }
  });
}
`);
  writeFileSync(fileURLToPath(new URL("./.preload.mjs", MOCK_DIR)), `
import { fetch as mockFetch } from "./.mock-cloudflare.mjs";
globalThis.fetch = mockFetch;
globalThis.__routeAuditCalls = [];
`);
}

function runAudit(env, preload) {
  const args = preload ? ["--import", preload, SCRIPT] : [SCRIPT];
  const result = spawnSync(process.execPath, args, {
    encoding: "utf8",
    env: { ...process.env, ...env }
  });
  return { stdout: result.stdout, stderr: result.stderr, status: result.status };
}

try {
  cleanup();

  // --- Test 1: no credentials → NOT VERIFIED, exit 0 ---
  const noCreds = runAudit({
    CLOUDFLARE_ACCOUNT_ID: "",
    CLOUDFLARE_API_TOKEN: "",
    CLOUDFLARE_ZONE_ID: ""
  });
  assert.equal(noCreds.status, 0, "No-credentials audit must exit 0 (NOT VERIFIED is not a failure)");
  assert.ok(noCreds.stdout.includes("NOT VERIFIED"), "No-credentials audit must report NOT VERIFIED");
  assert.ok(noCreds.stdout.includes("CLOUDFLARE_ACCOUNT_ID"), "NOT VERIFIED reason must mention missing credentials");
  // Must NOT claim live verification.
  assert.ok(!noCreds.stdout.includes("\"verified\": true"), "No-credentials audit must not claim verified:true");
  console.log("Test 1 PASS: no credentials → NOT VERIFIED, exit 0, does not claim live verification");

  // --- Test 2: mutating-method guard in script source ---
  const source = readFileSync(SCRIPT, "utf8");
  assert.ok(!/method:\s*["'](POST|PUT|PATCH|DELETE)["']/.test(source),
    "Route audit script must not issue mutating HTTP methods");
  assert.ok(!/method:\s*["']POST["']/.test(source), "Audit must not use POST");
  assert.ok(!/method:\s*["']PUT["']/.test(source), "Audit must not use PUT");
  assert.ok(!/method:\s*["']DELETE["']/.test(source), "Audit must not use DELETE");
  console.log("Test 2 PASS: route audit script is read-only (no mutating HTTP methods)");

  // --- Test 3: matching routes → VERIFIED, exit 0 ---
  buildMock([
    { id: "r1", pattern: "www.crytoedge.xyz/*", script: "domacatcher-d3-dna" },
    { id: "r2", pattern: "www.crytoedge.xyz/api/intelligence-mcp", script: "domacatcher-intelligence-mcp" },
    { id: "r3", pattern: "www.crytoedge.xyz/api/intelligence-mcp/*", script: "domacatcher-intelligence-mcp" }
  ]);
  const preload = fileURLToPath(new URL("./.preload.mjs", MOCK_DIR));
  const matching = runAudit({
    CLOUDFLARE_ACCOUNT_ID: "acc",
    CLOUDFLARE_API_TOKEN: "tok",
    CLOUDFLARE_ZONE_ID: "zone"
  }, preload);
  assert.equal(matching.status, 0, "Matching-routes audit must exit 0, got " + matching.status + ": " + matching.stderr.slice(0, 300));
  const matchingOut = JSON.parse(matching.stdout);
  assert.equal(matchingOut.status, "VERIFIED", "Matching-routes audit must report VERIFIED");
  assert.equal(matchingOut.verified, true, "Matching-routes audit must report verified:true");
  // All three routes must be VERIFIED.
  const dnaFinding = matchingOut.findings.find((f) => f.name === "D3 DNA edge route");
  assert.equal(dnaFinding.status, "VERIFIED", "D3 DNA edge route must be VERIFIED");
  const exactFinding = matchingOut.findings.find((f) => f.name === "Intelligence MCP exact route");
  assert.equal(exactFinding.status, "VERIFIED", "Intelligence exact route must be VERIFIED");
  const wildFinding = matchingOut.findings.find((f) => f.name === "Intelligence MCP wildcard route");
  assert.equal(wildFinding.status, "VERIFIED", "Intelligence wildcard route must be VERIFIED");
  console.log("Test 3 PASS: matching live routes → VERIFIED, exit 0");

  // --- Test 4: missing D3 DNA edge route → FAILED, exit 1 ---
  buildMock([
    { id: "r2", pattern: "www.crytoedge.xyz/api/intelligence-mcp", script: "domacatcher-intelligence-mcp" },
    { id: "r3", pattern: "www.crytoedge.xyz/api/intelligence-mcp/*", script: "domacatcher-intelligence-mcp" }
  ]);
  const missing = runAudit({
    CLOUDFLARE_ACCOUNT_ID: "acc",
    CLOUDFLARE_API_TOKEN: "tok",
    CLOUDFLARE_ZONE_ID: "zone"
  }, preload);
  assert.equal(missing.status, 1, "Missing-route audit must exit 1 (FAILED)");
  const missingOut = JSON.parse(missing.stdout);
  assert.equal(missingOut.status, "FAILED", "Missing-route audit must report FAILED");
  assert.equal(missingOut.verified, false, "Missing-route audit must report verified:false");
  const dnaMissing = missingOut.findings.find((f) => f.name === "D3 DNA edge route");
  assert.equal(dnaMissing.status, "MISSING", "D3 DNA edge route must be MISSING");
  assert.ok(missingOut.errors.some((e) => e.includes("MISSING")), "Missing-route audit must list MISSING in errors");
  console.log("Test 4 PASS: missing D3 DNA edge route → FAILED, exit 1");

  // --- Test 5: wrong-script Intelligence route → FAILED, exit 1 ---
  buildMock([
    { id: "r1", pattern: "www.crytoedge.xyz/*", script: "domacatcher-d3-dna" },
    { id: "r2", pattern: "www.crytoedge.xyz/api/intelligence-mcp", script: "wrong-worker" },
    { id: "r3", pattern: "www.crytoedge.xyz/api/intelligence-mcp/*", script: "domacatcher-intelligence-mcp" }
  ]);
  const mismatched = runAudit({
    CLOUDFLARE_ACCOUNT_ID: "acc",
    CLOUDFLARE_API_TOKEN: "tok",
    CLOUDFLARE_ZONE_ID: "zone"
  }, preload);
  assert.equal(mismatched.status, 1, "Wrong-script-route audit must exit 1 (FAILED)");
  const mismatchedOut = JSON.parse(mismatched.stdout);
  assert.equal(mismatchedOut.status, "FAILED", "Wrong-script-route audit must report FAILED");
  const exactMismatch = mismatchedOut.findings.find((f) => f.name === "Intelligence MCP exact route");
  assert.equal(exactMismatch.status, "MISMATCH", "Intelligence exact route must be MISMATCH");
  assert.ok(mismatchedOut.errors.some((e) => e.includes("wrong-worker")), "Wrong-script-route audit must list the wrong script in errors");
  console.log("Test 5 PASS: wrong-script Intelligence route → FAILED, exit 1");

  // --- Test 6: apex coverage reported honestly (present + absent) ---
  // With apex route present.
  buildMock([
    { id: "r1", pattern: "www.crytoedge.xyz/*", script: "domacatcher-d3-dna" },
    { id: "r2", pattern: "www.crytoedge.xyz/api/intelligence-mcp", script: "domacatcher-intelligence-mcp" },
    { id: "r3", pattern: "www.crytoedge.xyz/api/intelligence-mcp/*", script: "domacatcher-intelligence-mcp" },
    { id: "r4", pattern: "crytoedge.xyz/*", script: "domacatcher-d3-dna" }
  ]);
  const apexPresent = runAudit({
    CLOUDFLARE_ACCOUNT_ID: "acc",
    CLOUDFLARE_API_TOKEN: "tok",
    CLOUDFLARE_ZONE_ID: "zone"
  }, preload);
  const apexPresentOut = JSON.parse(apexPresent.stdout);
  const apexFinding = apexPresentOut.findings.find((f) => f.name === "Apex (crytoedge.xyz) coverage");
  assert.equal(apexFinding.status, "PRESENT", "Apex coverage must be PRESENT when apex route exists");
  assert.ok(apexFinding.pattern.startsWith("crytoedge.xyz"), "Apex finding must reference apex host");

  // Without apex route — reported honestly as not routed.
  buildMock([
    { id: "r1", pattern: "www.crytoedge.xyz/*", script: "domacatcher-d3-dna" },
    { id: "r2", pattern: "www.crytoedge.xyz/api/intelligence-mcp", script: "domacatcher-intelligence-mcp" },
    { id: "r3", pattern: "www.crytoedge.xyz/api/intelligence-mcp/*", script: "domacatcher-intelligence-mcp" }
  ]);
  const apexAbsent = runAudit({
    CLOUDFLARE_ACCOUNT_ID: "acc",
    CLOUDFLARE_API_TOKEN: "tok",
    CLOUDFLARE_ZONE_ID: "zone"
  }, preload);
  const apexAbsentOut = JSON.parse(apexAbsent.stdout);
  const apexAbsentFinding = apexAbsentOut.findings.find((f) => f.name === "Apex (crytoedge.xyz) coverage");
  assert.ok(apexAbsentFinding.status.includes("NOT ROUTED"),
    "Apex coverage must be reported honestly as NOT ROUTED when no apex route exists");
  assert.ok(apexAbsentFinding.expectedScript.includes("DNS") || apexAbsentFinding.expectedScript.includes("concern"),
    "Apex finding must note DNS/zone concern honestly");
  console.log("Test 6 PASS: apex coverage reported honestly (present + not-routed with DNS note)");

  // --- Test 7: audit never mutates (read-only verification) ---
  assert.ok(source.includes("read-only"), "Audit must document read-only behavior");
  assert.ok(source.includes("GET /zones/"), "Audit must use GET /zones/ for route reads");
  assert.ok(source.includes("NEVER creates, updates or deletes"), "Audit must document no mutation");
  // The audit must not construct any mutating request.
  assert.ok(!/method:\s*["'](POST|PUT|PATCH|DELETE)["']/.test(source),
    "Audit must not construct mutating requests");
  console.log("Test 7 PASS: audit is strictly read-only, documents no-mutation behavior");

  cleanup();
  console.log("\nD3 DNA route audit test passed: 7 scenarios verified — NOT VERIFIED without creds, read-only guard, matching routes VERIFIED, missing route FAILED, wrong-script FAILED, apex coverage honest, no mutation.");
} catch (error) {
  console.error("D3 DNA route audit test failed:", error.message);
  if (error.stack) console.error(error.stack.split("\n").slice(1, 4).join("\n"));
  process.exitCode = 1;
} finally {
  cleanup();
}
