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
// Cloudflare Workers runtime compatibility:
//   - No node:async_hooks / AsyncLocalStorage. The MCP handler factory receives
//     McpRequestContext (era, authInfo, requestInfo) from the SDK per request;
//     we read session/test-client headers from ctx.requestInfo and pass env via
//     the per-request closure. This avoids the nodejs_compat flag requirement.
//   - Only @modelcontextprotocol/server + zod, both pure JS and Worker-compatible.
//   - No D1/KV bindings required (stateless).

import { createMcpHandler } from "@modelcontextprotocol/server";
import {
  INTELLIGENCE_TOOL_NAMES,
  createIntelligenceMcpServer
} from "./server.js";
import { DOMA_TEST_CLIENT_HEADER } from "../market-pulse/intelligence-analytics.js";

export { INTELLIGENCE_TOOL_NAMES, createIntelligenceMcpServer };

function analyticsOptions(env, ctx) {
  return {
    origin: env?.INTELLIGENCE_ORIGIN || undefined,
    analyticsEndpoint: env?.DOMA_ANALYTICS_URL || undefined,
    analyticsSecret: env?.DOMA_ANALYTICS_SECRET || undefined,
    sessionId: typeof ctx?.sessionId === "string" ? ctx.sessionId : null,
    skipTracking: Boolean(ctx?.skipTracking),
    userAgent: ctx?.userAgent || null,
    protocolVersion: ctx?.protocolVersion || null
  };
}

// The factory runs per-request (the SDK calls it for each inbound request).
// env is captured in the closure; request headers come from ctx.requestInfo.
function makeHandler(env) {
  return createMcpHandler((mcpCtx) => {
    const request = mcpCtx?.requestInfo;
    const sessionId = request?.headers?.get("mcp-session-id") || null;
    const testClient = request?.headers?.get(DOMA_TEST_CLIENT_HEADER);
    const userAgent = request?.headers?.get("user-agent") || null;
    const protocolVersion = request?.headers?.get("mcp-protocol-version") || null;
    return createIntelligenceMcpServer(analyticsOptions(env, {
      sessionId: typeof sessionId === "string" ? sessionId : null,
      skipTracking: testClient === "1",
      userAgent,
      protocolVersion
    }));
  });
}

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
      return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null }), {
        status: 405,
        headers: { ...CORS_HEADERS, Allow: "GET, POST, OPTIONS", "Content-Type": "application/json" }
      });
    }

    try {
    const handler = makeHandler(env);
    const response = await handler.fetch(request);
    // The MCP SDK returns its own Response for successful requests, which does
    // NOT carry our CORS headers (and sets its own cache-control). Override with
    // our CORS + no-store policy so browser-based cross-origin MCP clients are
    // not blocked and MCP responses are never cached.
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(CORS_HEADERS)) {
      headers.set(key, value);
    }
    return new Response(response.body, { status: response.status, headers });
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
