import { normalizeDomain } from './ledger.js';
import { verifyDomain } from './verification.js';

const DEFAULT_ORIGIN = 'https://www.crytoedge.xyz';
const EVIDENCE_ID_PATTERN = /^obs_[a-f0-9]{40}$/;

export const INTELLIGENCE_TOOL_NAMES = Object.freeze([
  'intel_get_domain_current',
  'intel_get_domain_history',
  'intel_get_domain_changes',
  'intel_verify_domain',
  'intel_get_evidence',
  'intel_research_domain'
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

export function createIntelligenceToolHandlers(options = {}) {
  const origin = options.origin || DEFAULT_ORIGIN;
  const fetchJson = options.fetchJson || defaultFetchJson;

  return {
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
        if (!res.ok) return errorResult('upstream_error', res.body?.error?.message || `HTTP ${res.status}`, res.status >= 500);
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
        if (!res.ok) return errorResult('upstream_error', res.body?.error?.message || `HTTP ${res.status}`, res.status >= 500);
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
        if (!res.ok) return errorResult('upstream_error', res.body?.error?.message || `HTTP ${res.status}`, res.status >= 500);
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
        if (!res.ok || res.body?.status === 'unavailable') {
          return errorResult(
            res.body?.error?.code || 'ledger_unavailable',
            res.body?.error?.message || `HTTP ${res.status}`,
            res.status >= 500 || Boolean(res.body?.error?.retryable)
          );
        }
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
        if (!res.ok) return errorResult(res.body?.error?.code || 'upstream_error', res.body?.error?.message || `HTTP ${res.status}`, res.status >= 500);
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
        if (!res.ok) return errorResult(res.body?.error?.code || 'upstream_error', res.body?.error?.message || `HTTP ${res.status}`, res.status >= 500);
        return jsonResult({
          tool: 'intel_research_domain',
          ...res.body
        });
      } catch (err) {
        return errorResult('upstream_unavailable', String(err?.message || err), true);
      }
    }
  };
}
