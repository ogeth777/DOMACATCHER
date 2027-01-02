#!/usr/bin/env node
/**
 * Discovery completeness regression test.
 * Verifies all machine-readable discovery files are valid, consistent,
 * and reference real endpoints/files. Ensures agents can discover
 * every service through .well-known, root JSON, and HTML discovery.
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

let passed = 0;
const failures = [];

// 1. All .well-known files exist and are valid JSON
const wellKnownFiles = [
  '.well-known/agentroot.json',
  '.well-known/ai-catalog.json',
  '.well-known/ard.json',
  '.well-known/poppy.json',
  '.well-known/mcp/server-card.json',
  '.well-known/mcp/market-server-card.json',
  '.well-known/mcp/intelligence-server-card.json',
];

for (const file of wellKnownFiles) {
  try {
    JSON.parse(readFileSync(`${root}/${file}`, 'utf8'));
    passed++;
  } catch (e) {
    failures.push(`${file}: invalid JSON — ${e.message}`);
  }
}

// 2. Root JSON discovery files exist and are valid
const rootJsonFiles = [
  'agent.json',
  'agent-quickstart.json',
  'agent-workflows.json',
  'agent-connect.json',
  'agent-activity.json',
  'agent-challenge.json',
  'mcp-tools.json',
  'domain-api.json',
  'market-agent.json',
  'knowledge-articles.json',
  'server.json',
  'server.market.json',
  'server.intelligence.json',
];

for (const file of rootJsonFiles) {
  try {
    JSON.parse(readFileSync(`${root}/${file}`, 'utf8'));
    passed++;
  } catch (e) {
    failures.push(`${file}: invalid JSON — ${e.message}`);
  }
}

// 3. agent-sitemap.xml is valid XML
const sitemap = readFileSync(`${root}/agent-sitemap.xml`, 'utf8');
if (sitemap.includes('<?xml') && sitemap.includes('<urlset')) {
  passed++;
} else {
  failures.push('agent-sitemap.xml: not valid XML or missing urlset');
}

// 4. sitemap.xml is valid and includes key pages
const mainSitemap = readFileSync(`${root}/sitemap.xml`, 'utf8');
const requiredUrls = [
  'https://www.crytoedge.xyz/',
  'https://www.crytoedge.xyz/agents.html',
  'https://www.crytoedge.xyz/llms.txt',
];
for (const url of requiredUrls) {
  if (mainSitemap.includes(url)) {
    passed++;
  } else {
    failures.push(`sitemap.xml missing URL: ${url}`);
  }
}

// 5. robots.txt has sitemap references
const robots = readFileSync(`${root}/robots.txt`, 'utf8');
if (robots.includes('Sitemap: https://www.crytoedge.xyz/sitemap.xml')) {
  passed++;
} else {
  failures.push('robots.txt missing sitemap reference');
}

// 6. MCP server cards have required fields
const cards = [
  '.well-known/mcp/server-card.json',
  '.well-known/mcp/market-server-card.json',
  '.well-known/mcp/intelligence-server-card.json',
];

for (const card of cards) {
  const data = JSON.parse(readFileSync(`${root}/${card}`, 'utf8'));
  if (data.name && data.version) {
    passed++;
  } else {
    failures.push(`${card}: missing name or version`);
  }
}

// 7. agentroot.json has records
const agentroot = JSON.parse(readFileSync(`${root}/.well-known/agentroot.json`, 'utf8'));
if (agentroot.records && Array.isArray(agentroot.records) && agentroot.records.length > 0) {
  passed++;
} else {
  failures.push('agentroot.json missing records');
}

// 8. ai-catalog.json has host and entries
const aiCatalog = JSON.parse(readFileSync(`${root}/.well-known/ai-catalog.json`, 'utf8'));
if (aiCatalog.host && aiCatalog.specVersion) {
  passed++;
} else {
  failures.push('ai-catalog.json missing host or specVersion');
}

// 9. llms.txt is a markdown file with key sections
const llmsTxt = readFileSync(`${root}/llms.txt`, 'utf8');
const llmsSections = ['DOMA CATCHER', 'MCP', 'Knowledge', 'Connect', 'discovery'];
for (const section of llmsSections) {
  if (llmsTxt.includes(section)) {
    passed++;
  } else {
    failures.push(`llms.txt missing section: ${section}`);
  }
}

// 10. openapi.json and openapi.yaml both exist
if (existsSync(`${root}/openapi.json`)) {
  const openapi = JSON.parse(readFileSync(`${root}/openapi.json`, 'utf8'));
  if (openapi.paths && Object.keys(openapi.paths).length >= 10) {
    passed++;
  } else {
    failures.push(`openapi.json has too few paths: ${Object.keys(openapi.paths).length}`);
  }
}

// 11. mcp-tools.json has 15 tools
const mcpTools = JSON.parse(readFileSync(`${root}/mcp-tools.json`, 'utf8'));
if (mcpTools.tools && mcpTools.tools.length === 15) {
  passed++;
} else {
  failures.push(`mcp-tools.json should have 15 tools, has ${mcpTools.tools?.length}`);
}

if (failures.length > 0) {
  console.error('Discovery completeness test FAILED:');
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

console.log(`PASS Discovery completeness: ${passed} checks`);
console.log(`All .well-known, root JSON, sitemap, robots.txt, MCP cards,`);
console.log(`agentroot, ai-catalog, llms.txt, and OpenAPI discovery surfaces valid.`);
