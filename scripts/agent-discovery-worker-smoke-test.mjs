#!/usr/bin/env node
/**
 * Read-only post-deploy check for the discovery Worker. Uses the test-client
 * marker so the D3 adapter does not count CI smoke requests as agent visits.
 */
const ORIGIN = process.env.PRODUCTION_ORIGIN || "https://www.crytoedge.xyz";
const headers = {
  "x-doma-test-client": "1",
  "user-agent": "CrytoEdge-Agent-Discovery-Smoke/1.0",
  "cache-control": "no-cache"
};
const checks = [
  ["/agents.html", "intelligence.rolling-30-day-report.v1"],
  ["/agents.html", "market-server.json"],
  ["/agents.html", "not D3 Verified agent visits"],
  ["/agents.html", "d3-verified-agent-requests.md"],
  ["/llms.txt", "https://www.crytoedge.xyz/market-server.json"],
  ["/llms.txt", "d3-verified-agent-requests.md"],
  ["/agent-sitemap.xml", "https://www.crytoedge.xyz/market-server.json"],
  ["/agent-sitemap.xml", "d3-verified-agent-requests.md"],
  ["/.well-known/agentroot.json", "api/market-mcp"],
  ["/.well-known/agentroot.json", "d3_verification_guide"],
  ["/.well-known/ai-catalog.json", "market-server.json"],
  ["/.well-known/ai-catalog.json", "d3-verified-agent-requests.md"]
];
const failures = [];
for (const [path, marker] of checks) {
  try {
    const response = await fetch(new URL(path, ORIGIN), { headers, redirect: "follow", signal: AbortSignal.timeout(15000) });
    const body = await response.text();
    if (!response.ok) failures.push(path + ": HTTP " + response.status);
    else if (!body.includes(marker)) failures.push(path + ": expected discovery marker missing (" + marker + ")");
  } catch (error) {
    failures.push(path + ": " + error.message);
  }
}
if (failures.length) {
  console.error("Agent discovery Worker smoke test FAILED:");
  for (const failure of failures) console.error("  ✗ " + failure);
  process.exit(1);
}
console.log("PASS Agent discovery Worker: 12/12 live checks expose current nine-tool Doma Market and D3 Verified request guidance.");
