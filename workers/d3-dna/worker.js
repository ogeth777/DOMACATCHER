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
// Verified-visit bridge: when the adapter makes a "pass" decision it decorates
// the response with `x-d3-edge: pass`. This outer wrapper inspects that header
// and, on pass, records a verified-visit row in the agent-feed Worker's D1
// via a service binding (AGENT_FEED). Only "pass" (not "unsampled") counts as
// D3 verification — the D3 edge is the sole verification authority. The write
// is best-effort: failures must never affect the response.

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

// Extract the best-available agent identity from the request headers.
// X-Doma-Agent-Id is the caller-provided random agent identifier; MCP-Session-Id
// identifies the MCP session. Both are optional — the write still records the
// verified visit even without an explicit agent id (the visit itself is the
// verification signal).
function extractAgentIdentity(request) {
  const agentId = request.headers.get("x-doma-agent-id") || null;
  const sessionId = request.headers.get("mcp-session-id") || null;
  const userAgent = request.headers.get("user-agent") || null;
  const url = new URL(request.url);
  return {
    agentId,
    sessionId,
    path: url.pathname,
    userAgent,
    sourceHost: url.host
  };
}

// Fire a verified-visit ingest to the agent-feed Worker. Best-effort: any
// error is swallowed because recording a verified visit must never fail the
// request or affect the response returned to the client.
async function recordVerifiedVisit(request, env, ctx) {
  try {
    const agentFeed = env.AGENT_FEED;
    const secret = env.VERIFIED_VISIT_SECRET;
    if (!agentFeed || typeof agentFeed.fetch !== "function") return;
    if (!secret) return;
    const identity = extractAgentIdentity(request);
    const response = await agentFeed.fetch(
      new Request("https://agent-feed.invalid/ingest/verified-visit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Doma-Verified-Secret": secret
        },
        body: JSON.stringify({
          agent_id: identity.agentId,
          session_id: identity.sessionId,
          path: identity.path,
          user_agent: identity.userAgent,
          source_host: identity.sourceHost
        })
      })
    );
    if (!response.ok) {
      console.error("Verified-visit ingest rejected", response.status);
    }
  } catch (error) {
    console.error("Verified-visit ingest failed", String(error && error.message || error));
  }
}

export default {
  async fetch(request, env, ctx) {
    const response = await d3EdgeWorker.fetch(request, env, ctx);
    // Only a D3 "pass" decision counts as a verified visit. "unsampled" means
    // no policy decision was made — the request passed through without
    // verification, so it must not be recorded.
    if (response.headers.get("x-d3-edge") === "pass") {
      ctx.waitUntil(recordVerifiedVisit(request, env, ctx));
    }
    return response;
  }
};
