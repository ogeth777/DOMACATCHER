#!/usr/bin/env node
/**
 * Mobile responsive & accessibility regression test.
 * Verifies CSS has proper media queries, responsive breakpoints,
 * touch-friendly targets, and accessibility features.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

const css = readFileSync(`${root}/style.css`, 'utf8');

let passed = 0;
const failures = [];

// 1. Has responsive media queries
const mediaQueries = css.match(/@media[^{]+/g) || [];
const hasMobile = mediaQueries.some((m) => /max-width:\s*\d+/.test(m));
if (hasMobile) {
  passed++;
} else {
  failures.push('No mobile responsive media queries found');
}

// 2. Has viewport-related breakpoints
const breakpoints = [
  { name: 'phone', pattern: /max-width:\s*(480|500|520|560|600)\s*px/ },
  { name: 'tablet', pattern: /max-width:\s*(768|820|860|900)\s*px/ },
];
for (const bp of breakpoints) {
  if (bp.pattern.test(css)) {
    passed++;
  } else {
    failures.push(`Missing ${bp.name} breakpoint in CSS`);
  }
}

// 3. Has touch-action for canvas/game
if (css.includes('touch-action')) {
  passed++;
} else {
  failures.push('Missing touch-action for touch device support');
}

// 4. Has reduced-motion support
if (css.includes('prefers-reduced-motion')) {
  passed++;
} else {
  failures.push('Missing prefers-reduced-motion support');
}

// 5. Has safe-area-inset support (notch handling)
if (css.includes('safe-area-inset')) {
  passed++;
} else {
  failures.push('Missing safe-area-inset (notch) support');
}

// 6. Has focus-visible styles
if (css.includes('focus-visible')) {
  passed++;
} else {
  failures.push('Missing focus-visible styles for keyboard navigation');
}

// 7. Check HTML pages have viewport meta
const htmlFiles = readdirSync(root).filter((f) => f.endsWith('.html'));
const knowledgeHtml = readdirSync(`${root}/knowledge`).filter((f) => f.endsWith('.html'));
let missingViewport = [];
for (const f of [...htmlFiles, ...knowledgeHtml]) {
  const dir = knowledgeHtml.includes(f) ? `${root}/knowledge/` : root;
  const content = readFileSync(`${dir}${f}`, 'utf8');
  if (!/<meta\s+name="viewport"/.test(content)) {
    missingViewport.push(f);
  }
}
if (missingViewport.length === 0) {
  passed++;
} else {
  failures.push(`HTML pages missing viewport meta: ${missingViewport.join(', ')}`);
}

// 8. Has scrollbar styling for dark theme
if (css.includes('scrollbar') || css.includes('scrollbar-color')) {
  passed++;
} else {
  failures.push('Missing scrollbar styling');
}

// 9. Has text selection styling
if (css.includes('::selection')) {
  passed++;
} else {
  failures.push('Missing text selection styling');
}

// 10. Has smooth scroll behavior
if (css.includes('scroll-behavior')) {
  passed++;
} else {
  failures.push('Missing smooth scroll behavior');
}

// 11. Check for large touch targets (min sizes)
const hasMinTouch = /min-height:\s*(44|48|52|56)\s*px/.test(css);
if (hasMinTouch) {
  passed++;
} else {
  failures.push('No touch-friendly minimum sizes (44px+) found');
}

if (failures.length > 0) {
  console.error('Mobile responsive test FAILED:');
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

console.log(`PASS Mobile responsive & accessibility: ${passed} checks`);
console.log(`Responsive breakpoints, touch targets, reduced-motion, safe-area, focus states all verified.`);
