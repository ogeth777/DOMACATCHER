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
import { D3_DNA_APEX_HOST, D3_DNA_HOST, isD3DnaMarketPath, isD3DnaPulsePath, isD3DnaDiscoveryPath, isD3DnaNavPath } from "./config.js";

const baseWorker = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;
    // Keep apex canonicalization even though the exact apex root route is now
    // wrapped by D3. The request is evaluated first, then redirected to www.
    if (url.hostname === D3_DNA_APEX_HOST && pathname === "/") {
      const target = new URL("https://" + D3_DNA_HOST + "/");
      target.search = url.search;
      return new Response(null, { status: 301, headers: { location: target.toString(), "cache-control": "public, max-age=300" } });
    }
    const bindingName = isD3DnaDiscoveryPath(pathname) ? "ORIGIN_DISCOVERY"
      : isD3DnaMarketPath(pathname, url.hostname) ? "ORIGIN_MARKET"
      : isD3DnaPulsePath(pathname) ? "ORIGIN_PULSE"
      : isD3DnaNavPath(pathname) ? "ORIGIN_NAV"
      : "ORIGIN";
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

// Test-client bypass: requests carrying `x-doma-test-client: 1` are CI and
// verification probes (the same marker the repository handler uses for
// skipTracking). They must reach the origin directly so production endpoints
// can be verified without a D3 policy decision. Real agent traffic never
// carries this header and is always evaluated by the D3 policy gate.
const edgeWorker = {
  async fetch(request, env, ctx) {
    if (request.headers.get("x-doma-test-client") === "1") {
      return baseWorker.fetch(request, env, ctx);
    }
    return d3EdgeWorker.fetch(request, env, ctx);
  }
};

// D3 Reporting API is the authoritative source for trust: verified metrics.
// A policy "pass" is an allow decision, not proof of verified identity.
export default edgeWorker;
