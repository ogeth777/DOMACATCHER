import assert from "node:assert/strict";

const base = process.env.AGENT_FEED_URL || "https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev";
for (const path of ["/health", "/overview?days=30", "/daily?days=7", "/sources?days=30", "/tools?days=30", "/retention?days=30", "/activity", "/d3-verified?days=30"]) {
  const response = await fetch(new URL(path, base), { headers: { Accept: "application/json", "Cache-Control": "no-cache" } });
  assert.equal(response.status, 200, path + " must return HTTP 200");
  const body = await response.json();
  assert.equal(body.ok, true, path + " must return ok:true; received " + JSON.stringify(body));
  if (path === "/health") {
    assert.equal(body.service, "domacatcher-agent-feed", "Health endpoint must identify the Agent Activity Worker");
    if (Array.isArray(body.endpoints)) assert.ok(body.endpoints.includes("/overview") && body.endpoints.includes("/daily") && body.endpoints.includes("/d3-verified"));
  }
  if (path.startsWith("/overview")) {
    assert.ok(Number.isFinite(body.observed.mcpToolCalls));
    assert.ok(Number.isFinite(body.observed.browserApiActions));
    assert.ok(Number.isFinite(body.observed.aggregatePageViews));
    assert.equal(body.d3VerifiedVisits.available, false);
  }
  if (path.startsWith("/daily")) assert.ok(Array.isArray(body.daily));
  if (path.startsWith("/sources")) assert.ok(Array.isArray(body.sources));
  if (path.startsWith("/tools")) assert.ok(Array.isArray(body.tools));
  if (path.startsWith("/retention")) {
    assert.ok(Number.isFinite(body.stableClientIdsObserved));
    assert.ok(Number.isFinite(body.mcpSessionsObserved));
  }
  if (path === "/activity") assert.ok(Array.isArray(body.activity));
  if (path.startsWith("/d3-verified")) {
    assert.equal(body.host, "www.crytoedge.xyz", "D3 reporting must be scoped to the canonical production host");
    if (body.available) {
      assert.ok(Number.isInteger(body.verifiedRequests), "D3 verified request count must be an integer");
      assert.ok(Array.isArray(body.daily), "D3 verified daily series must be an array");
      assert.ok(typeof body.privacy === "string", "D3 endpoint must document aggregate-only privacy");
    } else {
      assert.ok(typeof body.reason === "string" && body.reason.length > 0, "unconfigured D3 reporting must explain its prerequisite");
    }
  }
  console.log("HTTP 200 " + path);
}
console.log("Production agent-feed smoke tests passed; all metric classes remain separate.");
