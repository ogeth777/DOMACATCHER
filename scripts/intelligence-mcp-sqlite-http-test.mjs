import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createIntelligenceMcpServer, INTELLIGENCE_TOOL_NAMES, createIntelligenceToolHandlers } from '../api/intelligence-mcp.js';
import { handleLedger, persistResearch, recordMarketMetrics } from '../workers/market-pulse/ledger.js';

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
        async first() { return sqlite.prepare(sql).get(...params) ?? null; },
        async all() { return { results: sqlite.prepare(sql).all(...params) }; },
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

// Populate real SQLite records for both domain & market
const snap1 = await persistResearch(db, {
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
}, true);
const snap2 = await persistResearch(db, {
  domain: 'example.com',
  status: 'ok',
  observedAt: '2026-01-01T12:00:00.000Z',
  failedSources: [],
  snapshot: {
    domain: 'example.com',
    dns: { recordSets: [{ queryName: 'example.com', type: 'NS', statusCode: 0, status: 'NOERROR', dnssecValidated: true, records: [{ name: 'example.com', data: 'ns2.example.com' }] }] },
    rdap: { found: true, registeredName: 'example.com', statuses: ['active'], nameservers: ['ns2.example.com'], dnssec: true, events: [] }
  },
  securityAudit: { findings: [], summary: { pass: 1, warning: 0, info: 0, unknown: 0 } }
}, false);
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

// Wire real MCP SDK HTTP server directly to real handleLedger() backed by SQLite
const mcpNodeHandler = toNodeHandler(createMcpHandler(() => createIntelligenceMcpServer({
  origin: 'https://www.crytoedge.xyz',
  fetchJson: async (url, init = {}) => {
    const res = await handleLedger(new Request(url, init), { INTEL_DB: db });
    return { ok: res.ok, status: res.status, body: await res.json() };
  }
})));

const server = http.createServer((req, res) => mcpNodeHandler(req, res));
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const endpoint = `http://127.0.0.1:${port}/api/intelligence-mcp`;

async function rpc(method, params = {}, id = 1) {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params })
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text}`);
  if (text.trim().startsWith('event:') || text.trim().startsWith('data:')) {
    const line = text.split('\n').find((l) => l.startsWith('data:'));
    return JSON.parse(line.slice(5).trim());
  }
  return JSON.parse(text);
}

try {
  // tools/list returns all 9 Intelligence MCP tools
  const listRes = await rpc('tools/list', {}, 1);
  assert.deepEqual((listRes.result?.tools || []).map((t) => t.name).sort(), [...INTELLIGENCE_TOOL_NAMES].sort());

  // Domain history & pagination over HTTP -> SQLite
  const histRes = await rpc('tools/call', { name: 'intel_get_domain_history', arguments: { domain: 'example.com', limit: 1 } }, 2);
  const histBody = JSON.parse(histRes.result.content[0].text);
  assert.equal(histBody.snapshots.length, 1);
  assert.ok(histBody.next_cursor);

  // Domain changes over HTTP -> SQLite
  const chgRes = await rpc('tools/call', { name: 'intel_get_domain_changes', arguments: { domain: 'example.com', since: '2026-01-01T00:00:00Z' } }, 3);
  const chgBody = JSON.parse(chgRes.result.content[0].text);
  assert.ok(chgBody.events.some((e) => e.facet === 'dns:NS'));

  // Evidence retrieval over HTTP -> SQLite
  const nsObsId = snap2.evidence.find((e) => e.facet === 'dns:NS').id;
  const evRes = await rpc('tools/call', { name: 'intel_get_evidence', arguments: { id: nsObsId } }, 4);
  assert.equal(JSON.parse(evRes.result.content[0].text).evidence.payload.records[0].data, 'ns2.example.com');

  // intel_get_domain_current / intel_research_domain / intel_verify_domain call the
  // live research route. This sandbox has no public DNS/RDAP egress, so the honest
  // expected outcome is an explicit "sources unavailable" error — never a fabricated
  // snapshot. Assert the error contract and that no snapshot was persisted.
  const beforeCount = JSON.parse((await rpc('tools/call', { name: 'intel_get_domain_history', arguments: { domain: 'example.com', limit: 100 } }, 9)).result.content[0].text).snapshots.length;
  for (const [id, tool, args] of [
    [10, 'intel_get_domain_current', { domain: 'example.com' }],
    [11, 'intel_research_domain', { domain: 'example.com', store: false }],
    [12, 'intel_verify_domain', { domain: 'example.com', max_skew_seconds: 86400 }]
  ]) {
    const res = await rpc('tools/call', { name: tool, arguments: args }, id);
    const body = JSON.parse(res.result.content[0].text);
    assert.equal(body.status, 'error', tool + ' must report the live research failure honestly');
    assert.ok(body.error?.code, tool + ' must expose an explicit error code');
    assert.equal(body.error.code, 'sources_unavailable');
    assert.equal(body.error.retryable, true);
  }
  const afterCount = JSON.parse((await rpc('tools/call', { name: 'intel_get_domain_history', arguments: { domain: 'example.com', limit: 100 } }, 13)).result.content[0].text).snapshots.length;
  assert.equal(afterCount, beforeCount, 'failed research must not persist a snapshot');

  // intel_verify_domain must surface a real verification classification when the
  // ledger does return a snapshot.
  const verifyHandlers = createIntelligenceToolHandlers({
    origin: 'https://ledger.test',
    fetchJson: async () => ({
      ok: true,
      status: 200,
      body: {
        status: 'ok',
        data: {
          snapshot: {
            dns: { queriedAt: '2026-01-01T12:00:00Z', recordSets: [{ type: 'NS', records: [{ data: 'ns1.example.com' }] }] },
            rdap: { queriedAt: '2026-01-01T12:05:00Z', nameservers: ['ns1.example.com'] }
          },
          securityAudit: null
        },
        evidence: [{ id: nsObsId }]
      }
    })
  });
  const verified = JSON.parse((await verifyHandlers.intel_verify_domain({ domain: 'example.com', max_skew_seconds: 86400 })).content[0].text);
  assert.ok(['match', 'mismatch', 'partial_match', 'insufficient_data', 'unavailable', 'incomplete'].includes(verified.overall_status), 'verification must return an explicit classification');
  assert.equal(verified.checks.find((c) => c.check === 'nameservers_dns_vs_rdap').status, 'match', 'aligned DNS/RDAP nameservers must classify as match');
  assert.ok(Array.isArray(verified.evidence_refs));
  assert.equal(verified.sources_available.doma, false, 'absent Doma source must stay unavailable, never invented');
  assert.ok(verified.caveats.some((c) => /not legal ownership advice/i.test(c)));
  const badSkew = JSON.parse((await verifyHandlers.intel_verify_domain({ domain: 'example.com', max_skew_seconds: 5 })).content[0].text);
  assert.equal(badSkew.status, 'error');
  assert.equal(badSkew.error.code, 'invalid_max_skew_seconds');

  // Unavailable ledger storage must produce an explicit unavailable error.
  const downHandlers = createIntelligenceToolHandlers({
    origin: 'https://ledger.test',
    fetchJson: async () => ({ ok: false, status: 503, body: { status: 'unavailable', error: { code: 'ledger_unavailable', message: 'Intelligence Ledger storage is not configured.', retryable: true } } })
  });
  const down = JSON.parse((await downHandlers.intel_get_domain_current({ domain: 'example.com' })).content[0].text);
  assert.equal(down.status, 'error');
  assert.equal(down.error.code, 'ledger_unavailable');
  assert.equal(down.error.retryable, true);

  // Market current mainnet vs testnet isolation over HTTP -> SQLite
  const mktMain = JSON.parse((await rpc('tools/call', { name: 'intel_get_market_current', arguments: { network: 'mainnet' } }, 5)).result.content[0].text);
  const mktTest = JSON.parse((await rpc('tools/call', { name: 'intel_get_market_current', arguments: { network: 'testnet' } }, 6)).result.content[0].text);
  assert.equal(mktMain.metrics.domains_total.value, 1050);
  assert.equal(mktTest.metrics.domains_total.value, 12);

  // Market history pagination & changes over HTTP -> SQLite
  const mktHist = JSON.parse((await rpc('tools/call', { name: 'intel_get_market_history', arguments: { network: 'mainnet', limit: 2 } }, 7)).result.content[0].text);
  assert.equal(mktHist.observations.length, 2);
  assert.ok(mktHist.next_cursor);
  const mktChg = JSON.parse((await rpc('tools/call', { name: 'intel_get_market_changes', arguments: { network: 'mainnet', limit: 10 } }, 8)).result.content[0].text);
  assert.deepEqual(mktChg.events.map((e) => e.facet), ['market:mainnet:domains_total']);

  assert.ok(snap1.snapshot_id);
  console.log('End-to-end HTTP -> MCP SDK -> handleLedger() -> SQLite integration test passed.');
} finally {
  await new Promise((resolve) => server.close(resolve));
  db.sqlite.close();
}
