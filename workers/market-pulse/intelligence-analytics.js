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
  const source = input.source ? String(input.source).slice(0, 64) : "intelligence_mcp";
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

export async function emitIntelligenceEvent(eventInput, options = {}) {
  const event = buildIntelligenceEvent(eventInput);
  const endpoint = options.endpoint || null;
  const fetchImpl = options.fetchImpl || (typeof fetch === "function" ? fetch : null);
  if (!endpoint || !fetchImpl) {
    return { status: "skipped", reason: "analytics_unconfigured", event };
  }
  try {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        ...(options.headers || {})
      },
      body: JSON.stringify(event)
    });
    if (res.status === 402 || res.status === 401 || res.status === 403) {
      return {
        status: "blocked",
        http_status: res.status,
        reason: res.status === 402 ? "payment_required" : "authorization_required",
        event
      };
    }
    if (!res.ok) {
      return {
        status: "failed",
        http_status: res.status,
        reason: "upstream_rejected",
        event
      };
    }
    return { status: "accepted", http_status: res.status, event };
  } catch (err) {
    return {
      status: "failed",
      reason: String(err?.message || "network_error").slice(0, 120),
      event
    };
  }
}
