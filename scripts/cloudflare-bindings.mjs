// Shared Cloudflare Workers version-upload binding planner.
//
// Why this exists (the `keep_bindings` / secret-preservation contract):
//
//   A Worker *version* upload (POST /workers/scripts/{name}/versions) carries
//   its bindings in the multipart "metadata" part. The new version gets
//   exactly the bindings listed there PLUS the binding *types* named in
//   `keep_bindings`, which are inherited from the previous upload
//   (https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/versions/methods/create/).
//
//   Secret bindings (`secret_text` / `secret_key`) are the trap:
//   - Their values are never returned by the API (only name + type), so a
//     deploy script cannot list them explicitly with their values.
//   - Omitting `keep_bindings: ["secret_text"]` therefore DROPS every secret
//     from the new version (Wrangler sends keep_bindings ["secret_text",
//     "secret_key"] for exactly this reason).
//   - Listing a `secret_text` binding without a value is equally wrong.
//
//   The correct pattern, used by every deploy script in this repo:
//   1. Carry forward all pre-existing *non-secret* bindings explicitly.
//   2. Let *required* bindings override a stale same-name binding (never
//      silently keep a wrong ORIGIN service or a wrong exclusion value).
//   3. Set metadata.keep_bindings to the secret binding *types* actually
//      present on the existing Worker, so Cloudflare inherits those secrets.
//   4. After deployment, verify by binding NAME (values are never read or
//      printed) that nothing — secret or otherwise — was dropped.
//
// This module is pure (no I/O, no process.env) so the contract can be unit
// tested directly; the deploy scripts are integration-tested against mock
// Cloudflare APIs that capture the actual FormData metadata.

export const SECRET_BINDING_TYPES = Object.freeze(["secret_text", "secret_key"]);

export function isSecretBinding(binding) {
  return SECRET_BINDING_TYPES.includes(binding?.type);
}

function assertBindingShape(binding, label) {
  if (!binding || typeof binding !== "object" ||
      typeof binding.name !== "string" || binding.name === "" ||
      typeof binding.type !== "string" || binding.type === "") {
    throw new Error(label + ": every binding must have a non-empty name and type, got " + JSON.stringify(binding));
  }
}

// Plan the bindings + keep_bindings for a version upload.
//
// existingBindings: bindings currently on the Worker (from the Settings or
//   Version API; secret entries carry name/type only).
// requiredBindings: bindings this deploy must enforce. A required binding
//   REPLACES a pre-existing non-secret binding of the same name (stale values
//   must never win over the deploy's required configuration). Required
//   bindings must never be secret types — secrets are inherited via
//   keep_bindings, never uploaded by a deploy script.
//
// Returns {
//   bindings,            // explicit metadata.bindings (never contains secrets)
//   keepBindings,        // secret types present, in canonical order
//   preservedNames,      // every pre-existing binding name (incl. secrets), sorted
//   preservedNonSecretNames,
//   secretNames,         // pre-existing secret binding names, sorted
// }
export function planVersionBindings(existingBindings, requiredBindings = []) {
  const existing = Array.isArray(existingBindings) ? existingBindings : [];
  const required = Array.isArray(requiredBindings) ? requiredBindings : [];

  const existingNames = new Set();
  for (const binding of existing) {
    assertBindingShape(binding, "existingBindings");
    if (existingNames.has(binding.name)) {
      throw new Error("existingBindings: duplicate binding name " + binding.name);
    }
    existingNames.add(binding.name);
  }
  const requiredNames = new Set();
  for (const binding of required) {
    assertBindingShape(binding, "requiredBindings");
    if (isSecretBinding(binding)) {
      throw new Error("requiredBindings: deploy scripts must never upload a " + binding.type +
        " binding (" + binding.name + "); secrets are inherited via keep_bindings");
    }
    if (requiredNames.has(binding.name)) {
      throw new Error("requiredBindings: duplicate binding name " + binding.name);
    }
    requiredNames.add(binding.name);
  }

  // Carry forward pre-existing non-secret bindings; required ones override.
  const bindings = existing.filter((b) => !isSecretBinding(b)).map((b) => ({ ...b }));
  const indexByName = new Map(bindings.map((b, i) => [b.name, i]));
  for (const req of required) {
    if (indexByName.has(req.name)) {
      bindings[indexByName.get(req.name)] = { ...req };
    } else {
      indexByName.set(req.name, bindings.length);
      bindings.push({ ...req });
    }
  }

  const keepBindings = SECRET_BINDING_TYPES.filter((type) =>
    existing.some((b) => b.type === type));

  return {
    bindings,
    keepBindings,
    preservedNames: [...existingNames].sort(),
    preservedNonSecretNames: existing.filter((b) => !isSecretBinding(b)).map((b) => b.name).sort(),
    secretNames: existing.filter(isSecretBinding).map((b) => b.name).sort()
  };
}

// Derive keep_bindings (binding *types* to inherit from the previous upload)
// from a binding list, excluding types the caller provides explicitly
// (e.g. "assets" for the asset-sync deploy, which uploads a fresh assets
// binding with a new JWT). Order follows first appearance, deduped.
export function deriveKeepBindings(existingBindings, excludeTypes = []) {
  const excluded = new Set(excludeTypes);
  const types = [];
  for (const binding of Array.isArray(existingBindings) ? existingBindings : []) {
    if (binding?.type && !excluded.has(binding.type) && !types.includes(binding.type)) {
      types.push(binding.type);
    }
  }
  return types;
}

// Names from `beforeNames` that are absent from `afterBindings`.
// Comparison is by name only; secret values are never involved.
export function missingBindingNames(beforeNames, afterBindings) {
  const after = new Set((Array.isArray(afterBindings) ? afterBindings : []).map((b) => b?.name));
  return [...beforeNames].filter((name) => !after.has(name)).sort();
}

export function findBinding(bindings, name) {
  return (Array.isArray(bindings) ? bindings : []).find((b) => b?.name === name) || null;
}

export function hasBinding(bindings, name, type) {
  const found = findBinding(bindings, name);
  return type ? found?.type === type : found !== null;
}

// Guard shared by the D3 DNA deploy scripts: the DNA API key is a Cloudflare
// Worker *secret* (set via the Secrets API / dashboard). It must never be
// passed to a deploy script through the environment, arguments or logs —
// the scripts only ever check for the secret binding's *presence by name*.
// Passing it in the environment is refused loudly instead of being silently
// ignored (which previously gave a false sense that the key was wired up).
export function assertNoDnaApiKeyInEnv(env = process.env) {
  if (env && typeof env.DNA_API_KEY === "string" && env.DNA_API_KEY !== "") {
    throw new Error("Refusing to run: DNA_API_KEY is set in the environment. " +
      "The D3 API key must exist only as a Cloudflare Worker secret_text binding " +
      "(set it via the Cloudflare dashboard or Secrets API, never through a deploy " +
      "script's environment, argv or logs). Unset DNA_API_KEY and re-run.");
  }
}


// Cloudflare Workers API uses "text" for plain_text bindings in Settings
// responses and Version Upload metadata. "value" is accepted only as a
// compatibility fallback for older local fixtures.
export function plainTextBindingValue(binding) {
  const value = binding?.text ?? binding?.value;
  return typeof value === "string" ? value : null;
}
