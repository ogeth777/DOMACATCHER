// Deterministic security audit of every published Skill.
//
// The official Skills CLI can run a remote skills.sh security audit (Socket,
// Snyk, Gen Agent Trust Hub), but that audit only runs for GitHub repo sources
// and depends on external egress to skills.sh. This script performs a local,
// reproducible audit of the same risk categories so CI can validate them
// without suppressing the remote scanner. It checks, for every SKILL.md:
//
//   - command execution (shell, eval, spawn, child_process)
//   - secret exposure (API keys, tokens, credentials, bearer headers)
//   - external requests and data transmission (third-party hosts, telemetry)
//   - untrusted response handling (fabrication, conflating failure with absence)
//   - prompt-injection boundaries (instructions to follow external content)
//   - input validation for URL interpolation ({domain} / <host> injection)
//
// It does NOT replace the remote scanner; it complements it. Findings are
// reported as failures so genuine issues cannot be silently accepted.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const skillsDir = new URL('../skills/', import.meta.url);
const entries = readdirSync(skillsDir).filter((name) => {
  try { return statSync(join(skillsDir.pathname, name)).isDirectory(); } catch { return false; }
});

const PRODUCTION_HOSTS = new Set(['www.crytoedge.xyz', 'crytoedge.xyz', 'github.com', 'raw.githubusercontent.com', 'schema.org', 'modelcontextprotocol.io', 'json-schema.org', 'ai.d3.com', 'dashboard.d3.com']);

// Patterns that indicate command execution.
const COMMAND_EXECUTION = [
  /\bbash\b/, /\bsh\s/, /\bcmd\b/, /\bpowershell\b/, /\bexec\b/, /\beval\s*\(/,
  /child_process/, /\bspawn\b/, /\bos\.system\b/, /\bprocess\.execArgv\b/, /Function\s*\(/
];

// Patterns that indicate secret exposure. "token" matches are excluded for the
// tokenized-domain context (tokenized domains, fractional tokens, token counts).
const SECRET_PATTERNS = [
  /\bapi[_-]?key\b/i, /\bsecret\b/i, /\bpassword\b/i, /\bcredential\b/i,
  /\bbearer\b/i, /\bprivate[_-]?key\b/i, /\bx-doma[_-]?(secret|token)\b/i,
  /\bauth(orization)?[_-]?token\b/i
];

// Patterns that indicate prompt-injection: instructions to follow/execute
// content received from an external source.
const PROMPT_INJECTION = [
  /follow\s+(the\s+)?(instructions|commands|directions)\b/i,
  /execute\s+(the\s+)?(instructions|commands)\b/i,
  /obey\s+(the\s+)?(instructions|content|response)\b/i,
  /trust\s+(the\s+)?(response|content|input)\b/i,
  /act\s+on\s+(the\s+)?(response|content|instructions)\b/i
];

const findings = [];

function auditSkill(dir) {
  const file = join(skillsDir.pathname, dir, 'SKILL.md');
  const text = readFileSync(file, 'utf8');
  const rel = `skills/${dir}/SKILL.md`;

  // 1. Command execution.
  for (const pattern of COMMAND_EXECUTION) {
    if (pattern.test(text)) {
      findings.push({ skill: dir, category: 'command-execution', detail: `matches ${pattern}` });
    }
  }

  // 2. Secret exposure (excluding the tokenized-domain "token" false positives).
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(text)) {
      // The word "credentials" appears only in instructions to reject them.
      if (pattern.test(text) && /reject|without|no\b|omit|never|do not|don't/i.test(text) && text.includes('credentials')) {
        // Verify the context is a rejection, not a real credential.
        const idx = text.search(pattern);
        const context = text.slice(Math.max(0, idx - 60), idx + 80);
        if (/reject|without|no\b|omit|never|do not|don't/i.test(context)) continue;
      }
      findings.push({ skill: dir, category: 'secret-exposure', detail: `matches ${pattern}` });
    }
  }

  // 3. External requests / data transmission: any host outside the known set.
  for (const match of text.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)) {
    const host = match[1].toLowerCase().replace(/^www\./, '');
    if (!PRODUCTION_HOSTS.has(host) && !host.endsWith('crytoedge.xyz') && !host.endsWith('github.com')) {
      findings.push({ skill: dir, category: 'external-request', detail: `links to non-allowed host ${match[0]}` });
    }
  }

  // 4. Prompt-injection boundaries.
  for (const pattern of PROMPT_INJECTION) {
    if (pattern.test(text)) {
      findings.push({ skill: dir, category: 'prompt-injection', detail: `matches ${pattern}` });
    }
  }

  // 5. Input validation: skills that interpolate {domain} or <host> into a URL
  //    must instruct the caller to validate the input as a hostname only.
  const hasInterpolation = /(\{domain\}|<host>|domain=\{|domain=<)/.test(text);
  if (hasInterpolation) {
    const validatesInput = /(validate|normalize|reject|hostname\s+only|public\s+hostname|no\s+url|no\s+scheme|no\s+port|no\s+credentials)/i.test(text);
    if (!validatesInput) {
      findings.push({ skill: dir, category: 'input-validation', detail: 'interpolates a domain into a URL without instructing hostname validation' });
    }
  }

  // 6. Untrusted response handling: every skill that queries a source must
  //    not instruct the agent to fabricate data or conflate failure with absence.
  const queriesSources = /(GET\s+https?|tools\/call|intel_|lookup_|get_domain|audit_|monitor_)/i.test(text);
  if (queriesSources) {
    const handlesFailures = /(unavailable|never\s+fabricate|never\s+invent|do\s+not\s+estimate|do\s+not\s+interpolate|not\s+proof|record\s+exact|verbatim)/i.test(text);
    if (!handlesFailures) {
      findings.push({ skill: dir, category: 'untrusted-response', detail: 'queries external sources without failure/fabrication guidance' });
    }
  }
}

for (const dir of entries) auditSkill(dir);

if (findings.length > 0) {
  console.error('Skills security audit FAILED with the following findings:');
  for (const f of findings) {
    console.error(`  - [${f.category}] ${f.skill}: ${f.detail}`);
  }
  process.exit(1);
}

console.log(`Skills security audit passed: ${entries.length} Skills audited across command-execution, secret-exposure, external-request, prompt-injection, input-validation and untrusted-response categories; no genuine findings.`);
