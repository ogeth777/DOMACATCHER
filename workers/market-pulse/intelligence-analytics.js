import { createHmac } from 'node:crypto';

export const INTELLIGENCE_EVENT_TYPES = Object.freeze([
  "agent_connected",
  "agent_session_started",
  "mcp_tool_called",
  "domain_researched",
  "domain_verification_completed",
  "evidence_retrieved",
  "market_history_queried",
  "market_changes_queried",
  "skill_discovered",
  "api_error"
]);

// The Doma/D3 MCP analytics ingestion contract already used by api/mcp.js.
// Do not invent a second endpoint, header or payload schema.
export const DOMA_MCP_SOURCE = "mcp";
export const DOMA_MCP_PROJECT = "doma-catcher";
export const DOMA_MCP_SECRET_HEADER = "X-Doma-MCP-Secret";
export const DOMA_TEST_CLIENT_HEADER = "x-doma-test-client";

const ALLOWED_EVENTS = new Set(INTELLIGENCE_EVENT_TYPES);
const ALLOWED_NETWORKS = new Set(["mainnet", "testnet"]);

export function buildIntelligenceEvent(input = {}) {
  const eventType = String(input.eventType || "").trim();
  if (!ALLOWED_EVENTS.has(eventType)) {
    throw new TypeError(`Unsupported intelligence event type: ${eventType || "empty"}`);
  }
  const tool = input.tool ? String(input.tool).slice(0, 64) : null;
  const networkRaw = input.network ? String(input.network).trim().toLowerCase() : null;
  const network = networkRaw && ALLOWED_NETWORKS.has(networkRaw) ? networkRaw : null;
  const latencyMs = typeof input.latencyMs === "number" && Number.isFinite(input.latencyMs) && input.latencyMs >= 0
    ? Math.round(input.latencyMs)
    : null;
  const ok = typeof input.ok === "boolean" ? input.ok : null;
  const errorCode = input.errorCode ? String(input.errorCode).slice(0, 64) : null;
  const sessionId = input.sessionId ? String(input.sessionId).slice(0, 128) : null;
  const source = input.source ? String(input.source).slice(0, 64) : DOMA_MCP_SOURCE;
  const timestamp = typeof input.timestamp === "string" && Number.isFinite(Date.parse(input.timestamp))
    ? new Date(Date.parse(input.timestamp)).toISOString()
    : new Date().toISOString();

  return {
    event: eventType,
    timestamp,
    source,
    tool,
    network,
    session_id: sessionId,
    ok,
    latency_ms: latencyMs,
    error_code: errorCode,
    // Only Doma/D3 can verify a visit; CrytoEdge never self-asserts verification.
    d3_verified_visit: false
  };
}

// Mirrors api/mcp.js: only a real MCP-Session-Id may identify a session, and it is
// stored as an HMAC digest. A sessionless request stays null (never a synthetic UUID).
export function hashDomaDistinctId(sessionId, secret) {
  const id = typeof sessionId === "string" ? sessionId : "";
  const key = typeof secret === "string" ? secret : "";
  if (!id || !key) return null;
  return createHmac("sha256", key).update(id).digest("hex");
}

export function toDomaMcpPayload(event, context = {}) {
  const hasSessionId = typeof context.sessionId === "string" && context.sessionId.length > 0;
  const distinctId = hashDomaDistinctId(context.sessionId, context.secret);
  const properties = {
    page: context.page || "/api/intelligence-mcp",
    mcp_project: DOMA_MCP_PROJECT,
    session_attributed: hasSessionId,
    // Honest attribution class: a real MCP-Session-Id was presented, or the
    // call is unattributed. Test clients never reach ingestion at all.
    client_class: hasSessionId ? "mcp_session_attributed" : "mcp_unattributed",
    ...(hasSessionId ? { session_id: distinctId } : {}),
    ...(context.userAgent ? { user_agent: String(context.userAgent).slice(0, 300) } : {}),
    ...(context.protocolVersion ? { protocol_version: String(context.protocolVersion).slice(0, 40) } : {}),
    ...(event.network ? { network: event.network } : {}),
    ...(typeof event.ok === "boolean" ? { ok: event.ok } : {}),
    ...(event.error_code ? { error_code: event.error_code } : {}),
    ...(typeof event.latency_ms === "number" ? { latency_ms: event.latency_ms } : {})
  };
  return {
    event: event.event,
    source: DOMA_MCP_SOURCE,
    tool_name: event.tool,
    distinct_id: distinctId,
    properties
  };
}

export async function emitIntelligenceEvent(eventInput, options = {}) {
  const event = buildIntelligenceEvent(eventInput);
  const endpoint = options.endpoint || options.analyticsEndpoint || process.env.DOMA_ANALYTICS_URL || null;
  const secret = options.secret ?? process.env.DOMA_ANALYTICS_SECRET ?? null;
  const fetchImpl = options.fetchImpl || (typeof fetch === "function" ? fetch : null);

  // Test-client traffic must never be counted as production agent activity.
  if (options.skipTracking || process.env.DOMACATCHER_ANALYTICS_DISABLE === "1") {
    return { status: "skipped", reason: "test_client", event };
  }
  if (!endpoint || !fetchImpl) {
    return { status: "skipped", reason: "analytics_unconfigured", event };
  }

  const usesDomaContract = Boolean(secret) || options.headers || options.legacy !== true;
  const payload = usesDomaContract
    ? toDomaMcpPayload(event, {
      sessionId: options.sessionId || null,
      secret,
      userAgent: options.userAgent || null,
      protocolVersion: options.protocolVersion || null,
      page: options.page || null
    })
    : event;

  try {
    const headers = {
      "content-type": "application/json",
      accept: "application/json",
      ...(secret ? { [DOMA_MCP_SECRET_HEADER]: secret } : {}),
      ...(options.headers || {})
    };
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: options.signal || (typeof AbortSignal !== "undefined" ? AbortSignal.timeout(900) : undefined)
    });
    if (res.status === 402 || res.status === 401 || res.status === 403) {
      return {
        status: "blocked",
        http_status: res.status,
        reason: res.status === 402 ? "payment_required" : "authorization_required",
        event,
        payload
      };
    }
    if (!res.ok) {
      return {
        status: "failed",
        http_status: res.status,
        reason: "upstream_rejected",
        event,
        payload
      };
    }
    return { status: "accepted", http_status: res.status, event, payload };
  } catch (err) {
    return {
      status: "failed",
      reason: String(err?.message || "network_error").slice(0, 120),
      event,
      payload
    };
  }
}
