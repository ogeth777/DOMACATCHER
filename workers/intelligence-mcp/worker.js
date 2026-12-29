// CrytoEdge Intelligence MCP Worker (Cloudflare Workers deployment bundle).
//
// This Worker makes the staged Intelligence MCP service available as a
// standalone Cloudflare Worker at /api/intelligence-mcp. It is a SEPARATE
// Worker from the main domacatcher-preview asset-sync Worker, which deliberately
// does not deploy runtime API code. Deploying this Worker does NOT:
//   - modify the domacatcher-preview Worker, its routes, bindings or secrets
//   - enable ENABLE_INTELLIGENCE_LEDGER (the Ledger remains disabled)
//   - bypass any D3 policy or HTTP 402 handoff
//
// The handler is stateless and read-only. The intel_get_domain_history /
// intel_get_domain_changes tools gracefully degrade to upstream_unavailable /
// no_baseline when the Intelligence Ledger is not enabled; they never fabricate
// history and never bypass payment handoffs.
//
// It imports the Worker-safe server factory from ./server.js (which uses only
// @modelcontextprotocol/server + zod, both Cloudflare-compatible) rather than
// api/intelligence-mcp.js (which adds a Node-only toNodeHandler wrapper).

import { createMcpHandler } from "@modelcontextprotocol/server";
import { AsyncLocalStorage } from "node:async_hooks";
import {
  INTELLIGENCE_TOOL_NAMES,
  createIntelligenceMcpServer
} from "./server.js";
import { DOMA_TEST_CLIENT_HEADER } from "../market-pulse/intelligence-analytics.js";

const requestContext = new AsyncLocalStorage();

export { INTELLIGENCE_TOOL_NAMES, createIntelligenceMcpServer };

function analyticsOptions(env, context) {
  return {
    origin: env?.INTELLIGENCE_ORIGIN || undefined,
    analyticsEndpoint: env?.DOMA_ANALYTICS_URL || undefined,
    analyticsSecret: env?.DOMA_ANALYTICS_SECRET || undefined,
    sessionId: typeof context?.sessionId === "string" ? context.sessionId : null,
    skipTracking: Boolean(context?.skipTracking),
    userAgent: context?.userAgent || null,
    protocolVersion: context?.protocolVersion || null
  };
}

// createMcpHandler returns an object with fetch(Request): Promise<Response>,
// the web-standard shape Cloudflare Workers expect from export default.
const mcpHandler = createMcpHandler((store) => {
  const ctx = store || {};
  return createIntelligenceMcpServer(analyticsOptions(ctx.env || {}, ctx));
});

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Authorization, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID, " + DOMA_TEST_CLIENT_HEADER,
  "Access-Control-Expose-Headers": "MCP-Protocol-Version, MCP-Session-Id",
  "Cache-Control": "no-store"
};

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== "GET" && request.method !== "POST") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { ...CORS_HEADERS, Allow: "GET, POST, OPTIONS" }
      });
    }

    const rawSessionId = request.headers.get("mcp-session-id");
    const rawTestClient = request.headers.get(DOMA_TEST_CLIENT_HEADER);
    const store = {
      env,
      sessionId: typeof rawSessionId === "string" ? rawSessionId : null,
      userAgent: request.headers.get("user-agent"),
      protocolVersion: request.headers.get("mcp-protocol-version"),
      skipTracking: rawTestClient === "1"
    };

    try {
      return await requestContext.run(store, () =>
        mcpHandler.fetch(request)
      );
    } catch (error) {
      console.error("CrytoEdge Intelligence MCP request failed:", error);
      return new Response(
        JSON.stringify({
          error: "MCP request failed",
          message: "The CrytoEdge Intelligence MCP server could not process this request."
        }),
        { status: 500, headers: { "Content-Type": "application/json", ...CORS_HEADERS } }
      );
    }
  }
};
