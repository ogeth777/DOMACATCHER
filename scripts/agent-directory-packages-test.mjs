import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const root = new URL("../distribution/agent-directory/", import.meta.url);
const read = (relative) => readFileSync(new URL(relative, root), "utf8");
const exists = (relative) => existsSync(new URL(relative, root));

const packages = [
  {
    slug: "crytoedge-domain-intelligence",
    pluginName: "crytoedge-domain-intelligence",
    skills: [
      "domain-intelligence",
      "domain-security-audit",
      "check-dns-drift",
      "vet-tokenized-domain",
      "domain-research-report",
      "d3-verified-agent"
    ]
  },
  {
    slug: "doma-catcher-agent-challenge",
    pluginName: "doma-catcher-agent-challenge",
    skills: ["doma-catcher"]
  }
];

function validateSkill(relativePath, expectedName) {
  const content = read(relativePath);
  const frontmatter = content.match(/^---\s*\n([\s\S]*?)\n---/);
  assert.ok(frontmatter, relativePath + " must start with YAML frontmatter");
  const name = frontmatter[1].match(/^name:\s*([^\s]+)\s*$/m)?.[1];
  const description = frontmatter[1].match(/^description:\s*(.+)$/m)?.[1];
  assert.equal(name, expectedName, relativePath + " Skill name must match its directory");
  assert.ok(description && description.length >= 30, relativePath + " needs a useful description");
  assert.ok(/CrytoEdge|crytoedge\.xyz/i.test(content), relativePath + " must identify the CrytoEdge resource or canonical domain");
  assert.ok(!/Authorization:\s*Bearer\s+[A-Za-z0-9._-]{20,}/i.test(content), relativePath + " must not embed a bearer credential");
}

for (const item of packages) {
  const base = item.slug;
  const openaiBase = base + "/openai/";
  const claudeBase = base + "/claude/";
  const openaiManifest = JSON.parse(read(openaiBase + "plugin.json"));
  const claudeManifest = JSON.parse(read(claudeBase + ".claude-plugin/plugin.json"));
  const version = JSON.parse(read(claudeBase + "version.json"));

  assert.equal(openaiManifest.$schema, "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json");
  assert.equal(openaiManifest.name, item.pluginName);
  assert.equal(openaiManifest.version, "1.0.0");
  assert.ok(openaiManifest.description && openaiManifest.description.length >= 40);
  assert.equal(openaiManifest.author?.name, "CrytoEdge");
  assert.equal(openaiManifest.repository, "https://github.com/ogeth777/DOMACATCHER");

  assert.equal(claudeManifest.name, item.pluginName);
  assert.equal(claudeManifest.version, version.version);
  assert.equal(version.version, "1.0.0");
  assert.ok(claudeManifest.description && claudeManifest.description.length >= 40);
  assert.equal(claudeManifest.author?.name, "CrytoEdge");

  for (const [platform, platformBase] of [["OpenAI", openaiBase], ["Claude", claudeBase]]) {
    const readme = read(platformBase + "README.md");
    assert.ok(readme.includes("Skills-only"), platform + " README must be explicit that no MCP server is bundled");
    assert.ok(readme.includes("agents.html"), platform + " README must point to the Agent Hub");
    assert.ok(!exists(platformBase + "mcp.json") && !exists(platformBase + ".mcp.json"),
      platform + " package must not claim an untested live MCP connection");
    for (const skill of item.skills) {
      validateSkill(platformBase + "skills/" + skill + "/SKILL.md", skill);
    }
  }

  console.log("PASS: " + item.pluginName + " (" + item.skills.length + " Skills, OpenAI + Claude formats)");
}

console.log("Agent directory package validation passed.");
