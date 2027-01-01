#!/usr/bin/env node
/**
 * OpenAPI coverage regression test.
 * Verifies that openapi.json documents all public REST API endpoints
 * referenced in the repository's HTML/JS files, and that no staged/planned
 * endpoints are presented as live in the live spec.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

// 1. Load live OpenAPI spec
const openapi = JSON.parse(readFileSync(`${root}/openapi.json`, 'utf8'));
const livePaths = new Set(Object.keys(openapi.paths || {}));

console.log(`Live OpenAPI spec: ${livePaths.size} paths`);

// 2. Extract API endpoints from HTML and JS files
const fs = await import('node:fs');
const files = [];
for (const f of fs.readdirSync(root)) {
  if (f.endsWith('.html') || f.endsWith('.js')) files.push(`${root}/${f}`);
}

const referenced = new Set();
for (const file of files) {
  const content = readFileSync(file, 'utf8');
  const matches = content.match(/\/api\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*/g) || [];
  for (const m of matches) {
    // Skip MCP endpoints (documented separately) and staged ledger endpoints
    if (m.includes('-mcp')) continue;
    if (m.includes('domain-ledger')) continue; // staged, not live
    if (m === '/api/mcp') continue; // MCP JSON-RPC endpoint, not REST
    if (m === '/api/badge/doma-catcher-crytoedge') continue; // External AllMCPs badge image, not a CrytoEdge REST endpoint
    referenced.add(m);
  }
}

// 3. Also check JS files in api/ and workers/
for (const dir of ['api', 'workers']) {
  for (const f of fs.readdirSync(`${root}/${dir}`)) {
    if (f.endsWith('.js')) {
      const content = readFileSync(`${root}/${dir}/${f}`, 'utf8');
      const matches = content.match(/\/api\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*/g) || [];
      for (const m of matches) {
        if (m.includes('-mcp')) continue;
        if (m.includes('domain-ledger')) continue;
        if (m === '/api/mcp') continue; // MCP JSON-RPC endpoint, not REST
        referenced.add(m);
      }
    }
  }
}

console.log(`Referenced public API endpoints: ${referenced.size}`);

// 4. Every referenced endpoint must be in the live OpenAPI spec
let passed = 0;
const failures = [];

for (const endpoint of referenced) {
  if (livePaths.has(endpoint)) {
    passed++;
  } else {
    failures.push(`Referenced endpoint not in OpenAPI: ${endpoint}`);
  }
}

// 5. No staged endpoints should appear in live spec
const stagedEndpoints = ['/api/domain-ledger'];
for (const endpoint of stagedEndpoints) {
  if (livePaths.has(endpoint)) {
    failures.push(`Staged endpoint ${endpoint} should not be in live OpenAPI spec`);
  } else {
    passed++;
  }
}

// 6. Verify info block is accurate
if (openapi.info.title.includes('CrytoEdge')) {
  passed++;
} else {
  failures.push(`OpenAPI title should reference CrytoEdge: ${openapi.info.title}`);
}

if (failures.length > 0) {
  console.error('OpenAPI coverage test FAILED:');
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

console.log(`PASS OpenAPI coverage: ${passed} checks — all ${referenced.size} referenced endpoints documented`);
console.log(`No staged endpoints leaked into live spec.`);
