import assert from 'node:assert/strict';
import { handleLedger } from '../workers/market-pulse/ledger.js';
import { createIntelligenceToolHandlers } from '../workers/market-pulse/intelligence-tools.js';

function makeMockDb() {
  const queries = [];
  return {
    queries,
    prepare(sql) {
      let params = [];
      const stmt = {
        bind(...args) { params = args; return stmt; },
        async first() {
          queries.push({ op: 'first', sql, params });
          if (sql.includes('COUNT(*) AS count')) return { count: 0 };
          return null;
        },
        async all() {
          queries.push({ op: 'all', sql, params });
          return { results: [] };
        },
        async run() {
          queries.push({ op: 'run', sql, params });
          return { meta: { changes: 0 } };
        }
      };
      return stmt;
    }
  };
}

// 1. Missing INTEL_DB binding must return 503 with status: 'unavailable'
const missingDbRes = await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/health', { method: 'GET' }),
  {}
);
assert.equal(missingDbRes.status, 503);
const missingDbBody = await missingDbRes.json();
assert.equal(missingDbBody.status, 'unavailable');
assert.equal(missingDbBody.error.code, 'ledger_unavailable');

// 2. Wire all 6 Intelligence MCP handlers directly to real handleLedger() with missing INTEL_DB
const unconfiguredHandlers = createIntelligenceToolHandlers({
  origin: 'https://www.crytoedge.xyz',
  fetchJson: async (url, init = {}) => {
    const res = await handleLedger(new Request(url, init), {});
    return { ok: res.ok, status: res.status, body: await res.json() };
  }
});

assert.equal((await unconfiguredHandlers.intel_get_domain_current({ domain: 'example.com' })).isError, true);
assert.equal((await unconfiguredHandlers.intel_get_domain_history({ domain: 'example.com' })).isError, true);
assert.equal((await unconfiguredHandlers.intel_get_domain_changes({ domain: 'example.com', since: '2026-01-01T00:00:00Z' })).isError, true);
assert.equal((await unconfiguredHandlers.intel_verify_domain({ domain: 'example.com' })).isError, true);
assert.equal((await unconfiguredHandlers.intel_get_evidence({ id: 'obs_' + 'a'.repeat(40) })).isError, true);
assert.equal((await unconfiguredHandlers.intel_research_domain({ domain: 'example.com', store: false })).isError, true);

// 3. Wire all 6 Intelligence MCP handlers directly to real handleLedger() with mock D1 DB
const db = makeMockDb();
const ledgerHandlers = createIntelligenceToolHandlers({
  origin: 'https://www.crytoedge.xyz',
  fetchJson: async (url, init = {}) => {
    const res = await handleLedger(new Request(url, init), { INTEL_DB: db });
    return { ok: res.ok, status: res.status, body: await res.json() };
  }
});

// History returns no_baseline cleanly
const histRes = await ledgerHandlers.intel_get_domain_history({ domain: 'example.com', limit: 10 });
assert.equal(histRes.isError, false);
const histBody = JSON.parse(histRes.content[0].text);
assert.equal(histBody.status, 'no_baseline');
assert.deepEqual(histBody.snapshots, []);

// Changes returns no_baseline cleanly when entity does not exist
const chgRes = await ledgerHandlers.intel_get_domain_changes({ domain: 'example.com', since: '2026-01-01T00:00:00Z' });
assert.equal(chgRes.isError, false);
assert.equal(JSON.parse(chgRes.content[0].text).status, 'no_baseline');

// Missing evidence returns 404 structured MCP error
const evRes = await ledgerHandlers.intel_get_evidence({ id: 'obs_' + 'a'.repeat(40) });
assert.equal(evRes.isError, true);
assert.equal(JSON.parse(evRes.content[0].text).error.code, 'evidence_not_found');

// Health endpoint returns 200 ok with counts
const healthRes = await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/health', { method: 'GET' }),
  { INTEL_DB: db }
);
assert.equal(healthRes.status, 200);
const healthBody = await healthRes.json();
assert.equal(healthBody.status, 'ok');
assert.equal(healthBody.database, true);

// Changes without `since` returns 400 since_required
const noSinceRes = await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/changes?domain=example.com', { method: 'GET' }),
  { INTEL_DB: db }
);
assert.equal(noSinceRes.status, 400);
assert.equal((await noSinceRes.json()).error.code, 'since_required');

// track: true with store: false must be rejected (explicit opt-in required)
const trackWithoutStoreRes = await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/research', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ domain: 'example.com', store: false, track: true })
  }),
  { INTEL_DB: db }
);
assert.equal(trackWithoutStoreRes.status, 400);
assert.equal((await trackWithoutStoreRes.json()).error.code, 'explicit_storage_required');

console.log('Intelligence Ledger + MCP integration tests passed.');
