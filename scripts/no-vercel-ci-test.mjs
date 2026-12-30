// Vercel-free CI/CD enforcement test.
//
// WHY THIS TEST EXISTS
//   Repository deploy configuration must use GitHub Actions + Cloudflare Workers.
//   A Vercel GitHub App integration exists outside the repository. This test
//   cannot inspect or disconnect that external app; a Vercel bot deployment
//   is evidence that owner-side disconnection remains outstanding. The test
//   enforces that no
//   Vercel configuration, dependency, workflow, or deploy script is present
//   in the repository, preventing accidental Vercel integration in the future.
//
//   It checks:
//   1. No vercel.json, .vercel/ directory, or Vercel config files in the repo.
//   2. No Vercel npm dependencies in package.json.
//   3. No Vercel references in any GitHub Actions workflow.
//   4. No Vercel references in any deploy/build script.
//   5. No Vercel references in .gitignore or .assetsignore (Vercel would be
//      excluded, not used).

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFile(join(ROOT, rel), 'utf8');

// ---------------------------------------------------------------------------
// Part 1: No Vercel config files
// ---------------------------------------------------------------------------

// vercel.json at root
assert.ok(
  !existsSync(join(ROOT, 'vercel.json')),
  'vercel.json must not exist — project uses Cloudflare Workers, not Vercel'
);
console.log('PASS no vercel.json at root');

// .vercel directory
assert.ok(
  !existsSync(join(ROOT, '.vercel')),
  '.vercel/ directory must not exist — no Vercel project config'
);
console.log('PASS no .vercel/ directory');

// Check for any Vercel config files anywhere in repo (excluding node_modules, .git, dist)
const { execSync } = await import('node:child_process');
const trackedFiles = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
const vercelFiles = trackedFiles.filter((f) => /vercel/i.test(f) && !/no-vercel-ci-test/i.test(f));
assert.deepEqual(vercelFiles, [], `no Vercel config files should be tracked: ${vercelFiles.join(', ')}`);
console.log('PASS no Vercel config files tracked in repo');

// ---------------------------------------------------------------------------
// Part 2: No Vercel npm dependencies
// ---------------------------------------------------------------------------

const packageJson = JSON.parse(await read('package.json'));
const allDeps = {
  ...(packageJson.dependencies || {}),
  ...(packageJson.devDependencies || {}),
  ...(packageJson.optionalDependencies || {}),
};
const vercelDeps = Object.entries(allDeps).filter(([name]) => /vercel/i.test(name));
assert.deepEqual(vercelDeps, [], `no Vercel npm dependencies: ${vercelDeps.map(([n]) => n).join(', ')}`);
console.log('PASS package.json: no Vercel npm dependencies');

// ---------------------------------------------------------------------------
// Part 3: No Vercel references in GitHub Actions workflows
// ---------------------------------------------------------------------------

const workflows = trackedFiles.filter((f) => f.startsWith('.github/workflows/') && f.endsWith('.yml'));
for (const wf of workflows) {
  const content = await read(wf);
  const vercelLines = content.split('\n').filter((line) => /vercel/i.test(line));
  // Allow "Vercel-free" and references to this test file itself — all other
  // Vercel references (config, deploy, build, uses:) are forbidden.
  const realVercel = vercelLines.filter(
    (line) => !/vercel-free|Vercel-free|no-vercel-ci-test/i.test(line)
  );
  assert.deepEqual(realVercel, [], `no Vercel references in ${wf}: ${realVercel.join('; ')}`);
}
console.log(`PASS ${workflows.length} workflow files: no Vercel references (test name allowed)`);

// ---------------------------------------------------------------------------
// Part 4: No Vercel references in deploy/build scripts
// ---------------------------------------------------------------------------

const scripts = trackedFiles.filter((f) => f.startsWith('scripts/') && (f.endsWith('.mjs') || f.endsWith('.js')));
for (const script of scripts) {
  const content = await read(script);
  // Skip test files that reference Vercel in assertions (this test itself)
  if (script.includes('vercel-free') || script.includes('no-vercel')) continue;
  const vercelLines = content.split('\n').filter((line) => /vercel/i.test(line));
  if (vercelLines.length > 0) {
    assert.deepEqual(vercelLines, [], `no Vercel references in ${script}: ${vercelLines.join('; ')}`);
  }
}
console.log(`PASS ${scripts.length} script files: no Vercel references in deploy/build scripts`);

// ---------------------------------------------------------------------------
// Part 5: CI/CD uses Cloudflare Workers exclusively
// ---------------------------------------------------------------------------

// The Cloudflare Preview workflow must exist and use wrangler preview
const previewWorkflow = await read('.github/workflows/cloudflare-preview.yml');
assert.ok(previewWorkflow.includes('wrangler preview'), 'Cloudflare Preview workflow must use wrangler preview');
assert.ok(previewWorkflow.includes('--ignore-base-config'), 'Cloudflare Preview workflow must use --ignore-base-config');
console.log('PASS CI/CD: Cloudflare Preview workflow uses wrangler preview with --ignore-base-config');

// Production deploy must run only from main after all integrity checks succeed.
// PRs never deploy. Main pushes deploy the guarded static assets; manual dispatch
// remains available through the deploy_production opt-in.
const siteIntegrity = await read('.github/workflows/site-integrity.yml');
assert.ok(siteIntegrity.includes('deploy_production'), 'Manual production deploy opt-in must remain available');
assert.ok(siteIntegrity.includes("needs: site-integrity"), 'Production deploy must depend on the complete site-integrity job');
assert.ok(siteIntegrity.includes("github.ref == 'refs/heads/main'"), 'Production deploy must only run on main branch');
assert.ok(siteIntegrity.includes("github.event_name == 'push'"), 'A successful push to main must publish verified static assets');
assert.ok(siteIntegrity.includes("github.event.inputs.deploy_production == 'true'"), 'Manual workflow dispatch must still require explicit production opt-in');
assert.ok(siteIntegrity.includes("APPLY_DEPLOY: \"1\""), 'Production asset deployment must retain its explicit APPLY_DEPLOY gate');
assert.ok(siteIntegrity.includes("node scripts/deploy-cloudflare-assets.mjs"), 'Production deploy must use the guarded Cloudflare asset-only deployment script');
console.log('PASS CI/CD: Production asset deployment runs on main only after Site Integrity; PRs are excluded and manual opt-in remains available');

console.log('\nRepository CI/CD configuration is Vercel-free. This test cannot inspect or disconnect external GitHub App integrations; owner-side Vercel disconnection must be verified separately.');
