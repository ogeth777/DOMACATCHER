import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const requiredFiles = [
  'openapi.yaml',
  'llms.txt',
  'AGENTS.md',
  'docs/intelligence-mcp.md',
  'intelligence-ledger.html',
  'intelligence-ledger.js',
  'skills/intelligence-ledger/SKILL.md',
  'skills/domain-research/SKILL.md',
  'skills/domain-history/SKILL.md',
  'skills/domain-verification/SKILL.md',
  'skills/evidence-retrieval/SKILL.md',
  'skills/intelligence-mcp/SKILL.md'
];

for (const file of requiredFiles) {
  assert.ok(existsSync(file), `Missing expected discovery/skill file: ${file}`);
}

const openapi = readFileSync('openapi.yaml', 'utf8');
assert.ok(openapi.startsWith('openapi: 3.1.0'), 'openapi.yaml must declare OpenAPI 3.1.0');
for (const path of [
  '/api/domain-ledger/health:',
  '/api/domain-ledger/coverage:',
  '/api/domain-ledger/research:',
  '/api/domain-ledger/history:',
  '/api/domain-ledger/changes:',
  '/api/domain-ledger/evidence:',
  '/api/intelligence-mcp:'
]) {
  assert.ok(openapi.includes(path), `openapi.yaml missing path ${path}`);
}

const mcpDocs = readFileSync('docs/intelligence-mcp.md', 'utf8');
assert.ok(mcpDocs.includes('mcpServers'), 'docs/intelligence-mcp.md must include MCP client config example');
assert.ok(mcpDocs.includes('/api/intelligence-mcp'), 'docs/intelligence-mcp.md must document /api/intelligence-mcp');

console.log('Intelligence discovery & OpenAPI 3.1 validation tests passed.');
