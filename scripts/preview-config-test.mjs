// Cloudflare Preview configuration safety test.
//
// The repo-root wrangler.jsonc exists solely so Workers Builds can run
// `wrangler preview` per PR branch. It must remain impossible for a Preview
// (or an accidental `wrangler deploy`) to touch production: assets-only,
// no main, no bindings/routes/secrets anywhere, previews block present but
// empty of risk. .assetsignore must upload exactly the production public
// asset set (isPublicAsset in scripts/deploy-cloudflare-assets.mjs) and
// nothing else — verified here with git's own ignore matcher, not a
// re-implementation.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);

// --- Minimal JSONC stripper (comments outside strings), then parse. --------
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

const config = JSON.parse(stripJsonc(readFileSync(new URL('wrangler.jsonc', root), 'utf8')));
assert.equal(config.name, 'domacatcher-preview', 'Worker identity for previews');
assert.equal(config.main, undefined, 'assets-only: no main entrypoint (production runtime is never built by Wrangler)');
assert.deepEqual(Object.keys(config).sort(), ['$schema', 'assets', 'compatibility_date', 'name', 'previews'],
  'top-level keys are exactly the preview-safe set: ' + Object.keys(config).sort().join(','));
assert.equal(config.assets?.directory, '.', 'preview uploads the repo root, filtered by .assetsignore');
assert.equal(config.assets?.binding, undefined, 'assets-only Worker must not declare an ASSETS binding');
assert.ok(config.previews && typeof config.previews === 'object' && !Array.isArray(config.previews), 'previews block must exist (wrangler preview requires it)');
assert.deepEqual(Object.keys(config.previews), ['vars'], 'previews block contains only vars — no bindings, routes, services, producers, consumers, cron');
assert.deepEqual(config.previews.vars, { ENVIRONMENT: 'preview' }, 'preview vars are a harmless marker only');

// Recursive tripwire: no production-risk keys anywhere in the file.
const FORBIDDEN = new Set(['d1_databases', 'kv_namespaces', 'r2_buckets', 'queues', 'durable_objects', 'services', 'routes', 'route', 'triggers', 'crons', 'send_email', 'vectorize', 'ai', 'browser', 'hyperdrive', 'mtls_certificates', 'pages_build_output_dir']);
(function walk(value, pathName) {
  if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${pathName}[${i}]`));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assert.ok(!FORBIDDEN.has(k), `forbidden production-risk key "${k}" at ${pathName}`);
      walk(v, `${pathName}.${k}`);
    }
  }
})(config, '$');
console.log('PASS wrangler.jsonc: assets-only, previews={vars only}, no bindings/routes/secrets keys anywhere');

// --- .assetsignore empirical check with git's own matcher -------------------
// Mirror of isPublicAsset() in scripts/deploy-cloudflare-assets.mjs (keep in sync).
const ROOT_EXCLUDED = new Set(['README.md', 'AGENTS.md', 'PUBLISH-MCP.md', 'DEPLOY-CLOUDFLARE.md', 'package.json']);
function isPublicAsset(path) {
  const lower = path.toLowerCase();
  if (path === 'sitemap.xml') return false;
  if (path === 'docs/connect-ai-agents.md') return true;
  if (lower.startsWith('.well-known/')) return ['.json', '.txt', '.xml'].some((e) => lower.endsWith(e));
  if (lower.startsWith('knowledge/')) return lower.endsWith('.html');
  if (lower.startsWith('skills/')) return lower.endsWith('.md');
  if (path.includes('/') || ROOT_EXCLUDED.has(path)) return false;
  return ['.html', '.css', '.js', '.json', '.xml', '.txt', '.svg', '.jpg', '.jpeg', '.png', '.md'].some((e) => lower.endsWith(e));
}

const tracked = spawnSync('git', ['ls-tree', '-r', '--name-only', 'HEAD'], { cwd: fileURLToPath(root), encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
const publicSet = tracked.filter(isPublicAsset);
const privateSet = tracked.filter((p) => !isPublicAsset(p));
assert.ok(publicSet.includes('docs/connect-ai-agents.md'), 'the public MCP connection guide must be in the uploaded asset set');
assert.deepEqual(
  tracked.filter((p) => p.startsWith('docs/')).filter(isPublicAsset),
  ['docs/connect-ai-agents.md'],
  'Only the explicitly public MCP connection guide may be published from docs/'
);
const extraInternal = ['wrangler.jsonc', '.assetsignore', 'package-lock.json', 'node_modules/wrangler/package.json', 'dist/bundle.js', '.arena/session-notes.md', 'scripts/.mock-gates/calls.jsonl', '.git/config'];

const scratch = mkdtempSync(join(tmpdir(), 'assetsignore-check-'));
spawnSync('git', ['init', '-q', '.'], { cwd: scratch });
copyFileSync(fileURLToPath(new URL('.assetsignore', root)), join(scratch, '.gitignore'));
writeFileSync(join(scratch, 'probe.txt'), 'x');

const candidates = [...tracked, ...extraInternal];
const result = spawnSync('git', ['-C', scratch, 'check-ignore', '--no-index', '--', ...candidates], { encoding: 'utf8' });
assert.equal(result.status, 0, 'git check-ignore must run cleanly: ' + result.stderr);
const ignored = new Set(result.stdout.split('\n').filter(Boolean));

const missing = publicSet.filter((p) => ignored.has(p));
const leaks = [...privateSet, ...extraInternal].filter((p) => !ignored.has(p));
assert.deepEqual(missing, [], `public files wrongly excluded from preview upload: ${missing.slice(0, 10).join(', ')}`);
assert.deepEqual(leaks, [], `internal files wrongly INCLUDED in preview upload: ${leaks.slice(0, 10).join(', ')}`);
console.log(`PASS .assetsignore (git matcher): ${publicSet.length} public files uploaded; ${privateSet.length} tracked internal + ${extraInternal.length} generated/internal paths excluded`);

console.log('\nPreview config test passed: Preview cannot touch production bindings/secrets/routes, and uploads only the public asset set.');
process.exit(0);
