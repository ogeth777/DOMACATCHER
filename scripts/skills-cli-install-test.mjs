// Deterministic validation that the official Skills CLI installs the exact
// Skill files from the checked-out PR commit.
//
// The previous CI step ran `npx skills add ogeth777/DOMACATCHER`, which clones
// the repository's default branch (main) and therefore does not test the PR
// head. This script instead installs from the local checkout path, so the
// validated content is exactly the committed PR content. It installs every
// published Skill (including domain-research-report), then verifies each
// installed file's frontmatter, name, description and required files.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));

// Every Skill that must be installable and validated. None may be skipped.
const EXPECTED_SKILLS = [
  'check-dns-drift', 'doma-catcher', 'domain-history', 'domain-intelligence',
  'domain-research-report', 'domain-research', 'domain-security-audit',
  'domain-verification', 'evidence-retrieval', 'intelligence-ledger',
  'intelligence-mcp', 'vet-tokenized-domain', 'weekly-doma-changes'
];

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

// Locate the skills CLI binary: prefer the locally installed one, fall back to npx.
function skillsBin() {
  const local = join(repoRoot, 'node_modules', '.bin', 'skills');
  if (existsSync(local)) return [local];
  return ['npx', '--yes', 'skills'];
}

const workDir = mkdtempSync(join(tmpdir(), 'skills-cli-install-'));
let installed;
try {
  const bin = skillsBin();
  // Install every Skill from the checked-out PR commit into the temp project.
  execFileSync(bin[0], [...bin.slice(1), 'add', repoRoot, '--skill', '*',
    '--project', '--copy', '--yes', '--no-lockfile', '--no-gitignore'], {
    cwd: workDir,
    stdio: 'pipe'
  });

  const agentsSkills = join(workDir, '.agents', 'skills');
  assert.ok(existsSync(agentsSkills), 'Skills CLI must create .agents/skills');

  const installedDirs = readdirSync(agentsSkills).filter((name) => {
    try { return statSync(join(agentsSkills, name)).isDirectory(); } catch { return false; }
  }).sort();

  // 1. Every expected Skill must be installed; no extras are required but none
  //    of the expected ones may be missing (in particular domain-research-report).
  for (const skill of EXPECTED_SKILLS) {
    assert.ok(installedDirs.includes(skill), `Skills CLI did not install expected Skill "${skill}" (got: ${installedDirs.join(', ') || 'none'})`);
  }

  // 2. Validate each installed SKILL.md: frontmatter, name, description, required files.
  for (const skill of EXPECTED_SKILLS) {
    const skillFile = join(agentsSkills, skill, 'SKILL.md');
    assert.ok(existsSync(skillFile), `${skill}/SKILL.md must be installed`);
    const text = readFileSync(skillFile, 'utf8');
    const meta = frontmatter(text);
    assert.ok(meta, `${skill}/SKILL.md must start with YAML frontmatter`);
    assert.equal(meta.name, skill, `${skill}/SKILL.md frontmatter name must match the Skill directory (${meta.name})`);
    assert.ok(meta.description && meta.description.length >= 40, `${skill}/SKILL.md must declare a descriptive description`);
    assert.ok(/^#\s+\S/m.test(text), `${skill}/SKILL.md must contain a markdown title`);
  }

  // 3. The installed content must be byte-identical to the checked-out PR commit,
  //    proving the CLI installed the exact PR content rather than another branch.
  for (const skill of EXPECTED_SKILLS) {
    const source = readFileSync(join(repoRoot, 'skills', skill, 'SKILL.md'));
    const installed = readFileSync(join(agentsSkills, skill, 'SKILL.md'));
    assert.equal(installed.toString(), source.toString(), `installed ${skill}/SKILL.md must match the checked-out PR commit byte-for-byte`);
  }

  installed = installedDirs;
} finally {
  // Clean up the temp project (best-effort).
  try { execFileSync('rm', ['-rf', workDir]); } catch { /* ignore */ }
}

console.log(`Skills CLI install test passed: ${installed.length} Skills installed from the checked-out PR commit, all frontmatter/names/descriptions/required files validated, content byte-identical to the checkout.`);
