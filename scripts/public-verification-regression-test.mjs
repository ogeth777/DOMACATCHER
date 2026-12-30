// Regression tests for public-page verification completeness and Knowledge
// Vault article-count consistency.
//
// WHY THIS TEST EXISTS
//   1. verifyPublicPages() in scripts/deploy-cloudflare-assets.mjs was once
//      truncated to homepage + style.css only (commit b65f6a5 on origin/main).
//      A regression test now ensures the full public-route matrix is always
//      present — every actually-existing public page/resource must be
//      verified, with no fabricated endpoints.
//   2. The ARD description said "fourteen" articles while the generator,
//      llms.txt and the actual knowledge/*.html files all had 18. A single
//      source-of-truth check prevents this kind of drift.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const read = (rel) => readFile(join(ROOT, rel), 'utf8');
const readJson = async (rel) => JSON.parse(await read(rel));

// ---------------------------------------------------------------------------
// Part 1: verifyPublicPages() must cover all real public routes
// ---------------------------------------------------------------------------

const deployScript = await read('scripts/deploy-cloudflare-assets.mjs');

// Extract the verifyPublicPages function body to inspect its checks array.
const fnMatch = deployScript.match(
  /async function verifyPublicPages\(\)\s*\{[\s\S]*?const checks = \[([\s\S]*?)\];/
);
assert.ok(fnMatch, 'verifyPublicPages() must define a checks array');

const checksBody = fnMatch[1];

// Extract URL strings from the checks array.
const urlMatches = checksBody.matchAll(
  /["'](https:\/\/www\.crytoedge\.xyz[^"']*)["']/g
);
const checkedUrls = [...urlMatches].map((m) => m[1]);

console.log(`verifyPublicPages checks: ${checkedUrls.length} URLs verified`);

// Minimum coverage requirements — these must ALL be present.
const requiredPaths = [
  '/',
  '/style.css',
  '/robots.txt',
  '/sitemap.xml',
  '/about.html',
  '/faq.html',
  '/daily-challenge.html',
  '/agents.html',
  '/agent-analytics.html',
  '/llms.txt',
  '/server.json',
  '/agent.json',
  '/agent-quickstart.json',
  '/agent-challenge.json',
  '/knowledge-articles.json',
  '/server.market.json',
  '/server.intelligence.json',
  '/.well-known/ard.json',
  '/.well-known/ai-catalog.json',
  '/.well-known/agentroot.json',
  '/.well-known/poppy.json',
  '/.well-known/mcp/server-card.json',
  '/.well-known/mcp/market-server-card.json',
  '/.well-known/mcp/intelligence-server-card.json',
  '/mcp-tools.json',
  '/openapi.json',
  '/market.html',
  '/market-agent.json',
  '/market-server.json',
  '/.well-known/mcp/market-server-card.json',
  '/agent-connect.json',
  '/agent-workflows.json',
  '/agent-activity.json',
  '/agent-sitemap.xml',
  '/docs/connect-ai-agents.md',
];

for (const path of requiredPaths) {
  const url = 'https://www.crytoedge.xyz' + path;
  assert.ok(
    checkedUrls.includes(url),
    `verifyPublicPages must verify ${path} — missing from checks array`
  );
}

// Every knowledge/*.html file must be verified.
const knowledgeFiles = (await import('node:fs')).readdirSync(join(ROOT, 'knowledge'))
  .filter((f) => f.endsWith('.html'));
assert.ok(knowledgeFiles.length > 0, 'knowledge directory must contain HTML articles');
for (const file of knowledgeFiles) {
  const url = `https://www.crytoedge.xyz/knowledge/${file}`;
  assert.ok(
    checkedUrls.includes(url),
    `verifyPublicPages must verify knowledge/${file} — missing from checks array`
  );
}

// Every skills/*/SKILL.md file must be verified.
const skillsDir = join(ROOT, 'skills');
const skillFiles = existsSync(skillsDir)
  ? (await import('node:fs')).readdirSync(skillsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => `skills/${d.name}/SKILL.md`)
      .filter((rel) => existsSync(join(ROOT, rel)))
  : [];
assert.ok(skillFiles.length > 0, 'skills directory must contain SKILL.md files in subdirectories');
for (const rel of skillFiles) {
  const url = `https://www.crytoedge.xyz/${rel}`;
  assert.ok(
    checkedUrls.includes(url),
    `verifyPublicPages must verify ${rel} — missing from checks array`
  );
}

// Redirect and canonical checks must exist as separate blocks.
assert.ok(
  deployScript.includes('redirect') || deployScript.includes('3xx') || deployScript.includes('apex'),
  'verifyPublicPages must include a separate redirect-verification block'
);
assert.ok(
  deployScript.includes('canonical'),
  'verifyPublicPages must include a canonical-URL verification block'
);

console.log('PASS verifyPublicPages coverage: all required public routes + redirect + canonical blocks present');

// ---------------------------------------------------------------------------
// Part 2: Knowledge Vault article-count consistency
// ---------------------------------------------------------------------------

const actualArticles = knowledgeFiles.length;

// Generator output
const indexJson = await readJson('knowledge-articles.json');
assert.equal(
  indexJson.articleCount,
  actualArticles,
  `knowledge-articles.json articleCount (${indexJson.articleCount}) must equal actual knowledge/*.html count (${actualArticles})`
);
assert.equal(
  indexJson.articles.length,
  actualArticles,
  `knowledge-articles.json articles[] length must equal actual knowledge/*.html count`
);

// llms.txt references
const llmsTxt = await read('llms.txt');
const llmsArticleRefs = [...llmsTxt.matchAll(/knowledge\/[a-z-]+\.html/g)].map((m) => m[0]);
const llmsUnique = [...new Set(llmsArticleRefs)];
assert.equal(
  llmsUnique.length,
  actualArticles,
  `llms.txt must reference all ${actualArticles} knowledge articles (found ${llmsUnique.length})`
);

// ARD description must not state a wrong count
const ard = await readJson('.well-known/ard.json');
let ardKnowledgeEntry = null;
for (const entry of ard.entries) {
  if (entry.identifier && entry.identifier.includes('knowledge-vault')) {
    ardKnowledgeEntry = entry;
    break;
  }
}
assert.ok(ardKnowledgeEntry, 'ARD must contain a knowledge-vault entry');

// The description must not contain a stale word-count that contradicts reality.
const description = ardKnowledgeEntry.description;
const wordCountMatch = description.match(/\b(twenty|eighteen|seventeen|sixteen|fifteen|fourteen|thirteen|twelve)\b/i);
if (wordCountMatch) {
  const wordToNum = {
    twenty: 20, eighteen: 18, seventeen: 17, sixteen: 16, fifteen: 15,
    fourteen: 14, thirteen: 13, twelve: 12,
  };
  const stated = wordToNum[wordCountMatch[1].toLowerCase()];
  assert.equal(
    stated,
    actualArticles,
    `ARD knowledge-vault description says "${wordCountMatch[1]}" (${stated}) but there are ${actualArticles} articles`
  );
}

console.log(`PASS Knowledge Vault count: ${actualArticles} articles consistent across generator, llms.txt, and ARD`);

// ---------------------------------------------------------------------------
// Part 3: No fabricated endpoints in verifyPublicPages
// ---------------------------------------------------------------------------

// Every URL in the checks array must correspond to a real file in the repo
// or a documented dynamic route (out-of-repo production Worker).
const repoFiles = (await import('node:child_process')).execSync(
  'git ls-files', { cwd: ROOT, encoding: 'utf8' }
).split('\n').filter(Boolean);
const fileSet = new Set(repoFiles);

// Documented out-of-repo production endpoints (allowlisted in discovery-links-test).
const DYNAMIC_EXACT = new Set([
  '/api/mcp', '/api/market-mcp', '/api/intelligence-mcp',
  '/api/domain-catalog', '/api/knowledge-base', '/api/domain-intel',
  '/api/domain-security', '/api/market-mcp-tools', '/api/market-mcp-health',
  '/api/agent-challenge', '/api/agent-overview',
  '/api/market/summary', '/api/market/domains', '/api/market/tokens', '/api/market/listings',
  '/api/pulse', '/api/pulse-history', '/api/pulse-mission', '/api/pulse-report',
  '/api/pulse-daily-report', '/api/pulse-weekly-report', '/api/pulse-monthly-report',
]);

for (const url of checkedUrls) {
  const path = url.replace('https://www.crytoedge.xyz', '');
  if (DYNAMIC_EXACT.has(path)) continue; // documented production endpoint

  // Must be a real tracked file (homepage "/" maps to index.html)
  const mappedPath = path === '/' ? 'index.html' : path.replace(/^\//, '');
  assert.ok(
    fileSet.has(mappedPath) || fileSet.has(path.replace(/^\//, '')),
    `verifyPublicPages checks "${path}" which is neither a repo file nor a documented dynamic route`
  );
}

console.log('PASS verifyPublicPages: no fabricated endpoints — all checks map to real repo files or documented dynamic routes');

console.log('\nPublic verification regression tests passed.');
