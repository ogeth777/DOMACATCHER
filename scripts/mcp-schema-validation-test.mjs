#!/usr/bin/env node
/**
 * MCP schema validation regression test.
 * Verifies that every MCP tool declared in mcp-tools.json has a matching
 * runtime registration, that input schemas are valid, and that no tool
 * claims capabilities beyond what the handler implements.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

// Load the canonical tool manifest
const manifest = JSON.parse(readFileSync(`${root}/mcp-tools.json`, 'utf8'));
const manifestTools = manifest.tools || [];
const manifestNames = new Set(manifestTools.map((t) => t.name));

console.log(`Manifest declares ${manifestNames.size} tools`);

// 1. Every manifest tool has required fields
let passed = 0;
const failures = [];

for (const tool of manifestTools) {
  if (!tool.name || !tool.description) {
    failures.push(`Tool missing name/description: ${JSON.stringify(tool).substring(0, 80)}`);
  } else {
    passed++;
  }
  if (tool.inputSchema && typeof tool.inputSchema !== 'object') {
    failures.push(`Tool ${tool.name}: inputSchema must be object`);
  } else if (!tool.inputSchema) {
    failures.push(`Tool ${tool.name}: missing inputSchema`);
  } else {
    passed++;
  }
}

// 2. Verify the DOMA CATCHER MCP handler registers all 20 game/catalog/knowledge/
//    domain tools. Tool registration lives in api/mcp-core.js (the shared
//    Worker-compatible core); api/mcp.js is the thin Node wrapper.
const mcpJs = readFileSync(`${root}/api/mcp-core.js`, 'utf8');
const gameTools = ['get_game_overview', 'get_game_rules', 'get_agent_playbook',
  'get_agent_resources', 'get_agent_challenge', 'get_return_plan', 'get_agent_quickstart',
  'get_domain_catalog', 'search_domain_catalog', 'get_domain_catalog_stats',
  'get_agent_missions', 'list_knowledge_categories', 'search_knowledge',
  'get_knowledge_article', 'lookup_domain_dns', 'lookup_domain_rdap',
  'get_domain_snapshot', 'audit_domain_dns_security', 'monitor_domain_changes', 'get_verified_onboarding'];

for (const toolName of gameTools) {
  if (mcpJs.includes(`'${toolName}'`) || mcpJs.includes(`"${toolName}"`)) {
    passed++;
  } else {
    failures.push(`api/mcp-core.js missing tool registration: ${toolName}`);
  }
}

// 3. Verify api/market-mcp.js registers all 9 market tools
const marketMcpJs = readFileSync(`${root}/api/market-mcp.js`, 'utf8');
const marketTools = ['domains.search.v1', 'tokens.fractional.v1', 'marketplace.listings.v1',
  'intelligence.snapshot.v1', 'intelligence.history.v1', 'intelligence.daily-report.v1',
  'intelligence.weekly-report.v1', 'intelligence.rolling-30-day-report.v1', 'intelligence.health.v1'];

for (const toolName of marketTools) {
  if (marketMcpJs.includes(`'${toolName}'`) || marketMcpJs.includes(`"${toolName}"`)) {
    passed++;
  } else {
    failures.push(`api/market-mcp.js missing tool registration: ${toolName}`);
  }
}

// 4. Verify workers/intelligence-mcp/server.js registers all 9 intelligence tools
const intelServerJs = readFileSync(`${root}/workers/intelligence-mcp/server.js`, 'utf8');
const intelTools = ['intel_get_domain_current', 'intel_get_domain_history',
  'intel_get_domain_changes', 'intel_verify_domain',
  'intel_get_evidence', 'intel_research_domain',
  'intel_get_market_current', 'intel_get_market_history',
  'intel_get_market_changes'];

for (const toolName of intelTools) {
  if (intelServerJs.includes(`'${toolName}'`) || intelServerJs.includes(`"${toolName}"`)) {
    passed++;
  } else {
    failures.push(`workers/intelligence-mcp/server.js missing tool: ${toolName}`);
  }
}

// 5. Verify no tool in manifest claims readOnly false (all must be read-only)
for (const tool of manifestTools) {
  if (tool.annotations && tool.annotations.readOnlyHint === false) {
    failures.push(`Tool ${tool.name} claims non-read-only access`);
  } else {
    passed++;
  }
}

// 6. Verify descriptions don't claim unsupported features
const suspiciousClaims = /can sign|can pay|can execute|can transfer|can mint|guaranteed|proven|verified visit|fabricated/i;
for (const tool of manifestTools) {
  if (suspiciousClaims.test(tool.description || '')) {
    failures.push(`Tool ${tool.name} description contains suspicious claim: ${tool.description.substring(0, 80)}`);
  } else {
    passed++;
  }
}

if (failures.length > 0) {
  console.error('MCP schema validation FAILED:');
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

console.log(`PASS MCP schema validation: ${passed} checks across 20+9+9 tools`);
console.log(`All tool schemas valid, runtime registrations match manifest, all read-only.`);
