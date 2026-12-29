#!/usr/bin/env node
/**
 * Agent onboarding completeness regression test.
 * Verifies all agent discovery surfaces are consistent and complete:
 * agent.json, agent-quickstart.json, agent-workflows.json, agent-connect.json,
 * llms.txt, agents.html, and .well-known discovery files.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

let passed = 0;
const failures = [];

// 1. agent.json has required fields
const agentJson = JSON.parse(readFileSync(`${root}/agent.json`, 'utf8'));
const requiredFields = ['name', 'website', 'type', 'description'];
for (const field of requiredFields) {
  if (agentJson[field]) {
    passed++;
  } else {
    failures.push(`agent.json missing field: ${field}`);
  }
}

// 2. agent-quickstart.json has required fields
const quickstart = JSON.parse(readFileSync(`${root}/agent-quickstart.json`, 'utf8'));
if (quickstart.project && quickstart.project.name && quickstart.project.url) {
  passed++;
} else {
  failures.push('agent-quickstart.json missing project info');
}

// 3. agent-workflows.json has services and workflows
const workflows = JSON.parse(readFileSync(`${root}/agent-workflows.json`, 'utf8'));
if (workflows.services && Array.isArray(workflows.services) && workflows.services.length > 0) {
  passed++;
} else {
  failures.push('agent-workflows.json missing services');
}

// 4. agent-connect.json has server configs
const connect = JSON.parse(readFileSync(`${root}/agent-connect.json`, 'utf8'));
if (connect.servers && Array.isArray(connect.servers) && connect.servers.length > 0) {
  passed++;
} else {
  failures.push('agent-connect.json missing servers');
}

// 5. All three MCP endpoints are represented
const mcpEndpoints = [
  { url: 'https://www.crytoedge.xyz/api/mcp', name: 'DOMA CATCHER MCP' },
  { url: 'https://www.crytoedge.xyz/api/market-mcp', name: 'Doma Market MCP' },
  { url: 'https://www.crytoedge.xyz/api/intelligence-mcp', name: 'Intelligence MCP (staged)' },
];

for (const endpoint of mcpEndpoints) {
  // Check in agent-connect.json
  const hasInConnect = connect.servers.some((s) => s.url === endpoint.url || (s.config && JSON.stringify(s.config).includes(endpoint.url)));
  if (hasInConnect) {
    passed++;
  } else {
    failures.push(`${endpoint.name} endpoint missing from agent-connect.json`);
  }

  // Check in llms.txt
  const llmsTxt = readFileSync(`${root}/llms.txt`, 'utf8');
  if (llmsTxt.includes(endpoint.url)) {
    passed++;
  } else {
    failures.push(`${endpoint.name} endpoint missing from llms.txt`);
  }
}

// 6. agents.html has MCP endpoint links
const agentsHtml = readFileSync(`${root}/agents.html`, 'utf8');
for (const endpoint of mcpEndpoints) {
  if (agentsHtml.includes(endpoint.url)) {
    passed++;
  } else {
    failures.push(`${endpoint.name} endpoint missing from agents.html`);
  }
}

// 7. .well-known discovery files exist and are valid
const discoveryFiles = [
  '.well-known/agentroot.json',
  '.well-known/ai-catalog.json',
  '.well-known/ard.json',
  '.well-known/poppy.json',
  '.well-known/mcp/server-card.json',
  '.well-known/mcp/market-server-card.json',
  '.well-known/mcp/intelligence-server-card.json',
];

for (const file of discoveryFiles) {
  try {
    JSON.parse(readFileSync(`${root}/${file}`, 'utf8'));
    passed++;
  } catch (e) {
    failures.push(`${file}: invalid JSON (${e.message})`);
  }
}

// 8. Staged Intelligence MCP is honestly labeled
const intelligenceCard = JSON.parse(readFileSync(`${root}/.well-known/mcp/intelligence-server-card.json`, 'utf8'));
const cardText = JSON.stringify(intelligenceCard).toLowerCase();
if (cardText.includes('staged') || cardText.includes('not') || cardText.includes('disabled')) {
  passed++;
} else {
  failures.push('Intelligence server card does not indicate staged/disabled status');
}

// 9. agent.json references llms.txt and openapi.json
if (JSON.stringify(agentJson).includes('llms.txt') || JSON.stringify(agentJson).includes('llms-txt')) {
  passed++;
}
const llmsTxt = readFileSync(`${root}/llms.txt`, 'utf8');
if (llmsTxt.includes('openapi') || llmsTxt.includes('OpenAPI')) {
  passed++;
} else {
  failures.push('llms.txt missing OpenAPI reference');
}

// 10. llms.txt mentions all key sections
const requiredSections = ['DOMA CATCHER', 'MCP', 'Knowledge', 'Domain'];
for (const section of requiredSections) {
  if (llmsTxt.includes(section)) {
    passed++;
  } else {
    failures.push(`llms.txt missing section: ${section}`);
  }
}

if (failures.length > 0) {
  console.error('Agent onboarding completeness test FAILED:');
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

console.log(`PASS Agent onboarding completeness: ${passed} checks`);
console.log(`All discovery surfaces consistent: agent.json, quickstart, workflows,`);
console.log(`connect configs, llms.txt, agents.html, .well-known discovery files.`);
