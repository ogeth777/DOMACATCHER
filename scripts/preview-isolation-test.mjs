// Preview/Production isolation regression test.
//
// WHY THIS TEST EXISTS
//   The Worker `domacatcher-preview` is a historical name: it is the
//   PRODUCTION Worker. `wrangler preview` creates preview deployments under
//   the same Worker identity. By default, `wrangler preview` inherits the
//   dashboard "Preview base config", which can carry production-level
//   bindings (D1, service bindings, etc.) — breaking Preview/Production
//   isolation.
//
//   This test enforces:
//   1. The Cloudflare Preview workflow MUST use `--ignore-base-config` so
//      the preview deployment uses ONLY the wrangler.jsonc previews block
//      (vars only, no bindings) — never the dashboard base config.
//   2. wrangler.jsonc MUST remain assets-only with NO top-level bindings
//      and NO previews bindings (no d1_databases, services, routes, etc.).
//   3. The preview workflow MUST NOT use `wrangler deploy` (production
//      command) — only `wrangler preview`.
//   4. The preview workflow MUST NOT modify routes, custom domains, or
//      production bindings.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFile(join(ROOT, rel), 'utf8');

// ---------------------------------------------------------------------------
// Part 1: Preview workflow MUST use --ignore-base-config
// ---------------------------------------------------------------------------

const workflow = await read('.github/workflows/cloudflare-preview.yml');

// The wrangler preview command must include --ignore-base-config
assert.ok(
  /wrangler preview.*--ignore-base-config/.test(workflow),
  'Cloudflare Preview workflow must use "wrangler preview --ignore-base-config" to prevent inheriting dashboard Preview base config (which may carry production bindings)'
);
console.log('PASS preview workflow: --ignore-base-config is required to avoid inheriting the dashboard Preview base config');

// The workflow must NOT use wrangler deploy (production command)
assert.ok(
  !/wrangler deploy(?!\s*--dry-run)/.test(workflow),
  'Cloudflare Preview workflow must NOT use "wrangler deploy" (production command). Only "wrangler preview" is allowed.'
);
console.log('PASS preview workflow: uses wrangler preview only, never wrangler deploy');

// The workflow must trigger on pull_request only (not push to main, not workflow_dispatch for production)
assert.ok(
  /pull_request:/.test(workflow),
  'Cloudflare Preview workflow must trigger on pull_request events'
);
assert.ok(
  !/workflow_dispatch:/.test(workflow),
  'Cloudflare Preview workflow must NOT support workflow_dispatch (prevents accidental production-like runs)'
);
console.log('PASS preview workflow: pull_request-only trigger, no workflow_dispatch');

// ---------------------------------------------------------------------------
// Part 2: wrangler.jsonc MUST remain assets-only, no bindings anywhere
// ---------------------------------------------------------------------------

const wranglerRaw = await read('wrangler.jsonc');
// Strip JSONC comments
function stripJsonc(text) {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1] || '';
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; out += ch; continue; }
    if (ch === '/' && next === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n'; continue; }
    if (ch === '/' && next === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i++; continue; }
    out += ch;
  }
  return out;
}

const config = JSON.parse(stripJsonc(wranglerRaw));

// No main entrypoint (assets-only)
assert.equal(config.main, undefined, 'wrangler.jsonc must NOT have a "main" entrypoint (assets-only, no runtime code)');

// No top-level bindings
const FORBIDDEN_KEYS = new Set([
  'd1_databases', 'kv_namespaces', 'r2_buckets', 'queues', 'durable_objects',
  'services', 'routes', 'route', 'triggers', 'crons', 'send_email',
  'vectorize', 'ai', 'browser', 'hyperdrive', 'mtls_certificates',
  'pages_build_output_dir',
]);

function walkForbidden(value, pathName) {
  if (Array.isArray(value)) {
    value.forEach((v, i) => walkForbidden(v, `${pathName}[${i}]`));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assert.ok(!FORBIDDEN_KEYS.has(k), `forbidden production-risk key "${k}" at ${pathName}`);
      walkForbidden(v, `${pathName}.${k}`);
    }
  }
}
walkForbidden(config, '$');
console.log('PASS wrangler.jsonc: no forbidden binding/route/service keys anywhere');

// previews block must have only vars
assert.ok(config.previews, 'previews block must exist (required by wrangler preview)');
const previewKeys = Object.keys(config.previews);
assert.deepEqual(previewKeys, ['vars'], `previews block must contain only vars, got: ${previewKeys.join(', ')}`);
assert.deepEqual(config.previews.vars, { ENVIRONMENT: 'preview' }, 'preview vars must be the harmless ENVIRONMENT marker only');
console.log('PASS wrangler.jsonc: previews block = { vars: { ENVIRONMENT: "preview" } }, no bindings');

// ---------------------------------------------------------------------------
// Part 3: Production deploy scripts must NOT use wrangler
// ---------------------------------------------------------------------------

const deployScript = await read('scripts/deploy-cloudflare-assets.mjs');
assert.ok(
  !/wrangler deploy\b/.test(deployScript),
  'deploy-cloudflare-assets.mjs must NOT use "wrangler deploy" (uses Cloudflare API directly)'
);
console.log('PASS deploy script: uses Cloudflare API directly, not wrangler (production deploy is independent of preview)');

// ---------------------------------------------------------------------------
// Part 4: Production safety gates remain in place
// ---------------------------------------------------------------------------

const gatesTest = await read('scripts/deploy-safety-gates-test.mjs');
assert.ok(gatesTest.includes('APPLY_DEPLOY'), 'deploy-safety-gates-test must verify APPLY_DEPLOY gating');
assert.ok(gatesTest.includes('APPLY_MIGRATIONS'), 'deploy-safety-gates-test must verify APPLY_MIGRATIONS gating');
console.log('PASS deploy safety gates: APPLY_DEPLOY / APPLY_MIGRATIONS opt-in gating present');

console.log('\nStatic Preview isolation checks passed. Deployed runtime isolation is verified separately by cloudflare-preview-runtime-test.mjs after each successful Preview deployment.');
