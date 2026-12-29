import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

// Ensures that NO GitHub workflow automatically submits to an external
// registry (AgentRoot, IndexNow, MCP Registry) on push-to-main. All external
// submissions must be manual (workflow_dispatch) and explicitly controlled.
// This prevents accidental external publication without authorization.

const ROOT = new URL("..", import.meta.url);
const WORKFLOW_DIR = new URL(".github/workflows/", ROOT);

const EXTERNAL_SUBMISSION_WORKFLOWS = [
  "agentroot-submit.yml",
  "indexnow-submit.yml",
  "publish-mcp-registry.yml"
];

try {
  const files = readdirSync(WORKFLOW_DIR).filter((f) => f.endsWith(".yml"));

  for (const workflow of EXTERNAL_SUBMISSION_WORKFLOWS) {
    assert.ok(files.includes(workflow), workflow + " must exist");
    const source = readFileSync(new URL(workflow, WORKFLOW_DIR), "utf8");

    // The workflow must NOT have a push trigger.
    const pushMatch = source.match(/^on:\s*\n\s*push:/m);
    assert.ok(!pushMatch,
      workflow + " must not have a push trigger (external submission must be manual)");

    // The workflow MUST have workflow_dispatch (manual control).
    assert.ok(source.includes("workflow_dispatch"),
      workflow + " must have workflow_dispatch for manual submission");

    // The workflow must NOT have pull_request trigger (also an automatic path).
    const prMatch = source.match(/^on:\s*\n\s*pull_request:/m);
    assert.ok(!prMatch,
      workflow + " must not have a pull_request trigger");
  }

  // Additional guard: no other workflow file in the repo should submit to
  // agentroot.io, indexnow, or registry.modelcontextprotocol.io on push.
  for (const file of files) {
    const source = readFileSync(new URL(file, WORKFLOW_DIR), "utf8");
    const hasPush = /^on:\s*\n\s*push:/m.test(source);
    if (hasPush) {
      const submitsExternal =
        source.includes("agentroot.io/api/submit") ||
        source.includes("indexnow") ||
        source.includes("registry.modelcontextprotocol.io") ||
        source.includes("mcp-publisher publish");
      assert.ok(!submitsExternal,
        file + " must not auto-submit to an external registry on push");
    }
  }

  // The AgentRoot manifest and DNS requirements are still validated by the
  // workflow when run manually — the verification logic is preserved.
  const agentrootWorkflow = readFileSync(new URL("agentroot-submit.yml", WORKFLOW_DIR), "utf8");
  assert.ok(agentrootWorkflow.includes("resolveTxt('_agentroot.crytoedge.xyz')"),
    "AgentRoot workflow must still verify the DNS TXT pointer when run manually");
  assert.ok(agentrootWorkflow.includes("https://www.crytoedge.xyz/.well-known/agentroot.json"),
    "AgentRoot workflow must still validate the live production manifest");
  assert.ok(agentrootWorkflow.includes("agentroot.io/api/submit"),
    "AgentRoot workflow must still perform submission when explicitly triggered");

  console.log(
    "AgentRoot manual-submission test passed: all external submission workflows (AgentRoot, IndexNow, MCP Registry) are manual-only (workflow_dispatch); no push or pull_request auto-submission; DNS/manifest verification preserved for manual runs."
  );
} catch (error) {
  console.error("AgentRoot manual-submission test failed:", error.message);
  process.exitCode = 1;
}
