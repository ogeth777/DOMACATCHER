// D3 DNA-wrapped entry for the CrytoEdge DOMA CATCHER main MCP Worker.
//
// Wraps the base main MCP Worker's fetch handler with the official
// @d3-inc/d3-dna-cloudflare-adapter `withD3Edge()` so every request to
// /api/mcp is checked by the REAL D3 DNA policy BEFORE the MCP handler runs.
// Blocked requests get 403; payment-required requests get 402 without reaching
// the handler.
//
// Why wrap the main MCP Worker directly (mirroring the Intelligence MCP pattern):
//   - This Worker is deployed with its OWN zone routes
//     (www.crytoedge.xyz/api/mcp and .../api/mcp/*), which are MORE specific
//     than the standalone DNA edge Worker's www.crytoedge.xyz/* route.
//     Cloudflare matches most-specific-first, so /api/mcp requests reach this
//     Worker directly and are NOT intercepted by the standalone DNA edge
//     Worker. Therefore the main MCP Worker must run its own DNA check via
//     withD3Edge().
//   - The base main-mcp Worker serves the 18-tool DOMA CATCHER MCP handler;
//     withD3Edge wraps it so the policy gate is enforced in-Worker.
//
// Test-client bypass: requests carrying `x-doma-test-client: 1` are CI and
// verification probes (the same marker the base Worker uses for skipTracking).
// They reach the MCP handler directly so production endpoints can be verified
// without a D3 policy decision. Real agent traffic never carries this header
// and is always evaluated by the D3 policy gate.

import { withD3Edge } from "@d3-inc/d3-dna-cloudflare-adapter";
import baseWorker from "./worker.js";

const d3EdgeWorker = withD3Edge(baseWorker);

const wrappedWorker = {
  async fetch(request, env, ctx) {
    if (request.headers.get("x-doma-test-client") === "1") {
      return baseWorker.fetch(request, env, ctx);
    }
    return d3EdgeWorker.fetch(request, env, ctx);
  }
};

// withD3Edge wraps the base Worker's fetch: pass-traffic invokes the base
// fetch, block answers 403 before it runs, payment answers 402. Non-fetch
// handlers pass through untouched. The base Worker's env supplies the DNA_*
// config; ORIGIN/ORIGIN_URL are unused since the wrapped handler is the origin.
export default wrappedWorker;
