import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { INTELLIGENCE_TOOL_NAMES } from '../workers/market-pulse/intelligence-tools.js';

const skillsDir = new URL('../skills/', import.meta.url);
const entries = readdirSync(skillsDir).filter((name) => {
  try { return statSync(join(skillsDir.pathname, name)).isDirectory(); } catch { return false; }
});

const PRODUCTION_TOOLS = [
  'get_game_overview', 'get_game_rules', 'get_agent_playbook', 'get_agent_resources',
  'get_agent_challenge', 'get_return_plan', 'get_agent_quickstart', 'get_domain_catalog',
  'search_domain_catalog', 'get_domain_catalog_stats', 'get_agent_missions',
  'list_knowledge_categories', 'search_knowledge', 'get_knowledge_article', 'lookup_domain_dns',
  'lookup_domain_rdap', 'get_domain_snapshot', 'audit_domain_dns_security',
  'monitor_domain_changes', 'get_verified_onboarding'
];

const MARKET_TOOLS = [
  'domains.search.v1', 'tokens.fractional.v1', 'marketplace.listings.v1',
  'intelligence.snapshot.v1', 'intelligence.history.v1', 'intelligence.daily-report.v1',
  'intelligence.weekly-report.v1', 'intelligence.rolling-30-day-report.v1', 'intelligence.health.v1'
];

const ALLOWED_TOOLS = new Set([...PRODUCTION_TOOLS, ...INTELLIGENCE_TOOL_NAMES, ...MARKET_TOOLS]);
const LEDGER_TOOL_NAMES = new Set(INTELLIGENCE_TOOL_NAMES);

// Production API routes that are served by the deployed Worker rather than by
// this repository. They are acceptable in Skill links only when a published
// JSON file in this repo cross-references the same route, so they are never
// invented in isolation. The allowlist is derived automatically from every
// JSON file in the repo that links to a www.crytoedge.xyz/api/ route.
const PROD_ROUTE_CROSS_REFERENCES = new Set();
{
  const { execSync } = await import('node:child_process');
  const files = execSync('git ls-files "*.json"', { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).split('\n').filter(Boolean);
  for (const file of files) {
    if (!existsSync(new URL('../' + file, import.meta.url))) continue;
    const content = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    for (const match of content.matchAll(/https:\/\/www\.crytoedge\.xyz(\/api\/[A-Za-z0-9._\/-]*)/g)) {
      PROD_ROUTE_CROSS_REFERENCES.add(match[1].replace(/\/$/, ''));
    }
    // OpenAPI-style bare route paths (e.g. "/api/domain-intel").
    for (const match of content.matchAll(/"(\/api\/[A-Za-z0-9._\/-]+)"/g)) {
      PROD_ROUTE_CROSS_REFERENCES.add(match[1].replace(/\/$/, ''));
    }
  }
}

// Argument names accepted by each tool, derived from the published manifests.
const TOOL_INPUT_SCHEMAS = {
  intel_get_domain_current: ['domain'],
  intel_get_domain_history: ['domain', 'limit', 'cursor'],
  intel_get_domain_changes: ['domain', 'since', 'limit', 'cursor'],
  intel_verify_domain: ['domain'],
  intel_get_evidence: ['id'],
  intel_research_domain: ['domain'],
  intel_get_market_current: ['network'],
  intel_get_market_history: ['network', 'limit', 'cursor'],
  intel_get_market_changes: ['network', 'since', 'limit', 'cursor'],
  'domains.search.v1': ['name', 'tlds', 'skip', 'take'],
  'tokens.fractional.v1': ['skip', 'take'],
  'marketplace.listings.v1': ['sld', 'tlds', 'skip', 'take'],
  'intelligence.snapshot.v1': [],
  'intelligence.history.v1': ['days'],
  'intelligence.daily-report.v1': ['days'],
  'intelligence.weekly-report.v1': ['days'],
  'intelligence.rolling-30-day-report.v1': ['days'],
  'intelligence.health.v1': []
};

const TOOL_PATTERN = /\b((?:intel|get|search|list|lookup|audit|monitor)_[a-z0-9_]+|(?:domains|tokens|marketplace|intelligence)\.[a-z0-9-]+\.v1)\b/g;

function frontmatter(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return null;
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (pair) data[pair[1]] = pair[2].trim();
  }
  return data;
}

assert.ok(entries.length >= 13, 'the published Skills ecosystem must contain at least thirteen skills');

const seenNames = new Map();
const stagedSkills = [];

for (const dir of entries) {
  const file = join(skillsDir.pathname, dir, 'SKILL.md');
  assert.ok(existsSync(file), `skill directory ${dir} must contain SKILL.md`);
  const text = readFileSync(file, 'utf8');
  const meta = frontmatter(text);
  assert.ok(meta, `${dir}/SKILL.md must start with YAML frontmatter`);
  assert.ok(meta.name && meta.name.length > 0, `${dir}/SKILL.md must declare a name`);
  assert.equal(meta.name, dir, `${dir}/SKILL.md name must match its directory (${meta.name})`);
  assert.ok(meta.description && meta.description.length >= 40, `${dir}/SKILL.md must declare a descriptive description`);
  assert.ok(/^#\s+\S/m.test(text), `${dir}/SKILL.md must contain a markdown title`);
  assert.ok(!seenNames.has(meta.name), `duplicate skill name ${meta.name} (${seenNames.get(meta.name)} and ${dir})`);
  seenNames.set(meta.name, dir);

  // Every tool named in a Skill must be a real tool.
  const mentioned = new Set();
  let match;
  while ((match = TOOL_PATTERN.exec(text))) mentioned.add(match[1]);
  for (const tool of mentioned) {
    assert.ok(ALLOWED_TOOLS.has(tool), `${dir}/SKILL.md references unknown tool "${tool}"`);
  }

  // Ledger-backed Skills must disclose the staged enablement requirement.
  const usesLedger = [...mentioned].some((tool) => LEDGER_TOOL_NAMES.has(tool)) || text.includes('/api/domain-ledger');
  if (usesLedger) {
    const discloses = /INTEL_DB/.test(text) && /ENABLE_INTELLIGENCE_LEDGER/.test(text);
    assert.ok(discloses, `${dir}/SKILL.md uses staged Ledger tools but does not disclose INTEL_DB and ENABLE_INTELLIGENCE_LEDGER`);
    stagedSkills.push(dir);
  }

  // Referenced repository paths must exist.
  for (const ref of text.matchAll(/\((skills\/[A-Za-z0-9._\/-]+|docs\/[A-Za-z0-9._\/-]+)\)/g)) {
    assert.ok(existsSync(new URL('../' + ref[1], import.meta.url)), `${dir}/SKILL.md references missing file ${ref[1]}`);
  }

  // Absolute production links must point at canonical URLs whose path is
  // consistent with a published file or a route cross-referenced by one.
  for (const ref of text.matchAll(/https:\/\/www\.crytoedge\.xyz([A-Za-z0-9._\/-]*)/g)) {
    const path = ref[1].replace(/\/$/, '');
    if (path === '') continue;
    // A path is acceptable when the file exists in the repo, or when a
    // published JSON file cross-references the same route (or a sub-route
    // of it, e.g. /api/domain-ledger for /api/domain-ledger/history).
    const fileExists = existsSync(new URL('../' + path, import.meta.url));
    const crossReferenced = [...PROD_ROUTE_CROSS_REFERENCES].some((route) => route === path || route.startsWith(path + '/'));
    if (!fileExists && !crossReferenced) {
      assert.fail(`${dir}/SKILL.md links to ${ref[0]} which is neither a repo file nor cross-referenced by a published file`);
    }
  }

  // Every JSON tool example must match the tool's published input schema.
  for (const example of text.matchAll(/```json\s*([\s\S]*?)```/g)) {
    let parsed;
    try { parsed = JSON.parse(example[1]); } catch { continue; }
    for (const [tool, args] of Object.entries(parsed)) {
      if (typeof args !== 'object' || args === null) continue;
      const schema = TOOL_INPUT_SCHEMAS[tool];
      if (!schema) continue;
      for (const key of Object.keys(args)) {
        assert.ok(schema.includes(key), `${dir}/SKILL.md example for "${tool}" uses undocumented argument "${key}"`);
      }
    }
  }
}

assert.ok(stagedSkills.length > 0, 'at least one Skill must document the staged Intelligence Ledger');
assert.ok(seenNames.has('intelligence-mcp') && seenNames.has('intelligence-ledger'), 'the Intelligence MCP and Ledger Skills must both be published');
assert.ok(seenNames.has('domain-research-report'), 'the cited-report workflow Skill must be published');

// Descriptions must let an agent decide relevance: each Skill must mention its domain.
for (const dir of ['domain-research', 'domain-verification', 'domain-history', 'evidence-retrieval']) {
  const meta = frontmatter(readFileSync(join(skillsDir.pathname, dir, 'SKILL.md'), 'utf8'));
  assert.match(meta.description, /domain|DNS|RDAP|evidence/i, `${dir} description must state its capability`);
}

// Staged skills must not claim live stored history.
const ledgerSkill = readFileSync(join(skillsDir.pathname, 'intelligence-ledger', 'SKILL.md'), 'utf8');
assert.match(ledgerSkill, /Staged/i, 'the Ledger Skill must mark stored history as staged');
assert.match(readFileSync(join(skillsDir.pathname, 'domain-history', 'SKILL.md'), 'utf8'), /Staged/i, 'the History Skill must mark stored history as staged');

// Published connection examples must match the machine-readable catalog.
const { readFile } = await import('node:fs/promises');
const connect = JSON.parse(await readFile(new URL('../agent-connect.json', import.meta.url), 'utf8'));
const intelligenceMcpSkill = readFileSync(join(skillsDir.pathname, 'intelligence-mcp', 'SKILL.md'), 'utf8');
for (const server of connect.servers) assert.ok(intelligenceMcpSkill.includes(server.url) || server.id !== 'crytoedge-intelligence', 'the Intelligence MCP Skill must use the canonical endpoint');

console.log(`Skills contract test passed: ${entries.length} Skills, ${seenNames.size} unique names, ${stagedSkills.length} staged-Ledger Skills, all referenced tools and files exist.`);
