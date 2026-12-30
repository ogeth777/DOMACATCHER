import { INTELLIGENCE_TOOL_NAMES } from './intelligence-tools.js';

// The supported read-only analytics retrieval surface is the existing DOMA CATCHER
// Agent Activity Feed Worker (D1-backed). It reports MCP tool calls, identified
// sessions and stable client IDs. D3 verified-request metrics are sourced only
// from the D3 Reporting API; edge policy passes are not verified identities. Per-call
// latency and failure reasons are still not available from the feed.
export const AGENT_FEED_DEFAULT_BASE_URL = 'https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev';

export const AGENT_ANALYTICS_WINDOWS = Object.freeze([
  { id: '24h', days: 1, label: 'Last 24 hours' },
  { id: '7d', days: 7, label: 'Last 7 days' },
  { id: '30d', days: 30, label: 'Last 30 days' }
]);

export const AGENT_FEED_ENDPOINTS = Object.freeze([
  'overview',
  'daily',
  'tools',
  'retention',
  'activity'
]);

// D3 verified statistics come from the agent-feed /d3-verified endpoint, which
// calls the D3 Reporting API. This is the authoritative source for trust:
// verified metrics; no local bridge table is involved.
export const AGENT_FEED_D3_ENDPOINT = 'd3-verified';

export const INTELLIGENCE_TOOL_CATEGORIES = Object.freeze({
  domain_research: ['intel_get_domain_current', 'intel_research_domain'],
  verification: ['intel_verify_domain'],
  evidence: ['intel_get_evidence', 'intel_get_domain_history', 'intel_get_domain_changes'],
  market: ['intel_get_market_current', 'intel_get_market_history', 'intel_get_market_changes']
});

export function classifyIntelligenceTool(toolName) {
  const name = String(toolName || '');
  if (!INTELLIGENCE_TOOL_NAMES.includes(name)) return 'other';
  for (const [category, tools] of Object.entries(INTELLIGENCE_TOOL_CATEGORIES)) {
    if (tools.includes(name)) return category;
  }
  return 'other';
}

export function isAllowedFeedBaseUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

async function feedGet(baseUrl, path, days, fetchImpl, signal) {
  const url = new URL(baseUrl);
  url.pathname = path;
  if (days) url.searchParams.set('days', String(days));
  const res = await fetchImpl(url.toString(), {
    headers: { accept: 'application/json' },
    signal
  });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = null; }
  return { ok: res.ok, status: res.status, body };
}

function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function toolRow(row) {
  const toolName = String(row?.tool_name || '');
  return {
    tool: toolName,
    calls: num(row?.calls),
    identifiedSessions: num(row?.identified_sessions),
    stableClientIds: num(row?.stable_client_ids),
    lastCalledAt: row?.last_called_at ? String(row.last_called_at) : null,
    category: classifyIntelligenceTool(toolName),
    isIntelligenceTool: INTELLIGENCE_TOOL_NAMES.includes(toolName)
  };
}

function unavailable(reason) {
  return {
    ok: false,
    unavailableReason: reason,
    windowDays: null,
    observed: null,
    returnSignals: null,
    daily: [],
    tools: [],
    activity: [],
    unavailable: {
      latency: 'The supported Agent Activity Feed does not expose per-call latency.',
      failures: 'The supported Agent Activity Feed does not expose failure reasons or error counts.',
      d3VerifiedVisits: 'D3 verified request counts are available from the D3 Reporting API only; local bridge rows are not authoritative.'
    }
  };
}

export function normalizeAgentAnalytics(raw) {
  if (!raw || raw.ok !== true) return unavailable('analytics_unavailable');
  const overview = raw.overview?.observed || {};
  const retention = raw.overview?.returnSignals || {};
  const tools = Array.isArray(raw.tools?.tools) ? raw.tools.tools.map(toolRow) : [];
  const byCategory = { domain_research: 0, verification: 0, evidence: 0, market: 0, other: 0 };
  for (const row of tools) byCategory[row.category] = (byCategory[row.category] || 0) + row.calls;

  return {
    ok: true,
    unavailableReason: null,
    windowDays: num(raw.overview?.windowDays) || num(raw.daily?.windowDays) || null,
    observed: {
      mcpToolCalls: num(overview.mcpToolCalls),
      identifiedMcpSessions: num(overview.identifiedMcpSessions),
      mcpCallsWithoutSessionId: num(overview.mcpCallsWithoutSessionId),
      browserApiActions: num(overview.browserApiActions),
      aggregatePageViews: num(overview.aggregatePageViews)
    },
    returnSignals: {
      mcpSessionsObserved: num(retention.mcpSessionsObserved),
      mcpSessionsSeenOnMultipleUtcDays: num(retention.mcpSessionsSeenOnMultipleUtcDays),
      stableClientIdsObserved: num(retention.stableClientIdsObserved),
      stableClientIdsSeenOnMultipleUtcDays: num(retention.stableClientIdsSeenOnMultipleUtcDays)
    },
    // "Unique agents" is only available as keyed stable-client-ID hashes, and only
    // when callers send X-Doma-Agent-Id. Never present it as a verified agent count.
    uniqueAgents: {
      value: num(retention.stableClientIdsObserved),
      basis: 'stable_client_ids',
      note: 'Distinct keyed hashes derived from caller-provided random X-Doma-Agent-Id values; unattributed callers are not counted.'
    },
    agentSessions: {
      value: num(retention.mcpSessionsObserved),
      identifiedMcpSessions: num(overview.identifiedMcpSessions),
      callsWithoutSessionId: num(overview.mcpCallsWithoutSessionId),
      note: 'Distinct non-null MCP session hashes; a session is not a verified autonomous agent.'
    },
    toolUsage: {
      total: tools.reduce((sum, row) => sum + row.calls, 0),
      intelligenceToolCalls: tools.filter((row) => row.isIntelligenceTool).reduce((sum, row) => sum + row.calls, 0),
      byCategory,
      tools
    },
    daily: Array.isArray(raw.daily?.daily) ? raw.daily.daily : [],
    activity: Array.isArray(raw.activity?.activity) ? raw.activity.activity : [],
    // d3Verified: authoritative D3 Reporting API statistics (24h/7d/30d
    // verified request counts, unique agents, daily breakdown, last request).
    // These are D3's own figures — never inferred from local MCP/browser data.
    d3Verified: (raw.d3Verified && raw.d3Verified.ok === true)
      ? {
          available: true,
          source: 'd3-reporting-api',
          host: raw.d3Verified.host || null,
          windows: raw.d3Verified.windows || {},
          daily: Array.isArray(raw.d3Verified.daily) ? raw.d3Verified.daily : [],
          lastVerifiedRequest: raw.d3Verified.lastVerifiedRequest || null,
          reason: raw.d3Verified.measurement || 'D3 verified requests from the D3 Reporting API.'
        }
      : null,
    // d3VerifiedVisits: the /overview endpoint reports this field as
    // unavailable — D3 verified request totals come only from the D3
    // Reporting API via /d3-verified. Kept separate from the authoritative
    // d3Verified stats above.
    d3VerifiedVisits: (raw.overview?.d3VerifiedVisits && raw.overview.d3VerifiedVisits.available === true)
      ? {
          available: true,
          value: {
            verifiedVisits: num(raw.overview.d3VerifiedVisits.value?.verifiedVisits),
            verifiedAgents: num(raw.overview.d3VerifiedVisits.value?.verifiedAgents),
            verifiedSessions: num(raw.overview.d3VerifiedVisits.value?.verifiedSessions)
          },
          reason: raw.overview.d3VerifiedVisits.reason || 'Local bridge data is not authoritative; use the D3 Reporting API.'
        }
      : {
          available: false,
          value: null,
          reason: 'D3 verified request totals come from the D3 Reporting API via /d3-verified; edge policy passes are not proof of verified identity.'
        },
    unavailable: {
      latency: 'The supported Agent Activity Feed does not expose per-call latency.',
      failures: 'The supported Agent Activity Feed does not expose failure reasons or error counts.',
      d3VerifiedVisits: 'D3 verified request totals come only from the D3 Reporting API; edge policy passes are not proof of verified identity.'
    }
  };
}

export async function fetchAgentAnalytics(options = {}) {
  const baseUrl = options.baseUrl || AGENT_FEED_DEFAULT_BASE_URL;
  if (!isAllowedFeedBaseUrl(baseUrl)) return unavailable('invalid_feed_url');
  const days = Number.isFinite(options.days) ? Math.max(1, Math.min(90, Math.round(options.days))) : 30;
  const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) return unavailable('fetch_unavailable');
  const signal = options.signal || (typeof AbortSignal !== 'undefined' ? AbortSignal.timeout(9000) : undefined);

  const paths = AGENT_FEED_ENDPOINTS;
  const results = {};
  try {
    const responses = await Promise.all(paths.map((path) => feedGet(baseUrl, path, days, fetchImpl, signal)));
    for (let i = 0; i < paths.length; i += 1) {
      const entry = responses[i];
      results[paths[i]] = entry.ok && entry.body?.ok === true
        ? entry.body
        : { ok: false, status: entry.status, body: entry.body };
    }
  } catch (err) {
    return unavailable(String(err?.message || 'network_error').slice(0, 160));
  }

  // D3 verified statistics: best-effort, separate from the local analytics fetch.
  let d3Verified = null;
  try {
    const d3Entry = await feedGet(baseUrl, AGENT_FEED_D3_ENDPOINT, null, fetchImpl, signal);
    if (d3Entry.ok && d3Entry.body?.ok === true) {
      d3Verified = d3Entry.body;
    }
  } catch (err) {
    // D3 verified stats are non-fatal: analytics still render from local data.
    console.error('D3 verified fetch failed:', String(err?.message || 'network_error').slice(0, 160));
  }

  const raw = {
    ok: results.overview?.ok === true,
    overview: results.overview,
    daily: results.daily,
    tools: results.tools,
    retention: results.retention,
    activity: results.activity,
    d3Verified
  };
  const normalized = normalizeAgentAnalytics(raw);
  normalized.httpStatus = results.overview?.status || null;
  return normalized;
}
