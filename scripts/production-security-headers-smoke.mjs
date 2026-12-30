#!/usr/bin/env node
/**
 * Live Production regression test for Cloudflare transport and browser security.
 * Checks representative HTML, static JavaScript and JSON/API responses, plus
 * HTTP-to-HTTPS canonical redirects. Read-only; sends no user data.
 */
const ORIGIN = process.env.PRODUCTION_ORIGIN || 'https://www.crytoedge.xyz';
const checks = [
  { path: '/', label: 'homepage' },
  { path: '/game.js', label: 'game runtime asset' },
  { path: '/agent.json', label: 'agent discovery JSON' },
  { path: '/openapi.json', label: 'OpenAPI document' }
];
const required = [
  ['x-content-type-options', value => value === 'nosniff', 'nosniff'],
  ['referrer-policy', value => value === 'strict-origin-when-cross-origin', 'strict-origin-when-cross-origin'],
  ['permissions-policy', value => value === 'camera=(), microphone=(), geolocation=()', 'camera=(), microphone=(), geolocation=()'],
  ['strict-transport-security', value => /^max-age=31536000(?:;|$)/i.test(value || ''), 'max-age=31536000']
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
  for (const [name, validate, expected] of required) {
    const actual = response.headers.get(name);
    if (validate(actual)) passed++;
    else failures.push(`${item.label}: ${name} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
  await response.body?.cancel();
}

for (const host of ['crytoedge.xyz', 'www.crytoedge.xyz']) {
  const url = new URL('/', `http://${host}`);
  url.searchParams.set('_https_redirect_check', String(Date.now()));
  try {
    const response = await fetch(url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(15000) });
    const final = new URL(response.url);
    if (response.ok && response.redirected && final.protocol === 'https:' &&
        final.hostname === 'www.crytoedge.xyz' && final.pathname === '/') {
      passed++;
    } else {
      failures.push(`HTTP ${host}: expected redirect to https://www.crytoedge.xyz/, got ${response.status} ${response.url}`);
    }
    await response.body?.cancel();
  } catch (error) {
    failures.push(`HTTP ${host}: redirect request failed (${error.message})`);
  }
}

if (failures.length) {
  console.error('Production transport/security-header smoke test FAILED:');
  for (const failure of failures) console.error('  ✗ ' + failure);
  process.exit(1);
}
console.log(`PASS Production transport/security headers: ${passed}/18 checks across ${checks.length} public response types and 2 HTTP redirect paths.`);
