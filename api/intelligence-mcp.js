import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { AsyncLocalStorage } from 'node:async_hooks';
import { DOMA_TEST_CLIENT_HEADER } from '../workers/market-pulse/intelligence-analytics.js';
import {
  INTELLIGENCE_TOOL_NAMES,
  createIntelligenceToolHandlers,
  createIntelligenceMcpServer
} from '../workers/intelligence-mcp/server.js';

const requestContext = new AsyncLocalStorage();

export { INTELLIGENCE_TOOL_NAMES, createIntelligenceToolHandlers, createIntelligenceMcpServer };

// The Doma/D3 MCP analytics contract is the one already used by api/mcp.js:
// DOMA_ANALYTICS_URL + DOMA_ANALYTICS_SECRET with the X-Doma-MCP-Secret header.
// No credentials are hardcoded and no alternate endpoint is invented.
function analyticsOptions() {
  const url = process.env.DOMA_ANALYTICS_URL || null;
  const secret = process.env.DOMA_ANALYTICS_SECRET || null;
  const context = requestContext.getStore() || {};
  return {
    origin: process.env.INTELLIGENCE_ORIGIN || undefined,
    analyticsEndpoint: url || undefined,
    analyticsSecret: secret || undefined,
    sessionId: typeof context.sessionId === 'string' ? context.sessionId : null,
    skipTracking: Boolean(context.skipTracking),
    userAgent: context.userAgent || null,
    protocolVersion: context.protocolVersion || null
  };
}

const nodeHandler = toNodeHandler(createMcpHandler(() => createIntelligenceMcpServer(analyticsOptions())));

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID, ' + DOMA_TEST_CLIENT_HEADER);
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
    const rawSessionId = req.headers['mcp-session-id'];
    const sessionId = Array.isArray(rawSessionId) ? rawSessionId[0] : rawSessionId;
    const rawTestClient = req.headers[DOMA_TEST_CLIENT_HEADER];
    const testClient = Array.isArray(rawTestClient) ? rawTestClient[0] : rawTestClient;
    await requestContext.run({
      sessionId: typeof sessionId === 'string' ? sessionId : null,
      userAgent: req.headers['user-agent'] || null,
      protocolVersion: req.headers['mcp-protocol-version'] || null,
      skipTracking: testClient === '1'
    }, () => nodeHandler(req, res));
  } catch (error) {
    console.error('CrytoEdge Intelligence MCP request failed:', error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        error: 'MCP request failed',
        message: 'The CrytoEdge Intelligence MCP server could not process this request.'
      }));
    }
  }
}
