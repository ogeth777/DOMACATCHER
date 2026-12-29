import assert from "node:assert/strict";

// Unit tests for the shared Cloudflare version-upload binding planner
// (scripts/cloudflare-bindings.mjs). These exercise the exact helper the
// deploy scripts use to build multipart metadata, covering the
// keep_bindings / secret_text preservation contract:
//
//   1. Pre-existing non-secret bindings are carried forward verbatim.
//   2. Required bindings OVERRIDE stale same-name bindings (a wrong ORIGIN
//      service or wrong exclusion value can never survive a deploy).
//   3. Secret bindings never appear in explicit metadata bindings, and
//      metadata.keep_bindings names exactly the secret types present.
//   4. A deploy script can never upload a secret binding (required secret
//      bindings are rejected).
//   5. Post-deploy drop detection compares names only, secrets included.
//   6. deriveKeepBindings (asset-sync path) inherits every type except the
//      explicitly-provided ones.
//   7. Duplicate binding names are rejected instead of silently deduped.
//   8. DNA_API_KEY in a deploy script's environment is refused.

const {
  SECRET_BINDING_TYPES,
  isSecretBinding,
  planVersionBindings,
  deriveKeepBindings,
  missingBindingNames,
  hasBinding,
  assertNoDnaApiKeyInEnv,
  plainTextBindingValue
} = await import("./cloudflare-bindings.mjs");

assert.equal(plainTextBindingValue({ name: "DNA_ENABLED", type: "plain_text", text: "false" }), "false", "Cloudflare Settings API uses text for plain_text bindings");
assert.equal(plainTextBindingValue({ name: "DNA_ENABLED", type: "plain_text", value: "false" }), "false", "legacy fixture value fallback remains supported");
assert.equal(plainTextBindingValue({ name: "DNA_ENABLED", type: "plain_text" }), null);
const EXISTING = [
  { name: "ORIGIN", type: "service", service: "wrong-worker" },
  { name: "DNA_EXCLUDE_HEADERS", type: "plain_text", text: "stale-value" },
  { name: "PRE_EXISTING_PLAIN_TEXT", type: "plain_text", text: "keep-me" },
  { name: "KV_BINDING", type: "kv_namespace", namespace_id: "ns-1" },
  { name: "DNA_API_KEY", type: "secret_text" },
  { name: "ANALYTICS_SECRET", type: "secret_text" },
  { name: "SIGNING_KEY", type: "secret_key" }
];

const REQUIRED = [
  { name: "ORIGIN", type: "service", service: "domacatcher-preview" },
  { name: "DNA_EXCLUDE_HEADERS", type: "plain_text", text: "x-doma-mcp-secret,cookie" }
];

// 1+2+3: carry-forward, override, secret handling.
const plan = planVersionBindings(EXISTING, REQUIRED);
assert.deepEqual(
  plan.bindings.map((b) => b.name),
  ["ORIGIN", "DNA_EXCLUDE_HEADERS", "PRE_EXISTING_PLAIN_TEXT", "KV_BINDING"],
  "explicit bindings must be the non-secret existing bindings with required overrides applied in place"
);
assert.equal(plan.bindings.find((b) => b.name === "ORIGIN").service, "domacatcher-preview",
  "required ORIGIN must override the stale service");
assert.equal(plan.bindings.find((b) => b.name === "DNA_EXCLUDE_HEADERS").text, "x-doma-mcp-secret,cookie",
  "required DNA_EXCLUDE_HEADERS must override the stale value");
assert.equal(plan.bindings.find((b) => b.name === "PRE_EXISTING_PLAIN_TEXT").text, "keep-me",
  "unrelated pre-existing bindings must be preserved verbatim");
assert.ok(plan.bindings.every((b) => !isSecretBinding(b)), "explicit metadata bindings must never contain secrets");
assert.deepEqual(plan.keepBindings, ["secret_text", "secret_key"],
  "keep_bindings must name exactly the secret types present, so Cloudflare inherits those secrets");
assert.deepEqual(plan.secretNames, ["ANALYTICS_SECRET", "DNA_API_KEY", "SIGNING_KEY"]);
assert.deepEqual(plan.preservedNames,
  ["ANALYTICS_SECRET", "DNA_API_KEY", "DNA_EXCLUDE_HEADERS", "KV_BINDING", "ORIGIN", "PRE_EXISTING_PLAIN_TEXT", "SIGNING_KEY"]);
console.log("PASS 1-3: carry-forward, required override, keep_bindings secret inheritance plan");

// 3b: no secrets present -> keep_bindings empty (nothing to inherit).
const noSecrets = planVersionBindings([{ name: "A", type: "plain_text", text: "1" }], []);
assert.deepEqual(noSecrets.keepBindings, [], "keep_bindings must be empty when the Worker has no secrets");
assert.deepEqual(noSecrets.bindings, [{ name: "A", type: "plain_text", text: "1" }]);

// 3c: brand-new Worker (404 bootstrap, no existing bindings) -> required only.
const fresh = planVersionBindings([], REQUIRED);
assert.deepEqual(fresh.bindings.map((b) => b.name), ["ORIGIN", "DNA_EXCLUDE_HEADERS"]);
assert.deepEqual(fresh.keepBindings, []);
console.log("PASS 3b-3c: empty-secret and fresh-worker plans");

// 4: required secret bindings are refused.
assert.throws(
  () => planVersionBindings([], [{ name: "DNA_API_KEY", type: "secret_text", text: "must-not-deploy" }]),
  /never upload a secret_text/,
  "a deploy script must never upload a secret binding"
);
assert.throws(
  () => planVersionBindings([], [{ name: "K", type: "secret_key" }]),
  /never upload a secret_key/
);
console.log("PASS 4: required secret bindings refused");

// 5: post-deploy drop detection by name, secrets included.
const afterDrop = [
  { name: "ORIGIN", type: "service", service: "domacatcher-preview" },
  { name: "PRE_EXISTING_PLAIN_TEXT", type: "plain_text", text: "keep-me" },
  { name: "DNA_API_KEY", type: "secret_text" }
  // KV_BINDING, DNA_EXCLUDE_HEADERS, ANALYTICS_SECRET, SIGNING_KEY dropped
];
assert.deepEqual(missingBindingNames(plan.preservedNames, afterDrop),
  ["ANALYTICS_SECRET", "DNA_EXCLUDE_HEADERS", "KV_BINDING", "SIGNING_KEY"],
  "dropped names must be reported exactly, secret names included, values never required");
assert.deepEqual(missingBindingNames(plan.preservedNames, [...EXISTING]), [],
  "identical name sets must report no drops");
assert.ok(hasBinding(EXISTING, "DNA_API_KEY", "secret_text"));
assert.ok(!hasBinding(EXISTING, "DNA_API_KEY", "plain_text"));
assert.ok(!hasBinding(EXISTING, "NOPE"));
console.log("PASS 5: missingBindingNames / hasBinding");

// 6: asset-sync derivation — inherit every type except explicitly provided.
const assetBindings = [
  { name: "ASSETS", type: "assets" },
  { name: "DB", type: "d1", database_id: "db-1" },
  { name: "SESSION_SECRET", type: "secret_text" },
  { name: "FEATURE_FLAG", type: "plain_text", text: "on" },
  { name: "CACHE", type: "kv_namespace", namespace_id: "kv-1" },
  { name: "DB_REPLICA", type: "d1", database_id: "db-2" }
];
assert.deepEqual(deriveKeepBindings(assetBindings, ["assets"]),
  ["d1", "secret_text", "plain_text", "kv_namespace"],
  "keep_bindings must be the deduped current types minus explicit ones (not a hardcoded subset)");
assert.deepEqual(deriveKeepBindings([], ["assets"]), []);
assert.deepEqual(deriveKeepBindings(null), []);
console.log("PASS 6: deriveKeepBindings");

// 7: duplicate names/types rejected.
assert.throws(() => planVersionBindings([
  { name: "A", type: "plain_text", text: "1" },
  { name: "A", type: "plain_text", text: "2" }
]), /duplicate binding name A/);
assert.throws(() => planVersionBindings([], [
  { name: "A", type: "plain_text", text: "1" },
  { name: "A", type: "plain_text", text: "2" }
]), /duplicate binding name A/);
assert.throws(() => planVersionBindings([{ name: "A" }]), /non-empty name and type/);
console.log("PASS 7: duplicate/malformed bindings rejected");

// 8: DNA_API_KEY environment guard.
assertNoDnaApiKeyInEnv({}); // absent: fine
assertNoDnaApiKeyInEnv({ DNA_API_KEY: "" }); // empty: fine (unset in practice)
assert.throws(() => assertNoDnaApiKeyInEnv({ DNA_API_KEY: "planted-value" }),
  /must exist only as a Cloudflare Worker secret_text binding/);
console.log("PASS 8: DNA_API_KEY env guard");

// Canonical secret type order is stable for metadata comparisons.
assert.deepEqual([...SECRET_BINDING_TYPES], ["secret_text", "secret_key"]);

console.log("\nCloudflare bindings planner test passed: keep_bindings derived from present secret types, required bindings override stale values, secrets never enter explicit metadata, drops detected by name.");
