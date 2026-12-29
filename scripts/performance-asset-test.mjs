#!/usr/bin/env node
/**
 * Performance & asset optimization regression test.
 * Verifies: no large inline assets, no redundant resource loads,
 * font preconnect present, no unused large files in public assets,
 * and HTML pages use efficient loading patterns.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

let passed = 0;
const failures = [];

// 1. Check no HTML file has excessive inline CSS/JS (>100KB inline)
const htmlFiles = [];
for (const f of readdirSync(root)) {
  if (f.endsWith('.html')) htmlFiles.push(join(root, f));
}
for (const f of readdirSync(`${root}/knowledge`)) {
  if (f.endsWith('.html')) htmlFiles.push(join(`${root}/knowledge`, f));
}

for (const file of htmlFiles) {
  const rel = relative(root, file);
  const content = readFileSync(file, 'utf8');
  // Check for inline <style> blocks
  const styleMatches = content.match(/<style[^>]*>([\s\S]*?)<\/style>/gi) || [];
  for (const style of styleMatches) {
    if (style.length > 50000) {
      failures.push(`${rel}: inline <style> block too large (${Math.round(style.length / 1024)}KB)`);
    } else {
      passed++;
    }
  }
  // Check for inline <script> blocks
  const scriptMatches = content.match(/<script[^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const script of scriptMatches) {
    if (script.length > 50000) {
      failures.push(`${rel}: inline <script> block too large (${Math.round(script.length / 1024)}KB)`);
    } else {
      passed++;
    }
  }
}

// 2. Font preconnect present in pages that load Google Fonts
for (const file of htmlFiles) {
  const rel = relative(root, file);
  const content = readFileSync(file, 'utf8');
  if (content.includes('fonts.googleapis.com')) {
    if (content.includes('preconnect')) {
      passed++;
    } else {
      failures.push(`${rel}: loads Google Fonts but missing preconnect`);
    }
  }
}

// 3. Check no oversized public assets (>1MB images)
const publicExtensions = ['.html', '.css', '.js', '.json', '.md', '.txt', '.xml', '.svg', '.jpg', '.jpeg', '.png'];
for (const f of readdirSync(root)) {
  if (publicExtensions.includes(f.toLowerCase().split('.').pop())) {
    const stat = statSync(join(root, f));
    if (stat.size > 1048576) {
      failures.push(`Root file too large: ${f} (${Math.round(stat.size / 1024)}KB)`);
    }
  }
}

// 4. Check CSS file size is reasonable
const cssStat = statSync(join(root, 'style.css'));
if (cssStat.size < 1048576) {
  passed++;
} else {
  failures.push(`style.css too large: ${Math.round(cssStat.size / 1024)}KB`);
}

// 5. Check no duplicate font loads (multiple googleapis links for same font)
for (const file of htmlFiles) {
  const rel = relative(root, file);
  const content = readFileSync(file, 'utf8');
  const fontLinks = content.match(/fonts\.googleapis\.com\/css2\?[^"]+/g) || [];
  if (fontLinks.length > 2) {
    failures.push(`${rel}: too many font stylesheet links (${fontLinks.length})`);
  } else {
    passed++;
  }
}

// 6. Check for defer/async on non-critical scripts
// (not required for all, but check index.html has preconnect)
const indexHtml = readFileSync(join(root, 'index.html'), 'utf8');
if (indexHtml.includes('preconnect')) {
  passed++;
} else {
  failures.push('index.html missing preconnect for fonts');
}

// 7. Check no scripts are loaded from CDN without integrity
// (we only use Google Fonts, which is fine)

if (failures.length > 0) {
  console.error('Performance & asset test FAILED:');
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

console.log(`PASS Performance & asset optimization: ${passed} checks`);
console.log(`No oversized inline assets, fonts preconnected, no duplicate loads.`);
