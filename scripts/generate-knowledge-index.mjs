// Generates /knowledge-articles.json — the machine-readable Knowledge Vault
// article index advertised by knowledge.html, every knowledge/*.html page
// (<link rel="alternate">) and .well-known/ard.json.
//
// The index is derived deterministically from the article files themselves
// (sorted by id), so it can never drift from the published pages.
// Run: node scripts/generate-knowledge-index.mjs
// discovery-links-test.mjs regenerates in memory and fails on any mismatch.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOST = 'https://www.crytoedge.xyz';

export function buildKnowledgeIndex() {
  const files = readdirSync(join(ROOT, 'knowledge'))
    .filter((name) => name.endsWith('.html'))
    .sort();
  const articles = files.map((file) => {
    const html = readFileSync(join(ROOT, 'knowledge', file), 'utf8');
    const id = file.replace(/\.html$/, '');
    const rawTitle = html.match(/<title>([^<]*)<\/title>/)?.[1]?.trim() || id;
    const title = rawTitle.replace(/\s*\|\s*DOMA CATCHER Knowledge Vault\s*$/, '').trim();
    const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1]?.trim() || '';
    return {
      id,
      title,
      url: `${HOST}/knowledge/${file}`,
      description
    };
  });
  return {
    schemaVersion: '1.0.0',
    service: 'DOMA CATCHER Knowledge Vault',
    articleCount: articles.length,
    articles
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const index = buildKnowledgeIndex();
  const out = join(ROOT, 'knowledge-articles.json');
  writeFileSync(out, JSON.stringify(index, null, 2) + '\n');
  console.log(`Wrote ${out} (${index.articleCount} articles)`);
}
