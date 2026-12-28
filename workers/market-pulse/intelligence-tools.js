import { normalizeDomain } from './ledger.js';
import { verifyDomain } from './verification.js';
import { emitIntelligenceEvent } from './intelligence-analytics.js';

const DEFAULT_ORIGIN = 'https://www.crytoedge.xyz';
const EVIDENCE_ID_PATTERN = /^obs_[a-f0-9]{40}$/;

export const INTELLIGENCE_TOOL_NAMES = Object.freeze([
  'intel_get_domain_current',
  'intel_get_domain_history',
  'intel_get_domain_changes',
  'intel_verify_domain',
  'intel_get_evidence',
  'intel_research_domain',
  'intel_get_market_current',
  'intel_get_market_history',
  'intel_get_market_changes'
]);

function jsonResult(data, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    isError
  };
}

function errorResult(code, message, retryable = false) {
  return jsonResult({
    status: 'error',
    error: { code, message, retryable }
  }, true);
}

async function defaultFetchJson(url, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('timeout'), 9000);
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        accept: 'application/json',
        ...(init.headers || {})
      },
      signal: controller.signal
    });
    const text = await res.text();
    let body;
    try { body = JSON.parse(text); }
    catch { throw new Error(`Upstream returned non-JSON response (HTTP ${res.status}).`); }
    return { ok: res.ok, status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

function isBadUpstream(res) {
  return !res.ok || res.body?.status === 'unavailable' || res.body?.status === 'error';
}

function upstreamError(res, fallbackCode = 'upstream_error') {
  return errorResult(
    res.body?.error?.code || (res.body?.status === 'unavailable' ? 'ledger_unavailable' : fallbackCode),
    res.body?.error?.message || `HTTP ${res.status}`,
    res.status >= 500 || Boolean(res.body?.error?.retryable)
  );
}

export function createIntelligenceToolHandlers(options = {}) {
  const origin = options.origin || DEFAULT_ORIGIN;
  const fetchJson = options.fetchJson || defaultFetchJson;
  const analyticsEndpoint = options.analyticsEndpoint || options.endpoint || null;
  const analyticsSecret = options.analyticsSecret || options.secret || null;
  const analyticsFetch = options.analyticsFetch || options.fetchImpl || undefined;
  const analyticsHeaders = options.analyticsHeaders || options.headers || undefined;
  const analyticsSessionId = options.sessionId || null;
  const analyticsSkipTracking = Boolean(options.skipTracking);
  const analyticsUserAgent = options.userAgent || null;
  const analyticsProtocolVersion = options.protocolVersion || null;
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;

  const rawHandlers = {
    async intel_get_domain_current({ domain }) {
      let normalized;
      try { normalized = normalizeDomain(domain); }
      catch (err) { return errorResult('invalid_domain', err.message); }
      try {
        const res = await fetchJson(`${origin}/api/domain-ledger/research`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ domain: normalized, store: false, track: false })
        });
        if (isBadUpstream(res)) return upstreamError(res);
        return jsonResult({
          tool: 'intel_get_domain_current',
          domain: normalized,
          ...res.body
        });
      } catch (err) {
        return errorResult('upstream_unavailable', String(err?.message || err), true);
      }
    },

    async intel_get_domain_history({ domain, limit = 20, cursor }) {
      let normalized;
      try { normalized = normalizeDomain(domain); }
      catch (err) { return errorResult('invalid_domain', err.message); }
      const params = new URLSearchParams({ domain: normalized, limit: String(limit) });
      if (cursor) params.set('cursor', cursor);
      try {
        const res = await fetchJson(`${origin}/api/domain-ledger/history?${params.toString()}`);
        if (isBadUpstream(res)) return upstreamError(res);
        return jsonResult({
          tool: 'intel_get_domain_history',
          ...res.body
        });
      } catch (err) {
        return errorResult('upstream_unavailable', String(err?.message || err), true);
      }
    },

    async intel_get_domain_changes({ domain, since, limit = 20, cursor }) {
      let normalized;
      try { normalized = normalizeDomain(domain); }
      catch (err) { return errorResult('invalid_domain', err.message); }
      const params = new URLSearchParams({ domain: normalized, since, limit: String(limit) });
      if (cursor) params.set('cursor', cursor);
      try {
        const res = await fetchJson(`${origin}/api/domain-ledger/changes?${params.toString()}`);
        if (isBadUpstream(res)) return upstreamError(res);
        return jsonResult({
          tool: 'intel_get_domain_changes',
          ...res.body
        });
      } catch (err) {
        return errorResult('upstream_unavailable', String(err?.message || err), true);
      }
    },

    async intel_verify_domain({ domain, max_skew_seconds = 86400 }) {
      let normalized;
      try { normalized = normalizeDomain(domain); }
      catch (err) { return errorResult('invalid_domain', err.message); }
      try {
        const res = await fetchJson(`${origin}/api/domain-ledger/research`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ domain: normalized, store: false, track: false })
        });
        if (isBadUpstream(res)) return upstreamError(res, 'ledger_unavailable');
        const snapshot = res.body?.data?.snapshot || null;
        const securityAudit = res.body?.data?.securityAudit || null;
        const evidenceRefs = Array.isArray(res.body?.evidence) ? res.body.evidence.map((e) => e.id).filter(Boolean) : [];
        // Preserve individual source timestamps only; never reuse a single snapshot timestamp as two independent observations.
        const verification = verifyDomain({
          domain: normalized,
          dns: snapshot?.dns || null,
          rdap: snapshot?.rdap || null,
          securityAudit,
          doma: null,
          dnsObservedAt: snapshot?.dns?.queriedAt || null,
          rdapObservedAt: snapshot?.rdap?.queriedAt || null,
          maxSkewSeconds: max_skew_seconds,
          evidenceRefs
        });
        return jsonResult({
          tool: 'intel_verify_domain',
          ...verification
        });
      } catch (err) {
        if (err instanceof RangeError) return errorResult('invalid_max_skew_seconds', err.message);
        return errorResult('upstream_unavailable', String(err?.message || err), true);
      }
    },

    async intel_get_evidence({ id }) {
      if (!EVIDENCE_ID_PATTERN.test(String(id || ''))) {
        return errorResult('invalid_evidence_id', 'Provide a valid CrytoEdge evidence ID matching obs_<40 lowercase hex chars>.');
      }
      try {
        const res = await fetchJson(`${origin}/api/domain-ledger/evidence?id=${encodeURIComponent(id)}`);
        if (isBadUpstream(res)) return upstreamError(res);
        return jsonResult({
          tool: 'intel_get_evidence',
          ...res.body
        });
      } catch (err) {
        return errorResult('upstream_unavailable', String(err?.message || err), true);
      }
    },

    async intel_research_domain({ domain, store = false }) {
      let normalized;
      try { normalized = normalizeDomain(domain); }
      catch (err) { return errorResult('invalid_domain', err.message); }
      try {
        const res = await fetchJson(`${origin}/api/domain-ledger/research`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ domain: normalized, store: Boolean(store), track: false })
        });
        if (isBadUpstream(res)) return upstreamError(res);
        return jsonResult({
          tool: 'intel_research_domain',
          ...res.body
        });
      } catch (err) {
        return errorResult('upstream_unavailable', String(err?.message || err), true);
      }
    },

    async intel_get_market_current({ network }) {
      const net = String(network || '').trim().toLowerCase();
      if (net !== 'mainnet' && net !== 'testnet') {
        return errorResult('invalid_network', 'Provide network=mainnet or network=testnet.');
      }
      try {
        const res = await fetchJson(`${origin}/api/domain-ledger/market?network=${encodeURIComponent(net)}`);
        if (isBadUpstream(res)) return upstreamError(res);
        return jsonResult({ tool: 'intel_get_market_current', ...res.body });
      } catch (err) {
        return errorResult('upstream_unavailable', String(err?.message || err), true);
      }
    },

    async intel_get_market_history({ network, limit = 20, cursor }) {
      const net = String(network || '').trim().toLowerCase();
      if (net !== 'mainnet' && net !== 'testnet') {
        return errorResult('invalid_network', 'Provide network=mainnet or network=testnet.');
      }
      const params = new URLSearchParams({ network: net, limit: String(limit) });
      if (cursor) params.set('cursor', cursor);
      try {
        const res = await fetchJson(`${origin}/api/domain-ledger/market/history?${params.toString()}`);
        if (isBadUpstream(res)) return upstreamError(res);
        return jsonResult({ tool: 'intel_get_market_history', ...res.body });
      } catch (err) {
        return errorResult('upstream_unavailable', String(err?.message || err), true);
      }
    },

    async intel_get_market_changes({ network, limit = 20, cursor }) {
      const net = String(network || '').trim().toLowerCase();
      if (net !== 'mainnet' && net !== 'testnet') {
        return errorResult('invalid_network', 'Provide network=mainnet or network=testnet.');
      }
      const params = new URLSearchParams({ network: net, limit: String(limit) });
      if (cursor) params.set('cursor', cursor);
      try {
        const res = await fetchJson(`${origin}/api/domain-ledger/market/changes?${params.toString()}`);
        if (isBadUpstream(res)) return upstreamError(res);
        return jsonResult({ tool: 'intel_get_market_changes', ...res.body });
      } catch (err) {
        return errorResult('upstream_unavailable', String(err?.message || err), true);
      }
    }
  };

  if (!onEvent && !analyticsEndpoint) return rawHandlers;

  const instrumented = {};
  for (const [toolName, fn] of Object.entries(rawHandlers)) {
    instrumented[toolName] = async (args = {}) => {
      const started = Date.now();
      const result = await fn(args);
      const latencyMs = Math.max(0, Date.now() - started);
      let errorCode = null;
      if (result?.isError) {
        try {
          errorCode = JSON.parse(result.content?.[0]?.text || '{}')?.error?.code || 'tool_error';
        } catch {
          errorCode = 'tool_error';
        }
      }
      const payload = {
        eventType: 'mcp_tool_called',
        tool: toolName,
        network: args?.network || null,
        latencyMs,
        ok: !result?.isError,
        errorCode
      };
      try {
        if (onEvent) await onEvent(payload);
        if (analyticsEndpoint) {
          await emitIntelligenceEvent(payload, {
            endpoint: analyticsEndpoint,
            secret: analyticsSecret,
            fetchImpl: analyticsFetch,
            headers: analyticsHeaders,
            sessionId: analyticsSessionId,
            skipTracking: analyticsSkipTracking,
            userAgent: analyticsUserAgent,
            protocolVersion: analyticsProtocolVersion
          });
        }
      } catch {}
      return result;
    };
  }
  return instrumented;
}
