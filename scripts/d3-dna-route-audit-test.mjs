import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Behavioral tests for scripts/d3-dna-route-audit.mjs (read-only Cloudflare
// route audit). No source-string assertions — every check drives the real
// audit logic:
//
//   1. No credentials → NOT VERIFIED, exit 0 (child process).
//   2. Live-style run against a mock Cloudflare API (child process with a
//      fetch preload): only GET is issued, VERIFIED www routes pass, apex
//      absence is reported honestly (NOT_VERIFIED), account ID not required.
//   3. Pure auditReport() fixtures: missing/wrong www routes produce errors;
//      apex wildcard-to-DNA reports VERIFIED_ALL_PATHS; apex-to-other reports
//      NOT_COVERED without failing the www audit.

const SCRIPT = fileURLToPath(new URL("./d3-dna-route-audit.mjs", import.meta.url));
const MOCK_DIR = new URL("./.mock-route-audit/", import.meta.url);

function cleanup() {
  try { rmSync(fileURLToPath(MOCK_DIR), { recursive: true, force: true }); } catch {}
}

function runAudit(env, extraArgs = []) {
  return spawnSync(process.execPath, [...extraArgs, SCRIPT], {
    encoding: "utf8",
    env: { ...process.env, ...env }
  });
}

try {
  cleanup();

  // --- Test 1: no credentials → NOT VERIFIED, exit 0 ---
  const noCreds = runAudit({
    CLOUDFLARE_API_TOKEN: "",
    CLOUDFLARE_ZONE_ID: "",
    CLOUDFLARE_ACCOUNT_ID: ""
  });
  assert.equal(noCreds.status, 0, "No-credentials audit must exit 0 (NOT VERIFIED is not a failure)");
  const noCredsOut = JSON.parse(noCreds.stdout);
  assert.equal(noCredsOut.status, "NOT VERIFIED");
  assert.equal(noCredsOut.coverage.apex.dnaCoverage, "NOT_VERIFIED");
  assert.equal(noCredsOut.routePatterns.d3DnaMarketMcp, "www.crytoedge.xyz/api/market-mcp*");
  assert.match(noCredsOut.reason, /CLOUDFLARE_API_TOKEN/);
  console.log("Test 1 PASS: no credentials → NOT VERIFIED (exit 0), apex NOT_VERIFIED");

  // --- Test 2: mock live run — GET-only, verified www, honest apex ---
  mkdirSync(fileURLToPath(MOCK_DIR), { recursive: true });
  const callsPath = fileURLToPath(new URL("./.calls.json", MOCK_DIR));
  writeFileSync(callsPath, "[]");
  writeFileSync(fileURLToPath(new URL("./.mock-cloudflare.mjs", MOCK_DIR)), `
import { readFileSync, writeFileSync } from "node:fs";
const CALLS = ${JSON.stringify(callsPath)};
export async function fetch(url, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const calls = JSON.parse(readFileSync(CALLS, "utf8"));
  calls.push({ method, url: String(url) });
  writeFileSync(CALLS, JSON.stringify(calls));
  return new Response(JSON.stringify({ success: true, result: [
    { pattern: "crytoedge.xyz/*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/api/market-mcp*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/api/market*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/market*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/market-skill.md*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/market-agent.json*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/market-server.json*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/theme.js", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/agents*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/llms.txt", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/agent-sitemap.xml", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/.well-known/agentroot.json", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/.well-known/ai-catalog.json", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/.well-known/mcp/market-server-card.json", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/api/pulse*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/api/mcp", script: "domacatcher-mcp" },
    { pattern: "www.crytoedge.xyz/api/mcp/*", script: "domacatcher-mcp" },
    { pattern: "www.crytoedge.xyz/api/intelligence-mcp", script: "domacatcher-intelligence-mcp" },
    { pattern: "www.crytoedge.xyz/api/intelligence-mcp/*", script: "domacatcher-intelligence-mcp" },
    { pattern: "crytoedge.xyz/agent-sitemap.xml", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/llms.txt", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/pulse-history", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/agents*", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/pulse", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/pulse-mission", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/theme.js", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/market*", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/.well-known/mcp/market-server-card.json", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/market-server.json", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/market*", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/market-agent.json", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/.well-known/agentroot.json", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/.well-known/ai-catalog.json", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/market-skill.md", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/pulse-report*", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/pulse-weekly-report*", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/pulse-monthly-report*", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/pulse-daily-report*", script: "domacatcher-d3-dna" }
  ], errors: [] }), { status: 200, headers: { "content-type": "application/json" } });
}
`);
  const preload = fileURLToPath(new URL("./.preload.mjs", MOCK_DIR));
  writeFileSync(preload, `
import { fetch } from "./.mock-cloudflare.mjs";
globalThis.fetch = fetch;
`);
  const live = spawnSync(process.execPath, ["--import", preload, SCRIPT], {
    encoding: "utf8",
    env: {
      ...process.env,
      CLOUDFLARE_API_TOKEN: "tok",
      CLOUDFLARE_ZONE_ID: "zone",
      CLOUDFLARE_ACCOUNT_ID: "" // zones read must not need the account ID
    }
  });
  assert.equal(live.status, 0, "verified-routes audit must exit 0: " + live.stderr.slice(0, 400));
  const liveOut = JSON.parse(live.stdout);
  assert.equal(liveOut.status, "VERIFIED");
  assert.equal(liveOut.verified, true);
  assert.equal(liveOut.coverage.www.edgeRoute.status, "VERIFIED");
  assert.equal(liveOut.coverage.www.edgeRoute.script, "domacatcher-d3-dna");
  assert.equal(liveOut.coverage.www.marketMcpRoute.status, "VERIFIED");
  assert.equal(liveOut.coverage.www.marketMcpRoute.pattern, "www.crytoedge.xyz/api/market-mcp*");
  assert.equal(liveOut.routePatterns.d3DnaMarketMcp, "www.crytoedge.xyz/api/market-mcp*");
  assert.equal(liveOut.coverage.www.intelligenceExact.status, "VERIFIED");
  assert.equal(liveOut.coverage.www.intelligenceWildcard.status, "VERIFIED");
  assert.equal(liveOut.coverage.apex.dnaCoverage, "VERIFIED_ALL_PATHS", "all explicit apex Worker routes must be protected by the D3 edge");
  assert.equal(liveOut.coverage.apex.routeCount > 0, true);
  assert.equal(liveOut.apexVerified, true);
  const liveCalls = JSON.parse(readFileSync(callsPath, "utf8"));
  assert.ok(liveCalls.length >= 1, "mock must have recorded the routes read");
  assert.ok(liveCalls.every((c) => c.method === "GET"), "audit must issue GET only, got: " + JSON.stringify(liveCalls));
  assert.ok(liveCalls.every((c) => c.url.includes("/zones/zone/workers/routes")), "audit must read zone routes");
  console.log("Test 2 PASS: mock live audit — GET-only, www edge + Market MCP + Intelligence + all explicit apex routes VERIFIED, no account ID needed");

  // --- Test 3: pure auditReport fixtures (www defects + apex matrix) ---
  const { auditReport, hasCredentials } = await import("./d3-dna-route-audit.mjs");

  // Credentials: token+zone suffice; token alone does not.
  assert.equal(hasCredentials({ CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ZONE_ID: "z" }), true);
  assert.equal(hasCredentials({ CLOUDFLARE_API_TOKEN: "t" }), false);
  assert.equal(hasCredentials({}), false);

  const goodRoutes = [
    { pattern: "crytoedge.xyz/*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/api/market-mcp*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/api/market*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/market*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/market-skill.md*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/market-agent.json*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/market-server.json*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/theme.js", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/agents*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/llms.txt", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/agent-sitemap.xml", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/.well-known/agentroot.json", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/.well-known/ai-catalog.json", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/.well-known/mcp/market-server-card.json", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/api/pulse*", script: "domacatcher-d3-dna" },
    { pattern: "www.crytoedge.xyz/api/mcp", script: "domacatcher-mcp" },
    { pattern: "www.crytoedge.xyz/api/mcp/*", script: "domacatcher-mcp" },
    { pattern: "www.crytoedge.xyz/api/intelligence-mcp", script: "domacatcher-intelligence-mcp" },
    { pattern: "www.crytoedge.xyz/api/intelligence-mcp/*", script: "domacatcher-intelligence-mcp" },
    { pattern: "crytoedge.xyz/agent-sitemap.xml", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/llms.txt", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/pulse-history", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/agents*", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/pulse", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/pulse-mission", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/theme.js", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/market*", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/.well-known/mcp/market-server-card.json", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/market-server.json", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/market*", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/market-agent.json", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/.well-known/agentroot.json", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/.well-known/ai-catalog.json", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/market-skill.md", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/pulse-report*", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/pulse-weekly-report*", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/pulse-monthly-report*", script: "domacatcher-d3-dna" },
    { pattern: "crytoedge.xyz/api/pulse-daily-report*", script: "domacatcher-d3-dna" }
  ];

  const missedAgentRoute = auditReport([...goodRoutes, { pattern: "www.crytoedge.xyz/agents*", script: "crytoedge-agent-discovery" }]);
  assert.ok(missedAgentRoute.errors.some((e) => e.includes("bypassing D3 DNA") && e.includes("/agents*")),
    "any specific agent-facing route outside the D3 edge must fail the audit");
  assert.ok(missedAgentRoute.coverage.www.bypassingRoutes.some((r) => r.pattern.endsWith("/agents*")),
    "audit coverage must list the exact bypass route");
  const missingEdge = auditReport(goodRoutes.filter((route) => route.pattern !== "www.crytoedge.xyz/*"));
  assert.ok(missingEdge.errors.some((e) => e.includes("D3 DNA edge route") && e.includes("MISSING")),
    "missing edge route must be an error: " + missingEdge.errors.join("; "));
  assert.equal(missingEdge.coverage.www.edgeRoute.status, "MISSING");

  const missingMarket = auditReport(goodRoutes.filter((route) => route.pattern !== "www.crytoedge.xyz/api/market-mcp*"));
  assert.ok(missingMarket.errors.some((e) => e.includes("D3 DNA Market MCP route") && e.includes("MISSING")),
    "missing Market MCP route must be an error: " + missingMarket.errors.join("; "));
  assert.equal(missingMarket.coverage.www.marketMcpRoute.status, "MISSING");

  const wrongMarket = auditReport(goodRoutes.map((r) =>
    r.pattern.endsWith("/api/market-mcp*") ? { ...r, script: "wrong-market-worker" } : r));
  assert.ok(wrongMarket.errors.some((e) => e.includes("wrong-market-worker")),
    "wrong-script Market MCP route must be an error");
  assert.equal(wrongMarket.coverage.www.marketMcpRoute.status, "MISMATCH");

  const unsafeMarketOverride = auditReport([...goodRoutes,
    { pattern: "www.crytoedge.xyz/api/market-mcp-tools", script: "crytoedge-doma-market" }
  ]);
  assert.ok(unsafeMarketOverride.errors.some((e) => e.includes("More-specific Market MCP route") && e.includes("bypassing")) ,
    "more-specific Market MCP route pointing outside D3 must be rejected");
  assert.equal(unsafeMarketOverride.coverage.www.marketMcpOverrides.status, "MISMATCH");
  assert.equal(unsafeMarketOverride.coverage.www.marketMcpOverrides.overrides[0].status, "MISMATCH");

  const safeMarketOverride = auditReport([...goodRoutes,
    { pattern: "www.crytoedge.xyz/api/market-mcp-tools", script: "domacatcher-d3-dna" }
  ]);
  assert.deepEqual(safeMarketOverride.errors, [], "more-specific Market MCP route is safe when it also points to D3");
  assert.equal(safeMarketOverride.coverage.www.marketMcpOverrides.status, "VERIFIED");
  assert.equal(safeMarketOverride.coverage.www.marketMcpOverrides.overrides[0].status, "VERIFIED");
  const wrongIntel = auditReport(goodRoutes.map((r) =>
    r.pattern.endsWith("intelligence-mcp/*") ? { ...r, script: "wrong-worker" } : r));
  assert.ok(wrongIntel.errors.some((e) => e.includes("wrong-worker")),
    "wrong-script Intelligence route must be an error");
  assert.equal(wrongIntel.coverage.www.intelligenceWildcard.status, "MISMATCH");

  const stagedIntelligence = auditReport(goodRoutes.filter((r) =>
    r.pattern !== "www.crytoedge.xyz/api/intelligence-mcp" &&
    r.pattern !== "www.crytoedge.xyz/api/intelligence-mcp/*"));
  assert.deepEqual(stagedIntelligence.errors, [], "the intentionally staged Intelligence MCP must not make D3 route coverage fail");
  assert.equal(stagedIntelligence.coverage.www.intelligenceStatus, "STAGED_NOT_ROUTED");
  assert.equal(stagedIntelligence.coverage.www.intelligenceExact.status, "STAGED_NOT_ROUTED");
  assert.equal(stagedIntelligence.coverage.www.intelligenceWildcard.status, "STAGED_NOT_ROUTED");

  // Main MCP routes point to the separately D3-wrapped domacatcher-mcp Worker.
  const wrongMain = auditReport(goodRoutes.map((r) =>
    r.pattern === "www.crytoedge.xyz/api/mcp/*" ? { ...r, script: "wrong-worker" } : r));
  assert.ok(wrongMain.errors.some((e) => e.includes("wrong-worker")),
    "wrong-script Main MCP route must be an error");
  assert.equal(wrongMain.coverage.www.mainMcpWildcard.status, "MISMATCH");

  const stagedMain = auditReport(goodRoutes.filter((r) =>
    r.pattern !== "www.crytoedge.xyz/api/mcp" &&
    r.pattern !== "www.crytoedge.xyz/api/mcp/*"));
  assert.deepEqual(stagedMain.errors, [], "the intentionally staged Main MCP must not make D3 route coverage fail");
  assert.equal(stagedMain.coverage.www.mainMcpStatus, "STAGED_NOT_ROUTED");
  assert.equal(stagedMain.coverage.www.mainMcpExact.status, "STAGED_NOT_ROUTED");
  assert.equal(stagedMain.coverage.www.mainMcpWildcard.status, "STAGED_NOT_ROUTED");

  const partialMain = auditReport(goodRoutes.filter((r) =>
    r.pattern !== "www.crytoedge.xyz/api/mcp/*"));
  assert.ok(partialMain.errors.some((e) => e.includes("Main MCP wildcard route") && e.includes("MISSING")),
    "a partially installed Main MCP route pair must fail the audit");
  assert.equal(partialMain.coverage.www.mainMcpStatus, "PARTIAL_OR_MISMATCH");

  const partialIntelligence = auditReport(goodRoutes.filter((r) =>
    r.pattern !== "www.crytoedge.xyz/api/intelligence-mcp/*"));
  assert.ok(partialIntelligence.errors.some((e) => e.includes("Intelligence MCP wildcard route") && e.includes("MISSING")),
    "a partially installed Intelligence MCP route pair must fail the audit");
  assert.equal(partialIntelligence.coverage.www.intelligenceStatus, "PARTIAL_OR_MISMATCH");

  const apexCovered = auditReport([...goodRoutes, {
    pattern: "crytoedge.xyz/*", script: "domacatcher-d3-dna"
  }]);
  assert.deepEqual(apexCovered.errors, [], "www + apex wildcard and all specific routes through D3 → no errors");
  assert.equal(apexCovered.coverage.apex.dnaCoverage, "VERIFIED_ALL_PATHS");
  assert.equal(apexCovered.coverage.apex.verified, true);

  const apexOther = auditReport([...goodRoutes, {
    pattern: "crytoedge.xyz/*", script: "domacatcher-d3-dna"
  }].map((r) =>
    r.pattern === "crytoedge.xyz/agents*" ? { ...r, script: "crytoedge-agent-discovery" } : r));
  assert.ok(apexOther.errors.some((e) => e.includes("bypassing D3 DNA") && e.includes("crytoedge.xyz/agents*")),
    "any more-specific apex route outside D3 must fail the audit");
  assert.equal(apexOther.coverage.apex.dnaCoverage, "NOT_COVERED");
  assert.equal(apexOther.coverage.apex.verified, false);

  const apexMissingWildcard = auditReport(goodRoutes.filter((route) => route.pattern !== "crytoedge.xyz/*"));
  assert.ok(apexMissingWildcard.errors.some((e) => e.includes("D3 DNA apex wildcard route") && e.includes("MISSING")));
  assert.equal(apexMissingWildcard.coverage.apex.dnaCoverage, "NOT_VERIFIED");
  assert.equal(apexMissingWildcard.coverage.apex.verified, false);

  const apexWrongWildcard = auditReport([...goodRoutes, {
    pattern: "crytoedge.xyz/*", script: "domacatcher-preview"
  }]);
  assert.ok(apexWrongWildcard.errors.some((e) => e.includes("crytoedge.xyz/*") && e.includes("domacatcher-preview")));
  assert.equal(apexWrongWildcard.coverage.apex.dnaCoverage, "MISMATCH");

  const apexAbsent = auditReport(goodRoutes.filter((r) => !r.pattern.startsWith("crytoedge.xyz/")));
  assert.equal(apexAbsent.coverage.apex.dnaCoverage, "NOT_VERIFIED");
  assert.equal(apexAbsent.coverage.apex.routeCount, 0);
  console.log("Test 3 PASS: auditReport fixtures — www + apex wildcard verified; missing/wrong wildcard and any apex D3 bypass fail the audit.");

  cleanup();
  console.log("\nD3 DNA route audit test passed: behavioral no-creds + mock-live GET-only runs and pure coverage-matrix fixtures (www verified, apex honest).");
} catch (error) {
  console.error("D3 DNA route audit test failed:", error.message);
  if (error.stack) console.error(error.stack.split("\n").slice(1, 4).join("\n"));
  process.exitCode = 1;
} finally {
  cleanup();
}
