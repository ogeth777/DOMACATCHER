import { readFileSync } from "node:fs";

const endpoint = process.env.MCP_URL || "https://www.crytoedge.xyz/api/mcp";
const protocolVersion = "2025-11-25";
const lastObservation = JSON.parse(readFileSync(new URL("../agent.json", import.meta.url), "utf8"))
  .mcp_server.production_observation;

let sessionId;
let requestId = 0;

function parseResponse(body, contentType) {
  if (contentType?.includes("text/event-stream")) {
    const lines = body.split(/\r?\n/).filter((line) => line.startsWith("data:"));
    for (const line of lines.reverse()) {
      try { return JSON.parse(line.slice(5).trim()); } catch {}
    }
    return null;
  }
  try { return JSON.parse(body); } catch { return null; }
}

async function rpc(method, params) {
  const id = ++requestId;
  const headers = {
    "content-type": "application/json",
    "accept": "application/json, text/event-stream",
    "mcp-protocol-version": protocolVersion,
    // CI-only marker: excluded from CrytoEdge activity analytics.
    // It does not bypass D3 identity or access policy.
    "x-doma-test-client": "1"
  };
  if (sessionId) headers["mcp-session-id"] = sessionId;

  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      signal: AbortSignal.timeout(15000)
    });
  } catch (error) {
    return { observationStatus: "unavailable", reason: error?.message || String(error) };
  }

  if (response.status === 402 || response.status === 401 || response.status === 403) {
    return {
      observationStatus: "blocked-by-policy",
      httpStatus: response.status,
      reason: "D3 or the endpoint policy did not permit a read-only observation. No retry, payment, signature or alternate identity was attempted."
    };
  }
  if (!response.ok) {
    return {
      observationStatus: "unavailable",
      httpStatus: response.status,
      reason: "Production MCP observation returned a non-success status."
    };
  }

  const nextSession = response.headers.get("mcp-session-id");
  if (nextSession) sessionId = nextSession;

  const body = await response.text();
  const message = parseResponse(body, response.headers.get("content-type"));
  if (!message || message.error || message.id !== id) {
    return {
      observationStatus: "unavailable",
      httpStatus: response.status,
      reason: "Production MCP returned an invalid JSON-RPC response."
    };
  }
  return { observationStatus: "observed", result: message.result, httpStatus: response.status };
}

const initialized = await rpc("initialize", {
  protocolVersion,
  capabilities: {},
  clientInfo: { name: "crytoedge-production-observation-ci", version: "1.0.0" }
});

if (initialized.observationStatus !== "observed") {
  process.stdout.write(JSON.stringify({
    ...initialized,
    endpoint,
    testClient: true,
    countsAsVerifiedVisit: false,
    action: "Stopped after the first blocked or unavailable request."
  }, null, 2) + "\n");
  process.exit(0);
}

const serverInfo = initialized.result?.serverInfo || null;
const listed = await rpc("tools/list", {});
if (listed.observationStatus !== "observed") {
  process.stdout.write(JSON.stringify({
    ...listed,
    endpoint,
    serverInfo,
    testClient: true,
    countsAsVerifiedVisit: false,
    action: "Initialize succeeded; tool inventory was not available. No further requests were made."
  }, null, 2) + "\n");
  process.exit(0);
}

const tools = Array.isArray(listed.result?.tools) ? listed.result.tools : [];
const names = tools.map((tool) => String(tool?.name || "")).filter(Boolean);
const expectedNames = Array.isArray(lastObservation?.tools) ? lastObservation.tools : [];
const added = names.filter((name) => !expectedNames.includes(name));
const missing = expectedNames.filter((name) => !names.includes(name));

process.stdout.write(JSON.stringify({
  observationStatus: "observed",
  endpoint,
  serverInfo,
  protocolVersion,
  toolCount: names.length,
  toolNames: names,
  comparisonToRecordedProductionObservation: {
    recordedAt: lastObservation?.checked_at || null,
    recordedToolCount: expectedNames.length,
    added,
    missing,
    matchesRecordedList: added.length === 0 && missing.length === 0
  },
  testClient: true,
  countsAsVerifiedVisit: false,
  note: "Read-only initialize + tools/list only. The x-doma-test-client marker excludes this CI observation from CrytoEdge activity analytics; it does not bypass D3 policy."
}, null, 2) + "\n");
