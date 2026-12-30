import assert from "node:assert/strict";

const base = process.env.AGENT_FEED_URL || "https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev";
const RETRY_DELAYS_MS = [500, 1000, 1500, 2000, 2500, 3000, 3500, 4000];

async function requestJson(path) {
  let lastFailure = "unknown response";
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      const response = await fetch(new URL(path, base), {
        headers: { Accept: "application/json", "Cache-Control": "no-cache" },
        signal: AbortSignal.timeout(10000)
      });
      const raw = await response.text();
      let body;
      try { body = raw ? JSON.parse(raw) : {}; }
      catch { body = { ok: false, error: "Non-JSON response", preview: raw.slice(0, 180) }; }

      const healthContractReady = path !== "/health" ||
        (body.service === "domacatcher-agent-feed" &&
          Array.isArray(body.endpoints) &&
          body.endpoints.includes("/overview") &&
          body.endpoints.includes("/daily") &&
          body.endpoints.includes("/d3-verified"));
      const endpointReady = response.status === 200 && body.ok === true && healthContractReady;
      if (endpointReady) return { response, body };

      lastFailure = "HTTP " + response.status + " " + JSON.stringify(body).slice(0, 500);
      const retryable = response.status === 404 || response.status >= 500 ||
        (response.status === 200 && body.ok === true && !healthContractReady);
      if (!retryable || attempt === RETRY_DELAYS_MS.length) break;
    } catch (error) {
      lastFailure = String(error && error.message || error);
      if (attempt === RETRY_DELAYS_MS.length) break;
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
  }
  throw new Error(path + " did not become ready after Worker deployment propagation retries: " + lastFailure);
}

for (const path of ["/health", "/overview?days=30", "/daily?days=7", "/sources?days=30", "/tools?days=30", "/retention?days=30", "/activity", "/d3-verified?days=30"]) {
  const { body } = await requestJson(path);
  if (path === "/health") {
    assert.equal(body.service, "domacatcher-agent-feed", "Health endpoint must identify the Agent Activity Worker");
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
