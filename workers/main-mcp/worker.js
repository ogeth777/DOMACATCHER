// DOMA CATCHER main MCP server — Cloudflare Worker entry.
//
// Serves the full 15-tool DOMA CATCHER MCP server (get_game_overview,
// search_domain_catalog, lookup_domain_dns, ... audit_domain_dns_security)
// as a stateless Cloudflare Worker at /api/mcp. The tool registration logic
// and all Worker-compatible helpers are imported unchanged from
// api/mcp-core.js (shared with the Node http handler). No AsyncLocalStorage,
// no node:fs, no toNodeHandler — per-request context is derived from
// mcpCtx.requestInfo, matching the intelligence-mcp Worker pattern.
//
// CORS headers are applied post-response because the MCP SDK returns its own
// Response for successful requests which does not carry our headers.

import { createMcpHandler } from "@modelcontextprotocol/server";
import { buildServer, trackingContextFromRequest, getDomaWalletProfile } from "../../api/mcp-core.js";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Authorization, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID, x-doma-test-client",
  "Access-Control-Expose-Headers": "MCP-Protocol-Version, MCP-Session-Id",
  "Cache-Control": "no-store"
};

// Per-request factory: one server instance per request, context from requestInfo.
function makeHandler() {
  return createMcpHandler((mcpCtx) =>
    buildServer(trackingContextFromRequest(mcpCtx?.requestInfo))
  );
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/api/wallet-profile" && request.method === "GET") {
      const walletAddress = url.searchParams.get("wallet") || "";
      if (!/^0x[a-fA-F0-9]{40}$/.test(walletAddress)) {
        return new Response(JSON.stringify({ error: "wallet must be a 0x-prefixed 20-byte EVM address." }), {
          status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
        });
      }
      return new Response(JSON.stringify(getDomaWalletProfile(walletAddress)), {
        status: 200, headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
      });
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== "GET" && request.method !== "POST") {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Method not allowed." },
          id: null
        }),
        {
          status: 405,
          headers: {
            ...CORS_HEADERS,
            Allow: "GET, POST, OPTIONS",
            "Content-Type": "application/json"
          }
        }
      );
    }

    try {
      const handler = makeHandler();
      const response = await handler.fetch(request);
      // Headers is not a plain object: spreading response.headers silently
      // drops every SDK response header, including Content-Type and MCP session
      // headers. Copy it with the Headers API, then apply our CORS/cache policy.
      const headers = new Headers(response.headers);
      for (const [name, value] of Object.entries(CORS_HEADERS)) {
        headers.set(name, value);
      }
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error || "Unknown error");
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32603, message: "DOMA CATCHER MCP request failed." },
          id: null,
          detail: message
        }),
        {
          status: 500,
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
        }
      );
    }
  }
};
