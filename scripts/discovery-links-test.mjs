// Discovery-link resolution test.
//
// Every public surface (Agent Hub, llms.txt, discovery JSON, server cards,
// skills, docs, HTML pages) advertises URLs. Each advertised path must
// resolve to either (a) a file in this repository or (b) a known dynamic
// route. Dynamic routes comprise the in-repo MCP/API handlers and the
// documented out-of-repo production Workers (see "Endpoint provenance" in
// docs/cloudflare/README.md) — those are allowlisted here and verified live
// by the production smoke tests, not by this offline test.
//
// This test exists because phantom URLs (/theme.css, /market-charts.html,
// /knowledge-articles.json, /market-data.json) shipped undetected: pages
// referenced assets that were never in the repo.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildKnowledgeIndex } from './generate-knowledge-index.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOST = 'https://www.crytoedge.xyz';

let repoFiles;
try {
  repoFiles = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
} catch {
  repoFiles = [];
}
const fileSet = new Set(repoFiles);
assert.ok(fileSet.size > 100, 'repo file list must be populated (git ls-files)');

// Dynamic routes: exact paths or prefixes (boundary-checked below).
const DYNAMIC_EXACT = new Set([
  '/api/mcp',
  '/api/market-mcp',
  '/api/intelligence-mcp',
  '/api/domain-catalog',
  '/api/knowledge-base',
  '/api/domain-intel',
  '/api/domain-security',
  '/api/market-mcp-tools',
  '/api/market-mcp-health',
  '/api/agent-challenge',
  '/api/agent-overview',
  '/api/market/summary',
  '/api/market/domains',
  '/api/market/tokens',
  '/api/market/listings',
  '/api/pulse',
  '/api/pulse-history',
  '/api/pulse-mission',
  '/api/pulse-report',
  '/api/pulse-daily-report',
  '/api/pulse-weekly-report',
  '/api/pulse-monthly-report',
  '/api/agent-signing-check'
]);
const DYNAMIC_PREFIXES = ['/api/domain-ledger']; // ledger family, staged

function isDynamic(path) {
  if (DYNAMIC_EXACT.has(path)) return true;
  return DYNAMIC_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + '/'));
}

function resolves(path) {
  if (path === '' || path === '/') return true;
  if (fileSet.has(path.slice(1))) return true;
  return isDynamic(path);
}

// Surfaces that advertise URLs to agents and browsers.
const scanFiles = repoFiles.filter((f) =>
  f.endsWith('.html') ||
  f.endsWith('.md') ||
  f.endsWith('.txt') ||
  f.endsWith('.xml') ||
  [
    'agent.json', 'agent-connect.json', 'agent-quickstart.json', 'agent-workflows.json',
    'agent-activity.json', 'mcp-tools.json', 'server.json', 'server.market.json',
    'server.intelligence.json', 'market-agent.json', 'domain-api.json',
    'openapi.json', 'openapi.yaml', 'knowledge-articles.json'
  ].includes(f) ||
  f.startsWith('.well-known/') ||
  f.startsWith('docs/cloudflare/') && f.endsWith('.json')
);

const phantom = new Map();
let checked = 0;
for (const rel of scanFiles) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) continue;
  const text = readFileSync(abs, 'utf8');
  const urls = new Set();
  for (const m of text.matchAll(/https:\/\/www\.crytoedge\.xyz([^\s"'<>\]\)`]*)/g)) urls.add(m[1]);
  for (const m of text.matchAll(/(?:href|src)="(\/[^"]*)"/g)) urls.add(m[1]);
  for (const u of urls) {
    if (u.includes('${') || u.includes('{')) continue;
    const path = u.split(/[?#]/)[0].replace(/[.,;:]+$/, '');
    if (!path || path === '/') continue;
    checked += 1;
    if (!resolves(path)) {
      if (!phantom.has(path)) phantom.set(path, new Set());
      phantom.get(path).add(rel);
    }
  }
}

if (phantom.size > 0) {
  const lines = [...phantom.entries()].sort().map(([path, srcs]) =>
    `  ${path}  <- ${[...srcs].slice(0, 4).join(', ')}${srcs.size > 4 ? ` (+${srcs.size - 4} more)` : ''}`);
  assert.fail(`Unresolved advertised URLs (${phantom.size}):\n${lines.join('\n')}`);
}
console.log(`PASS discovery links: ${checked} advertised paths across ${scanFiles.length} surfaces all resolve (repo file or known dynamic route)`);

// The Knowledge Vault index must exactly match the article files on disk.
const published = JSON.parse(readFileSync(join(ROOT, 'knowledge-articles.json'), 'utf8'));
const generated = buildKnowledgeIndex();
assert.deepEqual(published, generated, 'knowledge-articles.json must equal the generated index (run: node scripts/generate-knowledge-index.mjs)');
console.log(`PASS knowledge index: ${published.articleCount} articles match knowledge/*.html`);

console.log('\nDiscovery links test passed.');
