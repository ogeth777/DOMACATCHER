import assert from "node:assert/strict";

if (process.env.CRYTOEDGE_LEDGER_POLICY_APPROVED !== "true") {
  throw new Error("Ledger Production smoke is intentionally gated. Confirm D3 policy scope and a policy-preserving route before setting CRYTOEDGE_LEDGER_POLICY_APPROVED=true.");
}
const BASE = (process.env.CRYTOEDGE_BASE_URL || "https://www.crytoedge.xyz").replace(/\/$/, "");
async function get(path) {
  const response = await fetch(BASE + path, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error(path + " returned non-JSON (HTTP " + response.status + "): " + raw.slice(0, 400)); }
  assert.equal(response.status, 200, path + " must return HTTP 200");
  return data;
}
const health = await get("/api/domain-ledger/health");
assert.equal(health.status, "ok");
assert.equal(health.service, "CrytoEdge Intelligence Ledger");
assert.equal(health.database, true);
const coverage = await get("/api/domain-ledger/coverage");
assert.equal(coverage.status, "ok");
assert.ok(Number.isInteger(coverage.counts?.entities));
assert.ok(Number.isInteger(coverage.counts?.observations));
assert.ok(Number.isInteger(coverage.counts?.snapshots));
assert.ok(Number.isInteger(coverage.counts?.changeEvents));
const invalid = await fetch(BASE + "/api/domain-ledger/research", {
  method: "POST", headers: { "content-type": "application/json", Accept: "application/json" },
  body: JSON.stringify({ domain: "https://example.com", store: false }), signal: AbortSignal.timeout(15000)
});
assert.equal(invalid.status, 400);
const consent = await fetch(BASE + "/api/domain-ledger/research", {
  method: "POST", headers: { "content-type": "application/json", Accept: "application/json" },
  body: JSON.stringify({ domain: "example.com", track: true, store: false }), signal: AbortSignal.timeout(15000)
});
assert.equal(consent.status, 400);
const evidenceInvalid = await fetch(BASE + "/api/domain-ledger/evidence?id=not-an-evidence-id");
assert.equal(evidenceInvalid.status, 400);
const pulse = await get("/api/pulse");
assert.equal(pulse.service, "CrytoEdge Market Pulse");
console.log("Policy-approved Intelligence Ledger Production smoke checks passed.");
