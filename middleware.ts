
import {
  createD3Middleware,
  config as dnaConfig
} from '@d3-inc/d3-dna-vercel-middleware';

export default createD3Middleware();

// MCP has its own protocol-aware D3 wrapper in api/mcp.js.
// Exclude it here so generic page pricing cannot turn initialize/tools/list into HTTP 402.
export const config = {
  ...dnaConfig,
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/mcp).*)'],
  runtime: 'nodejs'
};
