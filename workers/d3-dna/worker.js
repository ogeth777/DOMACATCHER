// D3 DNA edge Worker — standalone policy gate in front of CrytoEdge origins.
//
// The official D3 adapter runs before this dispatcher's fetch handler. On a
// policy pass, requests are sent over Worker service bindings (never a public
// HTTP hop):
//   - the main site and /api/mcp go to ORIGIN (domacatcher-preview);
//   - /api/market-mcp* goes to ORIGIN_MARKET (crytoedge-doma-market).
//
// The Market MCP route is deliberately more specific than the existing
// www.crytoedge.xyz/api/market* route. Other Market REST routes are not claimed
// as D3-protected by this Worker. Intelligence MCP has its own withD3Edge()
// wrapper because its route is more specific than the site-wide edge route.
//
// Block/payment decisions happen before either origin binding is invoked.
// DNA_API_KEY is a Worker secret; without it the adapter is a transparent
// no-op, so the deploy script refuses to attach either production route.
//
import { withD3Edge } from "@d3-inc/d3-dna-cloudflare-adapter";
import { isD3DnaMarketPath } from "./config.js";

const baseWorker = {
  async fetch(request, env) {
    const pathname = new URL(request.url).pathname;
    const bindingName = isD3DnaMarketPath(pathname) ? "ORIGIN_MARKET" : "ORIGIN";
    const origin = env[bindingName];
    if (!origin || typeof origin.fetch !== "function") {
      return new Response("CrytoEdge origin service binding is unavailable.", {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }
      });
    }
    return origin.fetch(request);
  }
};

const d3EdgeWorker = withD3Edge(baseWorker);

// D3 Reporting API is the authoritative source for trust: verified metrics.
// A policy "pass" is an allow decision, not proof of verified identity.
export default d3EdgeWorker;
