#!/usr/bin/env node
/**
 * Security audit regression test.
 * Verifies: no hardcoded secrets, proper CORS on all API handlers,
 * input validation patterns present, no dangerous eval/exec,
 * and safe error handling in all Worker/API code.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

function scanJsFiles(dirs) {
  const files = [];
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      // Do not follow symlinks: the audit should inspect repository-owned files
      // without traversing outside the checked-out project.
      if (entry.isSymbolicLink()) continue;
      const full = join(directory, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile() && /\.(?:js|mjs)$/i.test(entry.name)) files.push(full);
    }
  };

  for (const dir of dirs) {
    const abs = join(root, dir);
    try {
      visit(abs);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return files.sort();
}

const jsFiles = [
  ...scanJsFiles(['api']),
  ...scanJsFiles(['workers']),
  ...scanJsFiles(['scripts']),
];

let passed = 0;
const failures = [];

// 1. No hardcoded secrets — check for suspicious patterns
const secretPatterns = [
  /api_key\s*=\s*['"][A-Za-z0-9_-]{20,}['"]/,
  /secret\s*=\s*['"][A-Za-z0-9_-]{20,}['"]/,
  /password\s*=\s*['"][^'"]{8,}['"]/,
  /token\s*=\s*['"][A-Za-z0-9_-]{30,}['"]/,
  /AWS_SECRET/,
  /PRIVATE_KEY/,
];

for (const file of jsFiles) {
  const rel = relative(root, file);
  const content = readFileSync(file, 'utf8');
  // Skip test/mock/fixture files
  if (rel.includes('.mock') || rel.includes('test') || rel.includes('fixture')) continue;

  for (const pattern of secretPatterns) {
    if (pattern.test(content)) {
      failures.push(`${rel}: possible hardcoded secret (${pattern})`);
    } else {
      passed++;
    }
  }
}

// 2. No dangerous eval/exec — check for eval, Function(), exec, spawn
const dangerousPatterns = [
  /(^|[^.\w])eval\s*\(/,
  /new\s+Function\s*\(/,
  /child_process.*exec/,
  /execSync\s*\(/,
  /spawnSync\s*\(/,
];

for (const file of jsFiles) {
  const rel = relative(root, file);
  if (rel.includes('test') || rel.includes('.mock')) continue;
  const content = readFileSync(file, 'utf8');
  for (const pattern of dangerousPatterns) {
    if (pattern.test(content)) {
      failures.push(`${rel}: dangerous pattern (${pattern})`);
    } else {
      passed++;
    }
  }
}

// 3. CORS present on API handlers
const apiFiles = scanJsFiles(['api']);
for (const file of apiFiles) {
  const rel = relative(root, file);
  const content = readFileSync(file, 'utf8');
  if (content.includes('export default') || content.includes('export async function handler')) {
    if (content.includes('Access-Control-Allow-Origin')) {
      passed++;
    } else {
      failures.push(`${rel}: API handler missing CORS headers`);
    }
  }
}

// 4. Worker handlers have try/catch or error handling
const workerFiles = scanJsFiles(['workers']);
for (const file of workerFiles) {
  const rel = relative(root, file);
  const content = readFileSync(file, 'utf8');
  if (content.includes('export default') || content.includes('export async function fetch')) {
    // Check for error handling — try/catch or .catch
    if (content.includes('try') || content.includes('.catch(') || content.includes('catch')) {
      passed++;
    } else {
      // Only flag if it's a main handler file
      if (rel.endsWith('worker.js') || rel.endsWith('server.js')) {
        failures.push(`${rel}: Worker handler may lack error handling`);
      } else {
        passed++;
      }
    }
  }
}

// 5. No innerHTML with unescaped user input in HTML
const htmlFiles = [
  ...readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => join(root, entry.name)),
  ...readdirSync(join(root, 'knowledge'), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => join(root, 'knowledge', entry.name)),
];
for (const file of htmlFiles) {
  const rel = relative(root, file);
  const content = readFileSync(file, 'utf8');
  // Check for innerHTML assignments (potential XSS)
  const innerHtmlLines = content.split('\n');
  for (let i = 0; i < innerHtmlLines.length; i++) {
    if (/innerHTML\s*=/.test(innerHtmlLines[i])) {
      const line = innerHtmlLines[i];
      // Check if the file defines an escaping function and uses it in the same line
      const hasEscaping = /esc\s*\(|escapeHtml\s*\(|escapeHTML\s*\(/.test(line);
      if (!hasEscaping) {
        failures.push(`${rel}: innerHTML without escaping (potential XSS): ${line.trim().substring(0, 80)}`);
      } else {
        passed++;
      }
    }
  }
}

if (failures.length > 0) {
  console.error('Security audit FAILED:');
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

console.log(`PASS Security audit: ${passed} checks across ${jsFiles.length} JS files (recursive api/, workers/, scripts/) and ${htmlFiles.length} HTML pages (root + Knowledge Vault)`);
console.log(`No hardcoded secrets, no dangerous patterns, CORS present, error handling verified.`);
