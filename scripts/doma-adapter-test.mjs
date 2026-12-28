import assert from 'node:assert/strict';
import {
  normalizeDomaNetwork,
  normalizeDomaMarketSummary,
  adaptDomaDomainObservation
} from '../workers/market-pulse/doma-adapter.js';

// 1. Network identity normalization
assert.equal(normalizeDomaNetwork('MAINNET'), 'mainnet');
assert.equal(normalizeDomaNetwork('testnet'), 'testnet');
assert.equal(normalizeDomaNetwork('devnet'), 'unknown');
assert.equal(normalizeDomaNetwork(''), 'unknown');

// 2. Verified aggregate Doma market summary normalization
const rawSummary = {
  network: 'mainnet',
  capturedAt: '2026-01-01T12:00:00Z',
  sourceUpdatedAt: '2026-01-01T11:55:00Z',
  domains: { totalCount: 1200 },
  tokens: { totalCount: 45 },
  listings: { totalCount: 310 }
};
const normalized = normalizeDomaMarketSummary(rawSummary);
assert.equal(normalized.status, 'ok');
assert.equal(normalized.network, 'mainnet');
assert.equal(normalized.observed_at, '2026-01-01T12:00:00.000Z');
assert.equal(normalized.source_updated_at, '2026-01-01T11:55:00.000Z');
assert.deepEqual(normalized.metrics, {
  domains_total: 1200,
  fractional_tokens_total: 45,
  active_listings_total: 310
});
assert.equal(normalized.raw, rawSummary);
assert.equal(normalized.sources_independent, false);

// 3. Partial market summary
const partial = normalizeDomaMarketSummary({ domains: { totalCount: 100 } }, { network: 'testnet' });
assert.equal(partial.status, 'partial');
assert.equal(partial.network, 'testnet');
assert.equal(partial.metrics.domains_total, 100);
assert.equal(partial.metrics.tokens_total, undefined);
assert.equal(partial.metrics.fractional_tokens_total, null);

// 4. Missing payload
assert.equal(normalizeDomaMarketSummary(null).status, 'unavailable');

// 5. Per-domain Doma MCP contract explicitly isolated as unverified
const domainObs = adaptDomaDomainObservation({ any: 'shape' }, { network: 'mainnet' });
assert.equal(domainObs.status, 'unavailable');
assert.equal(domainObs.reason, 'unverified_doma_contract');
assert.equal(domainObs.normalized, null);
assert.equal(domainObs.sources_independent, false);
assert.ok(domainObs.caveats.some((c) => /not proof of legal domain ownership transfer/i.test(c)));

// 6. Reject null, empty strings, booleans, negative numbers, NaN, Infinity
const invalidMetrics = normalizeDomaMarketSummary({
  network: 'mainnet',
  domains: { totalCount: null },
  tokens: { totalCount: '' },
  listings: { totalCount: true }
});
assert.equal(invalidMetrics.status, 'insufficient_data');
assert.deepEqual(invalidMetrics.metrics, {
  domains_total: null,
  fractional_tokens_total: null,
  active_listings_total: null
});
const negativeMetric = normalizeDomaMarketSummary({
  network: 'mainnet',
  domains: { totalCount: -5 },
  tokens: { totalCount: NaN },
  listings: { totalCount: Infinity }
});
assert.equal(negativeMetric.status, 'insufficient_data');

console.log('Doma source adapter contract tests passed.');
