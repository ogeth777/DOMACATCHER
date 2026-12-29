import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const required = (name) => {
  const value = process.env[name];
  assert.ok(value && value.trim(), `Missing required environment variable: ${name}`);
  return value.trim();
};

const accountId = required('CF_ACCOUNT_ID');
const apiToken = required('CF_API_TOKEN');
const workerName = required('CF_PREVIEW_WORKER');
const branch = required('CF_PREVIEW_BRANCH');
const pullRequestNumber = required('CF_PREVIEW_PR_NUMBER');
const expectedCommit = required('CF_PREVIEW_COMMIT_SHA');

const apiBase = 'https://api.cloudflare.com/client/v4';
const api = async (path) => {
  const response = await fetch(apiBase + path, {
    headers: {
      Authorization: `Bearer ${apiToken}`,
      Accept: 'application/json'
    }
  });
  const body = await response.text();
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    throw new Error(`Cloudflare API returned non-JSON for ${path} (HTTP ${response.status})`);
  }
  assert.equal(response.ok, true, `Cloudflare API HTTP ${response.status}: ${JSON.stringify(payload.errors || [])}`);
  assert.equal(payload.success, true, `Cloudflare API request failed: ${JSON.stringify(payload.errors || [])}`);
  return payload.result;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const base = `/accounts/${encodeURIComponent(accountId)}/workers/workers/${encodeURIComponent(workerName)}`;
const prText = String(pullRequestNumber);

let preview;
let deployment;
let deploymentDetail;
let lastSeen = [];
for (let attempt = 1; attempt <= 8; attempt += 1) {
  const previews = await api(`${base}/previews?per_page=100`);
  preview = previews.find((item) => item.name === branch);
  if (preview) {
    const deployments = await api(
      `${base}/previews/${encodeURIComponent(preview.id)}/deployments?per_page=100`
    );
    lastSeen = deployments.slice(0, 5).map((item) => ({
      commit: item.annotations?.['workers/commit_sha'],
      pr: item.annotations?.['workers/pull_request_number'],
      id: item.id
    }));
    deployment = deployments.find((item) =>
      item.annotations?.['workers/pull_request_number'] === prText &&
      item.annotations?.['workers/commit_sha'] === expectedCommit
    );
    if (deployment) {
      deploymentDetail = await api(
        `${base}/previews/${encodeURIComponent(preview.id)}/deployments/${encodeURIComponent(deployment.id)}`
      );
      break;
    }
  }
  await sleep(1500);
}

assert.ok(preview, `Cloudflare Preview not found for branch "${branch}"`);
assert.ok(
  deployment,
  `No deployed Preview matches PR #${prText} and event commit ${expectedCommit}. Recent deployments: ${JSON.stringify(lastSeen)}`
);
assert.equal(deploymentDetail.annotations?.['workers/pull_request_number'], prText);
assert.equal(deploymentDetail.annotations?.['workers/commit_sha'], expectedCommit);
assert.equal(deploymentDetail.main_module, 'no-op-worker.js', 'Preview must remain an assets-only no-op Worker');
assert.deepEqual(
  Object.keys(deploymentDetail.env || {}).sort(),
  ['ENVIRONMENT'],
  'Preview runtime must expose only the harmless ENVIRONMENT variable'
);
assert.equal(
  deploymentDetail.env?.ENVIRONMENT?.text,
  'preview',
  'Preview ENVIRONMENT marker must be exactly "preview"'
);
assert.ok(
  !Array.isArray(deploymentDetail.bindings) || deploymentDetail.bindings.length === 0,
  'Preview deployment must not declare Worker bindings'
);
assert.ok(deploymentDetail.assets?.config, 'Preview must use static asset serving');
assert.equal(
  deploymentDetail.assets.config.run_worker_first,
  false,
  'Preview static assets must not be routed through a Production Worker first'
);

const previewUrl = deploymentDetail.urls?.[0] || preview.urls?.[0];
assert.ok(previewUrl, 'Cloudflare did not return a Preview URL');
const parsedPreviewUrl = new URL(previewUrl);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `preview_url=${previewUrl}\n`);
assert.equal(parsedPreviewUrl.protocol, 'https:');
assert.ok(
  parsedPreviewUrl.hostname.endsWith('.workers.dev'),
  'Preview URL must use an isolated workers.dev hostname'
);
assert.ok(
  parsedPreviewUrl.hostname.includes(workerName),
  'Preview URL must identify the dedicated Preview Worker'
);
assert.ok(
  !parsedPreviewUrl.hostname.endsWith('crytoedge.xyz'),
  'Preview URL must not use a Production custom domain'
);

const homepageResponse = await fetch(new URL('/', parsedPreviewUrl), { redirect: 'manual' });
assert.equal(homepageResponse.status, 200, 'Preview homepage must return HTTP 200');
const homepage = await homepageResponse.text();
assert.ok(homepage.toLowerCase().includes('<html'), 'Preview homepage must return HTML');

for (const path of ['/api/mcp', '/api/market-mcp', '/api/intelligence-mcp']) {
  const response = await fetch(new URL(path, parsedPreviewUrl), { redirect: 'manual' });
  assert.equal(
    response.status,
    404,
    `Preview path ${path} must be unavailable (HTTP 404), not routed to Production (received ${response.status})`
  );
}

// Verify every published HTML page and the core agent/game discovery assets,
// not just the homepage. This catches partial asset uploads and broken paths.
const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const rootHtml = readdirSync(repoRoot, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
  .map((entry) => '/' + entry.name);
const knowledgeHtml = readdirSync(join(repoRoot, 'knowledge'), { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
  .map((entry) => '/knowledge/' + entry.name);
const skillFiles = [];
const collectSkillFiles = (directory, prefix = '/skills') => {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = join(directory, entry.name);
    const route = prefix + '/' + entry.name;
    if (entry.isDirectory()) collectSkillFiles(absolute, route);
    else if (entry.isFile() && entry.name.endsWith('.md')) skillFiles.push(route);
  }
};
collectSkillFiles(join(repoRoot, 'skills'));

const publicRoutes = [...new Set([
  ...rootHtml,
  ...knowledgeHtml,
  ...skillFiles,
  '/style.css',
  '/game.js',
  '/llms.txt',
  '/agent.json',
  '/agent-quickstart.json',
  '/agent-challenge.json',
  '/agent-workflows.json',
  '/openapi.json',
  '/robots.txt',
  '/.well-known/agentroot.json',
  '/.well-known/ai-catalog.json',
  '/.well-known/ard.json',
  '/.well-known/poppy.json',
  '/.well-known/mcp/server-card.json',
  '/.well-known/mcp/market-server-card.json',
  '/.well-known/mcp/intelligence-server-card.json',
  '/docs/connect-ai-agents.md'
])];

const failures = [];
let cursor = 0;
const workerCount = Math.min(10, publicRoutes.length);
const workers = Array.from({ length: workerCount }, async () => {
  while (cursor < publicRoutes.length) {
    const route = publicRoutes[cursor++];
    try {
      const response = await fetch(new URL(route, parsedPreviewUrl), {
        redirect: 'follow',
        signal: AbortSignal.timeout(12000)
      });
      const finalUrl = new URL(response.url);
      if (!finalUrl.hostname.endsWith('.workers.dev') || !finalUrl.hostname.includes(workerName)) {
        failures.push(`${route}: redirect escaped the isolated Preview Worker to ${finalUrl.hostname}`);
        continue;
      }
      if (response.status !== 200) {
        failures.push(`${route}: expected final HTTP 200, received ${response.status} (final URL: ${response.url})`);
        continue;
      }
      const body = await response.text();
      if (body.length === 0) failures.push(`${route}: empty response body`);
      if (route.endsWith('.html') && !/text\/html/i.test(response.headers.get('content-type') || '')) {
        failures.push(`${route}: expected text/html, received ${response.headers.get('content-type') || 'missing Content-Type'}`);
      }
    } catch (error) {
      failures.push(`${route}: ${error.message || error}`);
    }
  }
});
await Promise.all(workers);
assert.deepEqual(
  failures,
  [],
  `Preview public-asset smoke test failed (checked ${publicRoutes.length} routes): ${failures.join('; ')}`
);

// The preview must not leak repository tooling or private configuration files.
for (const path of ['/package.json', '/wrangler.jsonc', '/.assetsignore', '/scripts/site-integrity-test.mjs', '/docs/cloudflare/README.md', '/.git/config']) {
  const response = await fetch(new URL(path, parsedPreviewUrl), { redirect: 'manual' });
  assert.equal(response.status, 404, `Internal repository path ${path} must not be published`);
}

console.log(
  `PASS Cloudflare Preview runtime isolation: PR #${prText}, deployment #${deploymentDetail.number}, commit ${expectedCommit.slice(0, 12)}; ENVIRONMENT=preview only; no Worker bindings; homepage HTTP 200; public pages/assets ${publicRoutes.length} verified; MCP/D3 API and internal repository paths HTTP 404. Preview: ${previewUrl}`
);
