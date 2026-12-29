import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { AsyncLocalStorage } from 'node:async_hooks';
import * as z from 'zod/v4';
import { DOMA_TEST_CLIENT_HEADER } from '../workers/market-pulse/intelligence-analytics.js';

export const MARKET_TOOL_NAMES = [
  'domains.search.v1',
  'tokens.fractional.v1',
  'marketplace.listings.v1',
  'intelligence.snapshot.v1',
  'intelligence.history.v1',
  'intelligence.daily-report.v1',
  'intelligence.weekly-report.v1',
  'intelligence.rolling-30-day-report.v1',
  'intelligence.health.v1'
];

const requestContext = new AsyncLocalStorage();

// Normalize the configured market origin. Production uses the deployed Doma
// Market Worker; tests point MARKET_ORIGIN at a controlled local server.
function marketOrigin() {
  const configured = process.env.MARKET_ORIGIN || 'https://www.crytoedge.xyz';
  return configured.replace(/\/+$/, '');
}

async function getJson(path) {
  const response = await fetch(marketOrigin() + path, {
    headers: { accept: 'application/json', 'cache-control': 'no-cache' },
    redirect: 'follow'
  });
  if (!response.ok) {
    const error = new Error('Market route ' + path + ' returned HTTP ' + response.status);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function textResult(data) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    structuredContent: data
  };
}

export function createMarketMcpServer(options = {}) {
  const server = new McpServer({
    name: 'crytoedge-doma-market-mcp',
    version: '1.1.0'
  });

  // Live catalogue: the three read-only Doma market queries.
  server.registerTool(
    'domains.search.v1',
    {
      description: "Search Doma's live tokenized-domain catalogue with optional name, TLD and pagination filters.",
      inputSchema: {
        name: z.string().min(1).max(253).optional().describe('Substring to match against domain names'),
        tlds: z.array(z.string().min(1).max(64)).max(50).optional().describe('Restrict results to these TLDs (e.g. [".eth", ".xyz"])'),
        skip: z.number().int().min(0).optional().describe('Number of results to skip (default 0)'),
        take: z.number().int().min(1).max(100).optional().describe('Number of results to return (default 20, max 100)')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    async (args) => {
      const params = new URLSearchParams();
      if (args.name) params.set('name', args.name);
      if (args.tlds && args.tlds.length) params.set('tlds', args.tlds.join(','));
      if (args.skip !== undefined) params.set('skip', String(args.skip));
      if (args.take !== undefined) params.set('take', String(args.take));
      const query = params.toString();
      const data = await getJson('/api/market/domains' + (query ? '?' + query : ''));
      return textResult(data);
    }
  );

  server.registerTool(
    'tokens.fractional.v1',
    {
      description: 'List fractional Doma domain tokens with market price, FDV, volume, liquidity, holders and launch status.',
      inputSchema: {
        skip: z.number().int().min(0).optional().describe('Number of results to skip (default 0)'),
        take: z.number().int().min(1).max(100).optional().describe('Number of results to return (default 20, max 100)')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    async (args) => {
      const params = new URLSearchParams();
      if (args.skip !== undefined) params.set('skip', String(args.skip));
      if (args.take !== undefined) params.set('take', String(args.take));
      const query = params.toString();
      const data = await getJson('/api/market/tokens' + (query ? '?' + query : ''));
      return textResult(data);
    }
  );

  server.registerTool(
    'marketplace.listings.v1',
    {
      description: 'List active real marketplace listings with SLD, TLD and pagination filters.',
      inputSchema: {
        sld: z.string().min(1).max(253).optional().describe('Exact SLD to match'),
        tlds: z.array(z.string().min(1).max(64)).max(50).optional().describe('Restrict results to these TLDs'),
        skip: z.number().int().min(0).optional().describe('Number of results to skip (default 0)'),
        take: z.number().int().min(1).max(100).optional().describe('Number of results to return (default 20, max 100)')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    async (args) => {
      const params = new URLSearchParams();
      if (args.sld) params.set('sld', args.sld);
      if (args.tlds && args.tlds.length) params.set('tlds', args.tlds.join(','));
      if (args.skip !== undefined) params.set('skip', String(args.skip));
      if (args.take !== undefined) params.set('take', String(args.take));
      const query = params.toString();
      const data = await getJson('/api/market/listings' + (query ? '?' + query : ''));
      return textResult(data);
    }
  );

  // Captured intelligence: snapshot, history and reports over the Pulse routes.
  server.registerTool(
    'intelligence.snapshot.v1',
    {
      description: 'Get the latest source-backed daily Doma Market Pulse snapshot with capture and source timestamps.',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    async () => textResult(await getJson('/api/pulse'))
  );

  server.registerTool(
    'intelligence.history.v1',
    {
      description: 'Retrieve up to 30 days of captured Market Pulse snapshots with explicit coverage and missing dates.',
      inputSchema: {
        days: z.number().int().min(1).max(30).optional().describe('Number of days to return (default 14, max 30)')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    async (args) => {
      const params = new URLSearchParams();
      if (args.days !== undefined) params.set('days', String(args.days));
      const query = params.toString();
      return textResult(await getJson('/api/pulse-history' + (query ? '?' + query : '')));
    }
  );

  server.registerTool(
    'intelligence.daily-report.v1',
    {
      description: 'Get the latest daily Doma Market Pulse report with provenance and previous-snapshot comparison.',
      inputSchema: {
        days: z.number().int().min(1).max(30).optional().describe('Comparison window in days (default 2)')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    async (args) => {
      const params = new URLSearchParams();
      if (args.days !== undefined) params.set('days', String(args.days));
      const query = params.toString();
      return textResult(await getJson('/api/pulse-daily-report' + (query ? '?' + query : '')));
    }
  );

  server.registerTool(
    'intelligence.weekly-report.v1',
    {
      description: 'Get the rolling seven-day Doma Market Pulse report with coverage, missing dates and observed changes.',
      inputSchema: {
        days: z.number().int().min(1).max(30).optional().describe('Window in days (default 7)')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    async (args) => {
      const params = new URLSearchParams();
      if (args.days !== undefined) params.set('days', String(args.days));
      const query = params.toString();
      return textResult(await getJson('/api/pulse-weekly-report' + (query ? '?' + query : '')));
    }
  );

  server.registerTool(
    'intelligence.rolling-30-day-report.v1',
    {
      description: 'Get the rolling 30-day Doma Market Pulse report with coverage, missing dates and observed changes.',
      inputSchema: {
        days: z.number().int().min(1).max(30).optional().describe('Window in days (default 30)')
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    async (args) => {
      const params = new URLSearchParams();
      if (args.days !== undefined) params.set('days', String(args.days));
      const query = params.toString();
      return textResult(await getJson('/api/pulse-monthly-report' + (query ? '?' + query : '')));
    }
  );

  server.registerTool(
    'intelligence.health.v1',
    {
      description: 'Check availability of the live Doma source, the latest captured snapshot and the weekly/monthly reports.',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    async () => textResult(await getJson('/api/market-mcp-health'))
  );

  return server;
}

const nodeHandler = toNodeHandler(createMcpHandler(() => createMarketMcpServer()));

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
    await requestContext.run(
      {
        sessionId: typeof sessionId === 'string' ? sessionId : null,
        userAgent: req.headers['user-agent'] || null,
        protocolVersion: req.headers['mcp-protocol-version'] || null,
        skipTracking: testClient === '1'
      },
      () => nodeHandler(req, res)
    );
  } catch (error) {
    console.error('CrytoEdge Doma Market MCP request failed:', error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        error: 'MCP request failed',
        message: 'The CrytoEdge Doma Market MCP server could not process this request.'
      }));
    }
  }
}
