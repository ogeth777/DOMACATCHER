#!/usr/bin/env node
/**
 * Live Production regression test for Cloudflare response security headers.
 * Checks representative HTML, static JavaScript and JSON/API responses.
 * This is intentionally read-only and does not send user data.
 */
const ORIGIN = process.env.PRODUCTION_ORIGIN || 'https://www.crytoedge.xyz';
const checks = [
  { path: '/', label: 'homepage' },
  { path: '/game.js', label: 'game runtime asset' },
  { path: '/agent.json', label: 'agent discovery JSON' },
  { path: '/openapi.json', label: 'OpenAPI document' }
];
const required = [
  ['x-content-type-options', 'nosniff'],
  ['referrer-policy', 'strict-origin-when-cross-origin'],
  ['permissions-policy', 'camera=(), microphone=(), geolocation=()']
];
const failures = [];
let passed = 0;
for (const item of checks) {
  const url = new URL(item.path, ORIGIN);
  url.searchParams.set('_security_header_check', String(Date.now()));
  let response;
  try {
    response = await fetch(url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(15000) });
  } catch (error) {
    failures.push(`${item.label}: request failed (${error.message})`);
    continue;
  }
  if (!response.ok) {
    failures.push(`${item.label}: HTTP ${response.status}`);
    await response.body?.cancel();
    continue;
  }
  for (const [name, expected] of required) {
    const actual = response.headers.get(name);
    if (actual === expected) passed++;
    else failures.push(`${item.label}: ${name} expected "${expected}", got ${JSON.stringify(actual)}`);
  }
  await response.body?.cancel();
}
if (failures.length) {
  console.error('Production response security-header smoke test FAILED:');
  for (const failure of failures) console.error('  ✗ ' + failure);
  process.exit(1);
}
console.log(`PASS Production response security headers: ${passed}/${checks.length * required.length} checks across ${checks.length} public response types.`);
