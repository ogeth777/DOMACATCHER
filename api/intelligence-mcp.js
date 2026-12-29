import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { AsyncLocalStorage } from 'node:async_hooks';
import * as z from 'zod/v4';
import {
  INTELLIGENCE_TOOL_NAMES,
  createIntelligenceToolHandlers
} from '../workers/market-pulse/intelligence-tools.js';
import { DOMA_TEST_CLIENT_HEADER } from '../workers/market-pulse/intelligence-analytics.js';

const requestContext = new AsyncLocalStorage();

export { INTELLIGENCE_TOOL_NAMES, createIntelligenceToolHandlers };

export function createIntelligenceMcpServer(options = {}) {
  const server = new McpServer({
    name: 'crytoedge-intelligence-mcp',
    version: '1.0.0'
  });
  const handlers = createIntelligenceToolHandlers(options);

  server.registerTool(
    'intel_get_domain_current',
    {
      description: 'Retrieve current public DNS, RDAP and DNS-security intelligence for a domain without storing a new snapshot.',
      inputSchema: {
        domain: z.string().min(1).max(253).describe('Public hostname only, e.g. example.com')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    handlers.intel_get_domain_current
  );

  server.registerTool(
    'intel_get_domain_history',
    {
      description: 'Retrieve paginated historical snapshots for a domain from the CrytoEdge Intelligence Ledger.',
      inputSchema: {
        domain: z.string().min(1).max(253).describe('Public hostname only, e.g. example.com'),
        limit: z.number().int().min(1).max(100).optional().describe('Page size (1-100, default 20)'),
        cursor: z.string().min(1).optional().describe('Opaque pagination cursor from a previous response')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    handlers.intel_get_domain_history
  );

  server.registerTool(
    'intel_get_domain_changes',
    {
      description: 'Retrieve paginated facet change events for a domain since a snapshot_id or ISO 8601 UTC timestamp.',
      inputSchema: {
        domain: z.string().min(1).max(253).describe('Public hostname only, e.g. example.com'),
        since: z.string().min(1).describe('snapshot_id (snap_...) or ISO 8601 UTC timestamp'),
        limit: z.number().int().min(1).max(100).optional().describe('Page size (1-100, default 20)'),
        cursor: z.string().min(1).optional().describe('Opaque pagination cursor from a previous response')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    handlers.intel_get_domain_changes
  );

  server.registerTool(
    'intel_verify_domain',
    {
      description: 'Cross-check normalized DNS, RDAP and DNSSEC observations with explicit classifications (match, mismatch, partial_match, insufficient_data, unavailable, incomplete) and provenance caveats.',
      inputSchema: {
        domain: z.string().min(1).max(253).describe('Public hostname only, e.g. example.com'),
        max_skew_seconds: z.number().int().min(60).max(604800).optional().describe('Maximum allowed timestamp skew in seconds (default 86400)')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    handlers.intel_verify_domain
  );

  server.registerTool(
    'intel_get_evidence',
    {
      description: 'Retrieve an immutable observation receipt from the Intelligence Ledger by Evidence ID (obs_<40 hex>).',
      inputSchema: {
        id: z.string().regex(/^obs_[a-f0-9]{40}$/).describe('CrytoEdge Evidence ID (obs_ followed by 40 lowercase hex characters)')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    handlers.intel_get_evidence
  );

  server.registerTool(
    'intel_research_domain',
    {
      description: 'Run a read-only (default) public domain research query. Set store:true only to persist the snapshot in the shared public ledger.',
      inputSchema: {
        domain: z.string().min(1).max(253).describe('Public hostname only, e.g. example.com'),
        store: z.boolean().optional().describe('Whether to store the observation in the shared public ledger (default false)')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    handlers.intel_research_domain
  );

  server.registerTool(
    'intel_get_market_current',
    {
      description: 'Retrieve latest persisted Doma aggregate market metrics for mainnet or testnet from the Intelligence Ledger.',
      inputSchema: {
        network: z.enum(['mainnet', 'testnet']).describe('Doma network: mainnet or testnet')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    handlers.intel_get_market_current
  );

  server.registerTool(
    'intel_get_market_history',
    {
      description: 'Retrieve paginated historical Doma aggregate market observations for mainnet or testnet.',
      inputSchema: {
        network: z.enum(['mainnet', 'testnet']).describe('Doma network: mainnet or testnet'),
        limit: z.number().int().min(1).max(100).optional().describe('Page size (1-100, default 20)'),
        cursor: z.string().min(1).optional().describe('Opaque pagination cursor from a previous response')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    handlers.intel_get_market_history
  );

  server.registerTool(
    'intel_get_market_changes',
    {
      description: 'Retrieve paginated Doma aggregate market change events for mainnet or testnet.',
      inputSchema: {
        network: z.enum(['mainnet', 'testnet']).describe('Doma network: mainnet or testnet'),
        limit: z.number().int().min(1).max(100).optional().describe('Page size (1-100, default 20)'),
        cursor: z.string().min(1).optional().describe('Opaque pagination cursor from a previous response')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    handlers.intel_get_market_changes
  );

  return server;
}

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
    res.statusCode = 405;
    res.end('Method Not Allowed');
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
