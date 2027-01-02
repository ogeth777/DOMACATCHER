// Read-only /api/domain-intel handler served by the D3 DNA edge Worker
// after the policy decision.
//
// Why local to the edge Worker: the legacy domacatcher-preview origin bundle
// that historically served this REST path is not built from this repository,
// while this edge Worker is. Serving the snapshot here — from the same
// repo-built domain-intelligence source as the MCP tools — ensures the
// RDAP-isolation fix actually reaches production: a partial RDAP failure
// returns HTTP 200 with DNS evidence plus rdap.found=false and an explicit
// reason, instead of a whole-endpoint 502. The successful-response shape is
// the historical REST contract: { ok: true, ...snapshot }.

import { getDomainSnapshot, isDomainInputError } from "../../docs/cloudflare/domain-intelligence-source/domain-intelligence.js";

const DOMAIN_INTEL_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Content-Type",
  "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
  "X-Content-Type-Options": "nosniff"
};

function domainIntelJson(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...DOMAIN_INTEL_HEADERS,
      "Content-Type": "application/json",
      ...extraHeaders
    }
  });
}

export async function handleDomainIntelRequest(request) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: DOMAIN_INTEL_HEADERS });
  }
  if (request.method !== "GET") {
    return domainIntelJson(
      { ok: false, error: "Method Not Allowed", allowed: ["GET", "OPTIONS"] },
      405,
      { Allow: "GET, OPTIONS" }
    );
  }

  const url = new URL(request.url);
  const domain = url.searchParams.get("domain") || "";
  const rawTypes = url.searchParams.getAll("type");
  // No type parameter keeps the snapshot default (A/AAAA/MX/NS/TXT). A present
  // but empty/comma-only type list is passed through as [] so the shared
  // validator rejects it as a 400, matching the historical REST handler.
  const recordTypes = rawTypes.length
    ? rawTypes.flatMap((value) => String(value).split(",")).filter(Boolean)
    : undefined;

  try {
    const snapshot = await getDomainSnapshot(domain, recordTypes);
    return domainIntelJson({ ok: true, ...snapshot }, 200);
  } catch (error) {
    if (isDomainInputError(error)) {
      return domainIntelJson({ ok: false, error: error.message }, 400);
    }
    return domainIntelJson({ ok: false, error: "Domain intelligence lookup failed. Retry later." }, 502);
  }
}
