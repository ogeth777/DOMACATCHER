// D3 DNA-wrapped entry for the CrytoEdge Intelligence MCP Worker.
//
// This wraps the existing Intelligence MCP Worker's fetch handler with the
// official @d3-inc/d3-dna-cloudflare-adapter `withD3Edge()` so that every
// request to /api/intelligence-mcp is checked by the REAL D3 DNA policy
// BEFORE the MCP handler runs. Blocked requests get a 403; payment-required
// requests get a 402 (or the MCP payment result) without reaching the handler.
//
// Why wrap the Intelligence MCP Worker directly:
//   - The Intelligence MCP has its own zone routes
//     (www.crytoedge.xyz/api/intelligence-mcp and .../*) which are MORE
//     specific than the standalone DNA edge Worker's www.crytoedge.xyz/* route.
//     Cloudflare matches most-specific-first, so those paths reach this Worker
//     directly and are NOT intercepted by the standalone DNA edge Worker.
//   - Therefore the Intelligence MCP Worker must run its own DNA check via
//     withD3Edge(). This is the correct placement of withD3Edge() for the
//     9 Intelligence tools.
//
// The main domacatcher-preview Worker (18 Production MCP tools + pages) is
// protected by the standalone DNA edge Worker (workers/d3-dna/worker.js),
// because its runtime is deployed separately and is not built from this repo.
//
// This is the REAL D3 DNA integration. It is DISTINCT from the internal DOMA
// analytics contract (DOMA_ANALYTICS_URL / X-Doma-MCP-Secret) emitted by the
// MCP handlers — that is internal telemetry, not D3 DNA.

import { withD3Edge } from "@d3-inc/d3-dna-cloudflare-adapter";
import baseWorker from "./worker.js";
import { createD3DnaOutcomeObserver } from "../d3-dna/config.js";

const d3EdgeWorker = withD3Edge(baseWorker);
const observeOutcome = createD3DnaOutcomeObserver("domacatcher-intelligence-mcp");

const wrappedWorker = {
  async fetch(request, env, ctx) {
    const startedAt = Date.now();
    const response = await d3EdgeWorker.fetch(request, env, ctx);
    return observeOutcome(request, response, env, startedAt);
  }
};

// withD3Edge wraps the base Worker's fetch: pass-traffic invokes the base
// fetch, block answers 403 before it runs, payment answers 402. Non-fetch
// handlers pass through untouched. The base Worker's env supplies the DNA_*
// config; ORIGIN/ORIGIN_URL are unused since the wrapped handler is the origin.
export default wrappedWorker;
