#!/usr/bin/env node
/**
 * SEO & structured-data coverage regression test.
 * Verifies every public HTML page has: title, description, canonical,
 * Open Graph tags, Twitter Card tags, and JSON-LD structured data.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

function scanHtmlFiles() {
  const files = [];
  // Root-level HTML
  for (const f of readdirSync(root)) {
    if (f.endsWith('.html')) files.push(join(root, f));
  }
  // Knowledge articles
  const knowledgeDir = join(root, 'knowledge');
  for (const f of readdirSync(knowledgeDir)) {
    if (f.endsWith('.html')) files.push(join(knowledgeDir, f));
  }
  return files.sort();
}

const htmlFiles = scanHtmlFiles();

// Checks applied to every HTML page. Declared once so the final summary
// can report the exact check count.
const checks = [
  { name: 'title',           pattern: /<title>[^<]+<\/title>/i },
  { name: 'description',     pattern: /<meta\s+name="description"\s+content="[^"]+"/i },
  { name: 'canonical',       pattern: /<link\s+rel="canonical"\s+href="[^"]+"/i },
  { name: 'og:title',        pattern: /<meta\s+property="og:title"/i },
  { name: 'og:description',  pattern: /<meta\s+property="og:description"/i },
  { name: 'og:type',         pattern: /<meta\s+property="og:type"/i },
  { name: 'og:url',          pattern: /<meta\s+property="og:url"/i },
  { name: 'twitter:card',    pattern: /<meta\s+name="twitter:card"/i },
  { name: 'twitter:title',   pattern: /<meta\s+name="twitter:title"\s+content="[^"]+"/i },
  { name: 'twitter:description', pattern: /<meta\s+name="twitter:description"\s+content="[^"]+"/i },
  { name: 'JSON-LD',         pattern: /<script\s+type="application\/ld\+json">/i },
];

let passed = 0;
const failures = [];

for (const file of htmlFiles) {
  const rel = relative(root, file);
  const content = readFileSync(file, 'utf8');
  const has = (pattern) => new RegExp(pattern, 'i').test(content);

  for (const check of checks) {
    if (!has(check.pattern)) {
      failures.push(`${rel}: missing ${check.name}`);
    } else {
      passed++;
    }
  }
}

if (failures.length > 0) {
  console.error('SEO structured-data test FAILED:');
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

console.log(`PASS SEO structured-data coverage: ${htmlFiles.length} HTML pages × ${checks.length} checks = ${passed} passed`);
console.log(`All pages have title, description, canonical, OG, Twitter card, and JSON-LD.`);
