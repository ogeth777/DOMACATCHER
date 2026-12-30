// DOMA CATCHER MCP server — Node http entry.
//
// The tool registration logic and all Worker-compatible helpers live in
// api/mcp-core.js, which is imported unchanged by the Cloudflare Worker entry
// (workers/main-mcp/worker.js). This file is the thin Node-only wrapper: it
// adapts the SDK's web-standard MCP handler to a Node (req, res) handler via
// toNodeHandler, adds CORS headers, and exposes the same handler shape the
// site's existing Node server expects.

import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import {
  buildServer,
  trackingContextFromRequest
} from './mcp-core.js';

// MCP protocol handler uses the factory form so the same buildServer works on
// Node (toNodeHandler) and Cloudflare Worker (fetch) entries: per-request
// context is derived from mcpCtx.requestInfo, not AsyncLocalStorage.
const mcpHandler = createMcpHandler((mcpCtx) => buildServer(trackingContextFromRequest(mcpCtx?.requestInfo)));
// Keep MCP protocol requests on this protocol-aware handler; page-level edge rules
// must not rewrite initialize, tools/list, or JSON-RPC responses.
const nodeHandler = toNodeHandler(mcpHandler);

export { buildServer, trackingContextFromRequest };

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID');
    res.setHeader('Access-Control-Expose-Headers', 'MCP-Protocol-Version, MCP-Session-Id');
    res.setHeader('Cache-Control', 'no-store');

    if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
    }

    if (req.method !== 'GET' && req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST, OPTIONS');
        res.setHeader('Content-Type', 'application/json');
        res.statusCode = 405;
        res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null }));
        return;
    }

    try {
        await nodeHandler(req, res);
    } catch (error) {
        console.error('DOMA CATCHER MCP request failed:', error);
        if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
                error: 'MCP request failed',
                message: 'The DOMA CATCHER MCP server could not process this request.'
            }));
        }
        else {
            try { res.end(); } catch { /* response already partially sent; nothing safe to do */ }
        }
    }
}
