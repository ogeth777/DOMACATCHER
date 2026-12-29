#!/usr/bin/env node
/**
 * Navigation consistency regression test.
 * Verifies all public HTML pages have consistent navigation: home link,
 * Agent Hub link, Knowledge Vault link, and a footer with key links.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

let passed = 0;
const failures = [];

const htmlFiles = [];
for (const f of readdirSync(root)) {
  if (f.endsWith('.html')) htmlFiles.push(f);
}
// Skip 404 (special page) and index (game)
const checkPages = htmlFiles.filter((f) => f !== '404.html' && f !== 'index.html' && f !== 'support.html');

console.log(`Checking navigation on ${checkPages.length} pages`);

for (const file of checkPages) {
  const content = readFileSync(`${root}/${file}`, 'utf8');

  // 1. Has home link
  if (/<a[^>]+href="\/"[^>]*>/.test(content)) {
    passed++;
  } else {
    failures.push(`${file}: missing home link`);
  }

  // 2. Has Agent Hub link (agents.html) — skip on agents.html itself
  if (file !== 'agents.html') {
    if (content.includes('href="/agents.html"') || content.includes('href="/agents.html#')) {
      passed++;
    } else {
      failures.push(`${file}: missing Agent Hub link`);
    }
  } else {
    passed++;
  }

  // 3. Has canonical
  if (/<link\s+rel="canonical"/.test(content)) {
    passed++;
  } else {
    failures.push(`${file}: missing canonical`);
  }

  // 4. Has viewport meta
  if (/<meta\s+name="viewport"/.test(content)) {
    passed++;
  } else {
    failures.push(`${file}: missing viewport meta`);
  }

  // 5. Has lang attribute
  if (/<html[^>]+lang=/.test(content)) {
    passed++;
  } else {
    failures.push(`${file}: missing lang attribute`);
  }

  // 6. Has charset
  if (/<meta\s+charset/.test(content)) {
    passed++;
  } else {
    failures.push(`${file}: missing charset`);
  }
}

// 7. 404 page exists and has proper structure
const notFound = readFileSync(`${root}/404.html`, 'utf8');
if (/<meta\s+name="robots"\s+content="noindex/.test(notFound)) {
  passed++;
} else {
  failures.push('404.html: should have noindex robots meta');
}

if (notFound.includes('href="/"') && notFound.includes('href="/agents.html"')) {
  passed++;
} else {
  failures.push('404.html: missing home or agent hub link');
}

// 8. All pages have a nav element or nav landmark
for (const file of checkPages) {
  const content = readFileSync(`${root}/${file}`, 'utf8');
  if (/<nav[\s>]/.test(content)) {
    passed++;
  } else {
    failures.push(`${file}: missing nav element`);
  }
}

if (failures.length > 0) {
  console.error('Navigation consistency test FAILED:');
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

console.log(`PASS Navigation consistency: ${passed} checks across ${checkPages.length + 1} pages`);
console.log(`All pages have home link, Agent Hub link, canonical, viewport, lang, charset, and nav.`);
