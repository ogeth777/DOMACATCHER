// D3 DNA edge Worker — standalone deployment in front of the CrytoEdge origin.
//
// This is the REAL D3 DNA integration (https://ai.d3.com). It uses the official
// @d3-inc/d3-dna-cloudflare-adapter, which runs the DNA policy check on every
// request BEFORE the origin sees it: extract → policy decision → enforce.
//
// Deployment model (see docs/d3-dna-architecture.md):
//   - This Worker is attached to the zone with a route: www.crytoedge.xyz/*
//   - It proxies pass-traffic to the main domacatcher-preview Worker via a
//     Cloudflare SERVICE binding (ORIGIN), so there is no public hop and DNS
//     records do not change.
//   - Blocked requests get a 403 before the origin runs. Payment-required
//     requests get a 402 (or the MCP payment result) without reaching origin.
//   - Fail-open by default: if the policy call fails, traffic passes (DNA_FAIL_MODE).
//
// This is DISTINCT from the internal DOMA analytics contract
// (DOMA_ANALYTICS_URL / X-Doma-MCP-Secret). DOMA analytics is internal telemetry
// emitted by the MCP handlers; D3 DNA is the edge identity/policy middleware.
// They share no code path and must not be conflated.
//
// Required secret: DNA_API_KEY (the D3 org API key).
// The adapter is a transparent no-op when DNA_API_KEY is unset.

import dnaAdapter from "@d3-inc/d3-dna-cloudflare-adapter";

// The adapter's default export is a complete standalone Worker: it reads the
// DNA_* env vars, calls the D3 policy endpoint for a decision on each request,
// and proxies pass-traffic to the origin. The origin is reached via the ORIGIN
// service binding (a Worker-to-Worker fetch with no public hop).
export default dnaAdapter;
