import assert from 'node:assert/strict';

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

console.log(
  `PASS Cloudflare Preview runtime isolation: PR #${prText}, deployment #${deploymentDetail.number}, commit ${expectedCommit.slice(0, 12)}; ENVIRONMENT=preview only; no Worker bindings; homepage HTTP 200; MCP/D3 API paths HTTP 404. Preview: ${previewUrl}`
);
