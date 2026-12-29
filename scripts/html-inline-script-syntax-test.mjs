#!/usr/bin/env node
/**
 * Parse-check every inline JavaScript block in published HTML documents.
 * Does not execute scripts or access network/browser APIs.
 */
import assert from 'node:assert/strict';
import { readdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const htmlFiles = [];
for (const directory of ['', 'knowledge']) {
  const absolute = join(root, directory);
  for (const entry of readdirSync(absolute, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.html')) {
      htmlFiles.push(join(absolute, entry.name));
    }
  }
}

const temp = mkdtempSync(join(tmpdir(), 'doma-inline-js-'));
const failures = [];
let checked = 0;
try {
  for (const htmlFile of htmlFiles.sort()) {
    const source = await (await import('node:fs/promises')).readFile(htmlFile, 'utf8');
    const blocks = [...source.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script\\s*>/gi)];
    for (let index = 0; index < blocks.length; index += 1) {
      const attributes = blocks[index][1] || '';
      const code = blocks[index][2] || '';
      if (!code.trim()) continue;
      const typeMatch = attributes.match(/\\btype\\s*=\\s*["']([^"']+)["']/i);
      const type = (typeMatch?.[1] || 'text/javascript').toLowerCase();
      if (['application/ld+json', 'application/json', 'importmap', 'speculationrules'].includes(type)) continue;
      if (!['text/javascript', 'application/javascript', 'module'].includes(type)) continue;

      checked += 1;
      const extension = type === 'module' ? '.mjs' : '.js';
      const tempFile = join(temp, `inline-${checked}${extension}`);
      writeFileSync(tempFile, code, 'utf8');
      const result = spawnSync(process.execPath, ['--check', tempFile], { encoding: 'utf8' });
      if (result.status !== 0) {
        failures.push(
          `${relative(root, htmlFile)} inline script #${index + 1}: ${(result.stderr || result.stdout || 'node --check failed').trim()}`
        );
      }
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}

assert.deepEqual(failures, [], `Inline JavaScript syntax errors found:\\n${failures.join('\\n')}`);
console.log(`PASS inline HTML JavaScript syntax: ${checked} script blocks across ${htmlFiles.length} HTML pages`);
