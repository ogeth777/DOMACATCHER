import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleLedger, persistResearch, recordMarketMetrics } from '../workers/market-pulse/ledger.js';
import { createIntelligenceToolHandlers } from '../workers/market-pulse/intelligence-tools.js';

function createLocalD1() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of [
    'migrations/0003_intelligence_ledger.sql',
    'migrations/0004_intelligence_ledger_receipts.sql',
    'migrations/0005_intelligence_ledger_snapshot_evidence.sql'
  ]) {
    sqlite.exec(readFileSync(file, 'utf8'));
  }
  return {
    sqlite,
    prepare(sql) {
      let params = [];
      const stmt = {
        bind(...args) { params = args; return stmt; },
        async first() {
          const row = sqlite.prepare(sql).get(...params);
          return row ?? null;
        },
        async all() {
          const results = sqlite.prepare(sql).all(...params);
          return { results };
        },
        async run() {
          const info = sqlite.prepare(sql).run(...params);
          return { meta: { changes: Number(info.changes ?? 0) } };
        }
      };
      return stmt;
    }
  };
}

const db = createLocalD1();

// 1. Health & coverage on fresh migrated SQLite schema
const healthRes = await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/health', { method: 'GET' }),
  { INTEL_DB: db }
);
assert.equal(healthRes.status, 200);
const health = await healthRes.json();
assert.equal(health.status, 'ok');
assert.equal(health.counts.entities, 0);
assert.equal(health.counts.observations, 0);
assert.equal(health.counts.snapshots, 0);
assert.equal(health.counts.changeEvents, 0);

// 2. Real SQL history query on empty schema returns no_baseline
const histRes = await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/history?domain=example.com&limit=10', { method: 'GET' }),
  { INTEL_DB: db }
);
assert.equal(histRes.status, 200);
const hist = await histRes.json();
assert.equal(hist.status, 'no_baseline');
assert.deepEqual(hist.snapshots, []);

// 3. Real SQL evidence lookup returns 404
const evRes = await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/evidence?id=obs_' + 'a'.repeat(40), { method: 'GET' }),
  { INTEL_DB: db }
);
assert.equal(evRes.status, 404);
assert.equal((await evRes.json()).error.code, 'evidence_not_found');

// 4. Real SQL changes lookup returns no_baseline
const chgRes = await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/changes?domain=example.com&since=2026-01-01T00:00:00Z', { method: 'GET' }),
  { INTEL_DB: db }
);
assert.equal(chgRes.status, 200);
assert.equal((await chgRes.json()).status, 'no_baseline');

// 5. Explicit opt-in guard works with real SQLite backend
const optInRes = await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/research', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ domain: 'example.com', store: false, track: true })
  }),
  { INTEL_DB: db }
);
assert.equal(optInRes.status, 400);
assert.equal((await optInRes.json()).error.code, 'explicit_storage_required');

// 6. Full Intelligence Memory lifecycle on real SQLite (migrations 0003-0005)
const fixture1 = {
  domain: 'example.com',
  status: 'ok',
  observedAt: '2026-01-01T10:00:00.000Z',
  failedSources: [],
  snapshot: {
    domain: 'example.com',
    dns: { recordSets: [{ queryName: 'example.com', type: 'NS', statusCode: 0, status: 'NOERROR', dnssecValidated: true, records: [{ name: 'example.com', data: 'ns1.example.com' }] }] },
    rdap: { found: true, registeredName: 'example.com', statuses: ['active'], nameservers: ['ns1.example.com'], dnssec: true, events: [] }
  },
  securityAudit: { findings: [], summary: { pass: 1, warning: 0, info: 0, unknown: 0 } }
};

// Cycle 1: first observation -> snapshot + evidence, 0 change events
const c1 = await persistResearch(db, fixture1, true);
assert.ok(c1.snapshot_id.startsWith('snap_'));
assert.ok(c1.evidence.length > 0);
assert.equal(c1.changed_facets.count, 0);

// Cycle 2: identical observation at later timestamp -> new receipt, still 0 false change events
const c2 = await persistResearch(db, { ...fixture1, observedAt: '2026-01-01T11:00:00.000Z' }, false);
assert.ok(c2.snapshot_id.startsWith('snap_'));
assert.equal(c2.changed_facets.count, 0);

// Cycle 3: changed NS record -> creates exactly 1 change event for dns:NS
const c3 = await persistResearch(db, {
  ...fixture1,
  observedAt: '2026-01-01T12:00:00.000Z',
  snapshot: {
    ...fixture1.snapshot,
    dns: { recordSets: [{ queryName: 'example.com', type: 'NS', statusCode: 0, status: 'NOERROR', dnssecValidated: true, records: [{ name: 'example.com', data: 'ns2.example.com' }] }] }
  }
}, false);
assert.equal(c3.changed_facets.count, 1);

// Cycle 4: partial collection (DNS/RDAP unavailable, security ok) preserves previous successful dns:NS observation
const c4 = await persistResearch(db, {
  domain: 'example.com',
  status: 'partial',
  observedAt: '2026-01-01T13:00:00.000Z',
  failedSources: [{ source: 'dns_rdap', error: 'timeout' }],
  snapshot: null,
  securityAudit: fixture1.securityAudit
}, false);
assert.ok(c4.snapshot_id.startsWith('snap_'));

// Verify real SQL history returns all 4 snapshots
const histAfter = await (await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/history?domain=example.com&limit=10', { method: 'GET' }),
  { INTEL_DB: db }
)).json();
assert.equal(histAfter.status, 'ok');
assert.equal(histAfter.snapshots.length, 4);

// Verify real SQL changes returns the single dns:NS change event
const chgAfter = await (await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/changes?domain=example.com&since=2026-01-01T00:00:00Z', { method: 'GET' }),
  { INTEL_DB: db }
)).json();
assert.equal(chgAfter.status, 'ok');
assert.equal(chgAfter.events.length, 1);
assert.equal(chgAfter.events[0].facet, 'dns:NS');

// Verify real SQL evidence retrieval returns persisted dns:NS payload
const nsObsId = c3.evidence.find((e) => e.facet === 'dns:NS').id;
const evAfter = await (await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/evidence?id=' + encodeURIComponent(nsObsId), { method: 'GET' }),
  { INTEL_DB: db }
)).json();
assert.equal(evAfter.status, 'ok');
assert.equal(evAfter.evidence.payload.records[0].data, 'ns2.example.com');

// Verify Intelligence MCP tools read the real persisted SQLite records
const sqliteMcpHandlers = createIntelligenceToolHandlers({
  origin: 'https://www.crytoedge.xyz',
  fetchJson: async (url, init = {}) => {
    const res = await handleLedger(new Request(url, init), { INTEL_DB: db });
    return { ok: res.ok, status: res.status, body: await res.json() };
  }
});

// Paginate history across 4 snapshots (limit=2 -> 2 pages)
const page1 = JSON.parse((await sqliteMcpHandlers.intel_get_domain_history({ domain: 'example.com', limit: 2 })).content[0].text);
assert.equal(page1.snapshots.length, 2);
assert.ok(page1.next_cursor);
const page2 = JSON.parse((await sqliteMcpHandlers.intel_get_domain_history({ domain: 'example.com', limit: 2, cursor: page1.next_cursor })).content[0].text);
assert.equal(page2.snapshots.length, 2);

const mcpChanges = JSON.parse((await sqliteMcpHandlers.intel_get_domain_changes({ domain: 'example.com', since: '2026-01-01T00:00:00Z' })).content[0].text);
assert.equal(mcpChanges.events.length, 1);
assert.equal(mcpChanges.events[0].facet, 'dns:NS');

const mcpEv = JSON.parse((await sqliteMcpHandlers.intel_get_evidence({ id: nsObsId })).content[0].text);
assert.equal(mcpEv.evidence.payload.records[0].data, 'ns2.example.com');

// DNS-only snapshot must mark RDAP and dns_security as unavailable independently
const dnsOnly = await persistResearch(db, {
  domain: 'dns-only.example.com',
  status: 'partial',
  observedAt: '2026-01-01T14:00:00.000Z',
  failedSources: [{ source: 'rdap', error: 'missing' }, { source: 'dns_security', error: 'missing' }],
  snapshot: {
    domain: 'dns-only.example.com',
    dns: { recordSets: [{ queryName: 'dns-only.example.com', type: 'NS', statusCode: 0, status: 'NOERROR', dnssecValidated: true, records: [{ name: 'dns-only.example.com', data: 'ns1.example.com' }] }] },
    rdap: null
  },
  securityAudit: null
}, false);
assert.equal(dnsOnly.coverage.sources.dns, true);
assert.equal(dnsOnly.coverage.sources.rdap, false);
assert.equal(dnsOnly.coverage.sources.dns_security, false);

// RDAP-only snapshot must mark DNS and dns_security as unavailable independently
const rdapOnly = await persistResearch(db, {
  domain: 'rdap-only.example.com',
  status: 'partial',
  observedAt: '2026-01-01T15:00:00.000Z',
  failedSources: [{ source: 'dns', error: 'missing' }, { source: 'dns_security', error: 'missing' }],
  snapshot: {
    domain: 'rdap-only.example.com',
    dns: null,
    rdap: { found: true, registeredName: 'rdap-only.example.com', statuses: ['active'], nameservers: ['ns1.example.com'], dnssec: false, events: [] }
  },
  securityAudit: null
}, false);
assert.equal(rdapOnly.coverage.sources.dns, false);
assert.equal(rdapOnly.coverage.sources.rdap, true);
assert.equal(rdapOnly.coverage.sources.dns_security, false);

// Security-only snapshot must mark DNS and RDAP as unavailable independently
const secOnly = await persistResearch(db, {
  domain: 'sec-only.example.com',
  status: 'partial',
  observedAt: '2026-01-01T16:00:00.000Z',
  failedSources: [{ source: 'dns_rdap', error: 'timeout' }],
  snapshot: null,
  securityAudit: { findings: [], summary: { pass: 1, warning: 0, info: 0, unknown: 0 } }
}, false);
assert.equal(secOnly.coverage.sources.dns, false);
assert.equal(secOnly.coverage.sources.rdap, false);
assert.equal(secOnly.coverage.sources.dns_security, true);

// Doma aggregate market metrics: mainnet/testnet separation + change detection
await recordMarketMetrics({ INTEL_DB: db }, {
  capturedAt: '2026-01-01T10:00:00Z',
  domains: { totalCount: 1000 },
  tokens: { totalCount: 40 },
  listings: { totalCount: 250 }
}, { network: 'mainnet' });
await recordMarketMetrics({ INTEL_DB: db }, {
  capturedAt: '2026-01-01T11:00:00Z',
  domains: { totalCount: 1050 },
  tokens: { totalCount: 40 },
  listings: { totalCount: 250 }
}, { network: 'mainnet' });
await recordMarketMetrics({ INTEL_DB: db }, {
  capturedAt: '2026-01-01T11:00:00Z',
  domains: { totalCount: 12 },
  tokens: { totalCount: 3 },
  listings: { totalCount: 5 }
}, { network: 'testnet' });

const marketEvents = db.sqlite.prepare("SELECT facet FROM intel_change_events WHERE facet LIKE 'market:%'").all();
assert.deepEqual(marketEvents.map((e) => e.facet), ['market:mainnet:domains_total']);

// Unknown network must be rejected rather than defaulting to mainnet
const unknownNetRes = await recordMarketMetrics({ INTEL_DB: db }, {
  capturedAt: '2026-01-01T12:00:00Z',
  domains: { totalCount: 999 },
  tokens: { totalCount: 1 },
  listings: { totalCount: 1 }
}, { network: 'devnet' });
assert.equal(unknownNetRes.status, 'rejected');
assert.equal(unknownNetRes.reason, 'unknown_network');

// Market Intelligence read APIs against real SQLite records
const mktMain = await (await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/market?network=mainnet', { method: 'GET' }),
  { INTEL_DB: db }
)).json();
assert.equal(mktMain.status, 'ok');
assert.equal(mktMain.network, 'mainnet');
assert.equal(mktMain.metrics.domains_total.value, 1050);

const mktTest = await (await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/market?network=testnet', { method: 'GET' }),
  { INTEL_DB: db }
)).json();
assert.equal(mktTest.status, 'ok');
assert.equal(mktTest.network, 'testnet');
assert.equal(mktTest.metrics.domains_total.value, 12);

const mktChanges = await (await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/market/changes?network=mainnet&limit=10', { method: 'GET' }),
  { INTEL_DB: db }
)).json();
assert.equal(mktChanges.status, 'ok');
assert.equal(mktChanges.events.length, 1);
assert.equal(mktChanges.events[0].facet, 'market:mainnet:domains_total');

const mktHist1 = await (await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/market/history?network=mainnet&limit=2', { method: 'GET' }),
  { INTEL_DB: db }
)).json();
assert.equal(mktHist1.status, 'ok');
assert.equal(mktHist1.observations.length, 2);
assert.ok(mktHist1.next_cursor);
const mktHist2 = await (await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/market/history?network=mainnet&limit=2&cursor=' + encodeURIComponent(mktHist1.next_cursor), { method: 'GET' }),
  { INTEL_DB: db }
)).json();
assert.equal(mktHist2.observations.length, 2);

const mktInvalid = await handleLedger(
  new Request('https://www.crytoedge.xyz/api/domain-ledger/market?network=devnet', { method: 'GET' }),
  { INTEL_DB: db }
);
assert.equal(mktInvalid.status, 400);

// All 3 Market MCP tools against real persisted SQLite records
const mcpMktCur = JSON.parse((await sqliteMcpHandlers.intel_get_market_current({ network: 'mainnet' })).content[0].text);
assert.equal(mcpMktCur.metrics.domains_total.value, 1050);

const mcpMktHist = JSON.parse((await sqliteMcpHandlers.intel_get_market_history({ network: 'mainnet', limit: 2 })).content[0].text);
assert.equal(mcpMktHist.observations.length, 2);
assert.ok(mcpMktHist.next_cursor);

const mcpMktChg = JSON.parse((await sqliteMcpHandlers.intel_get_market_changes({ network: 'mainnet', limit: 10 })).content[0].text);
assert.equal(mcpMktChg.events.length, 1);
assert.equal(mcpMktChg.events[0].facet, 'market:mainnet:domains_total');

const mcpMktBad = await sqliteMcpHandlers.intel_get_market_current({ network: 'devnet' });
assert.equal(mcpMktBad.isError, true);

db.sqlite.close();
console.log('Local SQLite D1 integration test passed: full 4-cycle lifecycle (baseline, unchanged, changed, partial failure) verified against real SQL.');
