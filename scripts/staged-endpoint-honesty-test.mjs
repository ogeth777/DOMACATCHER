import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Guards the honest-staged posture: the Intelligence MCP endpoint
// (https://www.crytoedge.xyz/api/intelligence-mcp) returns HTTP 404 in Production
// and must never be presented as an available endpoint in any discovery file,
// connection catalog, or server card. It may be referenced as a staged service,
// but only with explicit staging/unavailable language.

const ROOT = new URL("..", import.meta.url);
const INTELLIGENCE_URL = "https://www.crytoedge.xyz/api/intelligence-mcp";
const INT_PATH = "/api/intelligence-mcp";

const STAGING_MARKERS = [
  "staged",
  "404",
  "not.*available",
  "unavailable",
  "not.*enabled",
  "until.*enabled",
  "pending",
  "do not connect",
  "do.not.*yet"
];

function hasStagingLanguage(text) {
  return STAGING_MARKERS.some((marker) => {
    const re = new RegExp(marker, "i");
    return re.test(text);
  });
}

try {
  // 1. llms.txt must describe the Intelligence endpoint with explicit staging language.
  const llms = readFileSync(new URL("llms.txt", ROOT), "utf8");
  const llmsMention = llms.split("\n").find((line) => line.includes(INT_PATH));
  assert.ok(llmsMention, "llms.txt must mention the Intelligence endpoint");
  assert.ok(hasStagingLanguage(llmsMention),
    "llms.txt must mark the Intelligence endpoint as staged/unavailable, not as available");

  // 2. agent-workflows.json must mark the Intelligence service as staged: true.
  const workflows = JSON.parse(readFileSync(new URL("agent-workflows.json", ROOT), "utf8"));
  const intServer = (workflows.services || workflows.servers || []).find((s) => s.id === "crytoedge-intelligence");
  assert.ok(intServer, "agent-workflows.json must list the Intelligence server");
  assert.equal(intServer.staged, true, "Intelligence server must be marked staged: true");

  // 3. agent-connect.json must mark the Intelligence server as staged.
  const connect = JSON.parse(readFileSync(new URL("agent-connect.json", ROOT), "utf8"));
  const intConnect = connect.servers?.find((s) => s.url === INTELLIGENCE_URL);
  assert.ok(intConnect, "agent-connect.json must list the Intelligence server");
  assert.equal(intConnect.staged, true, "Intelligence server must be marked staged in agent-connect.json");

  // 4. intelligence-server-card.json description must include staging language.
  const card = JSON.parse(readFileSync(new URL(".well-known/mcp/intelligence-server-card.json", ROOT), "utf8"));
  assert.ok(hasStagingLanguage(card.description),
    "intelligence-server-card.json description must describe the staged/404 status");

  // 5. AgentRoot must NOT have an endpoint record for the Intelligence MCP (it is
  //    discovered via skill records only). This prevents agents from treating the
  //    staged endpoint as reachable.
  const agentRoot = JSON.parse(readFileSync(new URL(".well-known/agentroot.json", ROOT), "utf8"));
  const records = agentRoot.records || [];
  const intEndpointRecords = records.filter((r) =>
    (r.endpoint || r.url || "") === INTELLIGENCE_URL
  );
  assert.equal(intEndpointRecords.length, 0,
    "AgentRoot must not publish an endpoint record for the staged Intelligence MCP endpoint");

  // 6. The AI Catalog must not list the Intelligence endpoint as an available service.
  const catalog = JSON.parse(readFileSync(new URL(".well-known/ai-catalog.json", ROOT), "utf8"));
  const catalogServices = catalog.services || catalog.servers || [];
  const catalogEndpoints = catalogServices
    .map((s) => s.endpoint || s.url || "")
    .filter((e) => e === INTELLIGENCE_URL);
  assert.equal(catalogEndpoints.length, 0,
    "AI Catalog must not list the Intelligence endpoint as an available service");

  // 7. The two AVAILABLE endpoints must NOT be marked staged (sanity check).
  for (const file of ["agent-connect.json"]) {
    const data = JSON.parse(readFileSync(new URL(file, ROOT), "utf8"));
    for (const server of data.servers) {
      if (server.url === "https://www.crytoedge.xyz/api/mcp" ||
          server.url === "https://www.crytoedge.xyz/api/market-mcp") {
        assert.notEqual(server.staged, true,
          "Available endpoints must not be marked staged");
      }
    }
  }

  // 8. The D3 edge route mutation must be enabled only in the guarded
  // production deployment workflow (the deploy script still enforces all
  // live preconditions before creating either route).
  const d3WorkflowForRoutes = readFileSync(new URL(".github/workflows/build-d3-dna-workers.yml", ROOT), "utf8");
  assert.ok(d3WorkflowForRoutes.includes("Deploy D3 edge Worker and attach verified DNA routes"),
    "Production D3 workflow must identify the route-attaching edge deployment");
  assert.ok(d3WorkflowForRoutes.includes('APPLY_ROUTE: "1"'),
    "Production D3 workflow must explicitly attach the guarded site and Market MCP routes");

  // 8. The deployment workflow must keep the staged service gated until its
  // separate Worker and D3 secret are actually provisioned.
  const d3Workflow = readFileSync(new URL(".github/workflows/build-d3-dna-workers.yml", ROOT), "utf8");
  assert.ok(d3Workflow.includes("id: intelligence-preflight"),
    "D3 deployment workflow must preflight the Intelligence Worker");
  assert.ok(d3Workflow.includes('b.get("name") == "DNA_API_KEY" and b.get("type") == "secret_text"'),
    "D3 deployment workflow must require a DNA_API_KEY secret_text binding");
  assert.ok(d3Workflow.includes("if: steps.intelligence-preflight.outputs.ready == 'true'"),
    "Intelligence Worker deployment must run only after successful provisioning preflight");
  assert.ok(d3Workflow.includes('HTTP_CODE" = "404"'),
    "A missing Intelligence Worker must leave the endpoint staged instead of failing deployment");

  // 9. server.intelligence.json manifest must exist but NOT be claimed as published.
  const intManifest = JSON.parse(readFileSync(new URL("server.intelligence.json", ROOT), "utf8"));
  assert.equal(intManifest.version, "1.0.0");
  assert.ok(hasStagingLanguage(intManifest.description) ||
    intManifest._meta?.status === "staged",
    "Intelligence manifest must reflect its staged status");

  console.log(
    "Staged-endpoint honesty test passed: Intelligence MCP endpoint is never presented as available across llms.txt, agent-workflows.json, agent-connect.json, server card, AgentRoot, AI Catalog, and its manifest."
  );
} catch (error) {
  console.error("Staged-endpoint honesty test failed:", error.message);
  process.exitCode = 1;
}
  // separate Worker and D3 secret are actually provisioned.
  const d3Workflow = readFileSync(new URL(".github/workflows/build-d3-dna-workers.yml", ROOT), "utf8");
  assert.ok(d3Workflow.includes("id: intelligence-preflight"),
    "D3 deployment workflow must preflight the Intelligence Worker");
  assert.ok(d3Workflow.includes('b.get("name") == "DNA_API_KEY" and b.get("type") == "secret_text"'),
    "D3 deployment workflow must require a DNA_API_KEY secret_text binding");
  assert.ok(d3Workflow.includes("if: steps.intelligence-preflight.outputs.ready == 'true'"),
    "Intelligence Worker deployment must run only after successful provisioning preflight");
  assert.ok(d3Workflow.includes('HTTP_CODE" = "404"'),
    "A missing Intelligence Worker must leave the endpoint staged instead of failing deployment");

  // 9. server.intelligence.json manifest must exist but NOT be claimed as published.
  const intManifest = JSON.parse(readFileSync(new URL("server.intelligence.json", ROOT), "utf8"));
  assert.equal(intManifest.version, "1.0.0");
  assert.ok(hasStagingLanguage(intManifest.description) ||
    intManifest._meta?.status === "staged",
    "Intelligence manifest must reflect its staged status");

  console.log(
    "Staged-endpoint honesty test passed: Intelligence MCP endpoint is never presented as available across llms.txt, agent-workflows.json, agent-connect.json, server card, AgentRoot, AI Catalog, and its manifest."
  );
} catch (error) {
  console.error("Staged-endpoint honesty test failed:", error.message);
  process.exitCode = 1;
}
