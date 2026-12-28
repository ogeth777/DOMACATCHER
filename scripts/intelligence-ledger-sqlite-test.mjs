import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleLedger } from '../workers/market-pulse/ledger.js';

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

db.sqlite.close();
console.log('Local SQLite D1 integration test passed: migrations 0003-0005 applied and handleLedger() verified against real SQL.');
