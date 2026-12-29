import assert from 'node:assert/strict';
import {
  normalizeDomain,
  normalizeDnsName,
  normalizeMxData,
  validateIsoTimestamp,
  buildDomainFacets
} from '../workers/market-pulse/ledger.js';
import {
  VERIFICATION_STATUS,
  validateMaxSkewSeconds,
  sanitizeEvidenceRefs,
  normalizeNameserverList,
  checkTemporalAlignment,
  compareDnsAndRdapNameservers,
  compareDnssec,
  compareDomaToRdap,
  verifyDomain
} from '../workers/market-pulse/verification.js';
import {
  INTELLIGENCE_TOOL_NAMES,
  createIntelligenceToolHandlers
} from '../workers/market-pulse/intelligence-tools.js';

// 1. Domain & IDNA normalization
assert.equal(normalizeDomain('EXAMPLE.COM.'), 'example.com');
assert.equal(normalizeDomain('bücher.de'), 'xn--bcher-kva.de');
assert.throws(() => normalizeDomain('https://example.com/path'), TypeError);
assert.throws(() => normalizeDomain('127.0.0.1'), TypeError);
assert.throws(() => normalizeDomain('test.local'), TypeError);

// 2. DNS & RDAP normalization (case, trailing dots, deduplication, deterministic sorting)
assert.equal(normalizeDnsName('NS1.EXAMPLE.COM.'), 'ns1.example.com');
assert.deepEqual(
  normalizeNameserverList(['NS2.EXAMPLE.COM.', 'ns1.example.com', 'NS1.example.com.']),
  ['ns1.example.com', 'ns2.example.com']
);

const facetsA = buildDomainFacets({
  domain: 'EXAMPLE.COM.',
  dns: {
    recordSets: [{
      queryName: 'EXAMPLE.COM.',
      type: 'NS',
      statusCode: 0,
      status: 'NOERROR',
      dnssecValidated: true,
      records: [
        { name: 'EXAMPLE.COM.', data: 'NS2.EXAMPLE.COM.' },
        { name: 'example.com', data: 'ns1.example.com' }
      ]
    }]
  },
  rdap: {
    found: true,
    registeredName: 'EXAMPLE.COM.',
    statuses: ['Client Transfer Prohibited', 'client transfer prohibited', 'active'],
    nameservers: ['NS2.EXAMPLE.COM.', 'ns1.example.com'],
    dnssec: true,
    events: [{ action: 'REGISTRATION', date: '2024-01-01T00:00:00.000Z' }]
  }
}, null);

const facetsB = buildDomainFacets({
  domain: 'example.com',
  dns: {
    recordSets: [{
      queryName: 'example.com',
      type: 'NS',
      statusCode: 0,
      status: 'NOERROR',
      dnssecValidated: true,
      records: [
        { name: 'example.com', data: 'ns1.example.com' },
        { name: 'example.com', data: 'ns2.example.com' }
      ]
    }]
  },
  rdap: {
    found: true,
    registeredName: 'example.com',
    statuses: ['active', 'client transfer prohibited'],
    nameservers: ['ns1.example.com', 'ns2.example.com'],
    dnssec: true,
    events: [{ action: 'registration', date: '2024-01-01T00:00:00Z' }]
  }
}, null);

assert.deepEqual(facetsA, facetsB, 'Normalized DNS and RDAP facets must be identical regardless of casing, trailing dots, or ordering');

// 3. Timestamp validation & temporal alignment
assert.equal(validateIsoTimestamp('not-a-date'), null);
assert.equal(validateIsoTimestamp(''), null);
assert.equal(validateIsoTimestamp('2026-01-01T12:00:00Z'), '2026-01-01T12:00:00.000Z');

const aligned = checkTemporalAlignment('2026-01-01T12:00:00Z', '2026-01-01T12:30:00Z', 3600);
assert.equal(aligned.aligned, true);
assert.equal(aligned.status, VERIFICATION_STATUS.MATCH);

const skewed = checkTemporalAlignment('2026-01-01T00:00:00Z', '2026-01-03T00:00:00Z', 3600);
assert.equal(skewed.aligned, false);
assert.equal(skewed.status, VERIFICATION_STATUS.INCOMPLETE);

const missingTs = checkTemporalAlignment('invalid', '2026-01-01T00:00:00Z');
assert.equal(missingTs.aligned, null);
assert.equal(missingTs.status, VERIFICATION_STATUS.INSUFFICIENT_DATA);

// 4. Cross-source comparisons
const dnsMatch = {
  recordSets: [{ type: 'NS', dnssecValidated: true, records: [{ data: 'ns1.example.com.' }, { data: 'ns2.example.com' }] }]
};
const rdapMatch = { nameservers: ['NS1.EXAMPLE.COM.', 'ns2.example.com'], dnssec: true };

assert.equal(compareDnsAndRdapNameservers(dnsMatch, rdapMatch).status, VERIFICATION_STATUS.MATCH);
assert.equal(compareDnsAndRdapNameservers(dnsMatch, { nameservers: ['ns1.example.com', 'ns3.example.com'] }).status, VERIFICATION_STATUS.PARTIAL_MATCH);
assert.equal(compareDnsAndRdapNameservers(dnsMatch, { nameservers: ['ns3.example.com'] }).status, VERIFICATION_STATUS.MISMATCH);
assert.equal(compareDnsAndRdapNameservers(null, null).status, VERIFICATION_STATUS.UNAVAILABLE);
assert.equal(compareDnsAndRdapNameservers(dnsMatch, null).status, VERIFICATION_STATUS.INSUFFICIENT_DATA);
assert.equal(compareDnsAndRdapNameservers(dnsMatch, rdapMatch, { paginationComplete: false }).status, VERIFICATION_STATUS.INCOMPLETE);

assert.equal(compareDnssec(dnsMatch, rdapMatch).status, VERIFICATION_STATUS.INSUFFICIENT_DATA);
assert.equal(compareDnssec(dnsMatch, { dnssec: false }).status, VERIFICATION_STATUS.INSUFFICIENT_DATA);
assert.equal(compareDnssec(null, null).status, VERIFICATION_STATUS.UNAVAILABLE);
assert.equal(compareDnssec(dnsMatch, rdapMatch).sources_independent, null);
assert.equal(compareDnsAndRdapNameservers(dnsMatch, rdapMatch).sources_independent, null);

// 5. Doma vs RDAP independence & schema caveats
const domaUnavail = compareDomaToRdap(null, rdapMatch);
assert.equal(domaUnavail.status, VERIFICATION_STATUS.UNAVAILABLE);
assert.equal(domaUnavail.sources_independent, false);
assert.ok(domaUnavail.caveats.some((c) => /not assumed to be independent/i.test(c)));
assert.ok(domaUnavail.caveats.some((c) => /not proof of legal domain ownership transfer/i.test(c)));

// 6. Full verifyDomain
const report = verifyDomain({
  domain: 'EXAMPLE.COM',
  dns: dnsMatch,
  rdap: rdapMatch,
  dnsObservedAt: '2026-01-01T12:00:00Z',
  rdapObservedAt: '2026-01-01T12:05:00Z',
  evidenceRefs: ['obs_' + 'a'.repeat(40)]
});
assert.equal(report.domain, 'example.com');
assert.equal(report.overall_status, VERIFICATION_STATUS.INSUFFICIENT_DATA);
assert.equal(report.checks.find((c) => c.check === 'nameservers_dns_vs_rdap').status, VERIFICATION_STATUS.MATCH);
assert.equal(report.evidence_refs.length, 1);

const incompleteReport = verifyDomain({
  domain: 'example.com',
  dns: dnsMatch,
  rdap: rdapMatch,
  paginationComplete: false
});
assert.equal(incompleteReport.overall_status, VERIFICATION_STATUS.INCOMPLETE);

// 7. Intelligence MCP tool suite (6 domain + 3 market = 9 tools)
assert.equal(INTELLIGENCE_TOOL_NAMES.length, 9);

const mockHandlers = createIntelligenceToolHandlers({
  origin: 'https://mock.test',
  fetchJson: async (url) => {
    if (url.includes('/history')) {
      return { ok: true, status: 200, body: { status: 'ok', domain: 'example.com', snapshots: [], next_cursor: null } };
    }
    if (url.includes('/changes')) {
      return { ok: true, status: 200, body: { status: 'ok', domain: 'example.com', events: [], next_cursor: null } };
    }
    if (url.includes('/evidence')) {
      return { ok: true, status: 200, body: { status: 'ok', evidence: { id: 'obs_' + 'b'.repeat(40) } } };
    }
    return {
      ok: true,
      status: 200,
      body: {
        status: 'ok',
        data: {
          snapshot: {
            dns: { ...dnsMatch, queriedAt: '2026-01-01T12:00:00Z' },
            rdap: { ...rdapMatch, queriedAt: '2026-01-01T12:05:00Z' }
          },
          securityAudit: null
        },
        evidence: [{ id: 'obs_' + 'c'.repeat(40) }],
        freshness: { observed_at: '2026-01-01T12:00:00Z' }
      }
    };
  }
});

const badDomainRes = await mockHandlers.intel_get_domain_current({ domain: 'http://bad/path' });
assert.equal(badDomainRes.isError, true);

const verifyRes = await mockHandlers.intel_verify_domain({ domain: 'example.com' });
assert.equal(verifyRes.isError, false);
const parsedVerify = JSON.parse(verifyRes.content[0].text);
assert.equal(parsedVerify.overall_status, VERIFICATION_STATUS.INSUFFICIENT_DATA);
assert.equal(parsedVerify.checks.find((c) => c.check === 'nameservers_dns_vs_rdap').status, VERIFICATION_STATUS.MATCH);

const badEvRes = await mockHandlers.intel_get_evidence({ id: 'invalid' });
assert.equal(badEvRes.isError, true);

const goodEvRes = await mockHandlers.intel_get_evidence({ id: 'obs_' + 'b'.repeat(40) });
assert.equal(goodEvRes.isError, false);

const historyRes = await mockHandlers.intel_get_domain_history({ domain: 'example.com', limit: 10 });
assert.equal(historyRes.isError, false);

const changesRes = await mockHandlers.intel_get_domain_changes({ domain: 'example.com', since: '2026-01-01T00:00:00Z' });
assert.equal(changesRes.isError, false);

const researchRes = await mockHandlers.intel_research_domain({ domain: 'example.com', store: false });
assert.equal(researchRes.isError, false);

// 8. Regression tests from PR #19 review
assert.equal(normalizeMxData('10 MAIL.EXAMPLE.COM.'), '10 mail.example.com');
assert.equal(normalizeMxData('0 mx1.Example.ORG'), '0 mx1.example.org');
assert.equal(normalizeMxData('malformed-mx-value'), 'malformed-mx-value');

assert.throws(() => validateMaxSkewSeconds(0), RangeError);
assert.throws(() => validateMaxSkewSeconds(-10), RangeError);
assert.throws(() => validateMaxSkewSeconds(9999999), RangeError);
assert.throws(() => validateMaxSkewSeconds(NaN), RangeError);
assert.throws(() => validateMaxSkewSeconds(12.5), RangeError);
assert.equal(validateMaxSkewSeconds(3600), 3600);

assert.deepEqual(
  sanitizeEvidenceRefs(['obs_' + 'a'.repeat(40), 'invalid', 'obs_' + 'a'.repeat(40), 123]),
  ['obs_' + 'a'.repeat(40)]
);

// Missing timestamps must never produce overall match
const missingTsReport = verifyDomain({
  domain: 'example.com',
  dns: dnsMatch,
  rdap: rdapMatch
});
assert.equal(missingTsReport.overall_status, VERIFICATION_STATUS.INSUFFICIENT_DATA);

// Excessive skew must never produce overall match
const skewedReport = verifyDomain({
  domain: 'example.com',
  dns: dnsMatch,
  rdap: rdapMatch,
  dnsObservedAt: '2026-01-01T00:00:00Z',
  rdapObservedAt: '2026-01-05T00:00:00Z',
  maxSkewSeconds: 3600
});
assert.equal(skewedReport.overall_status, VERIFICATION_STATUS.INCOMPLETE);

// Conflicting statuses: NS mismatch => mismatch
const conflictReport = verifyDomain({
  domain: 'example.com',
  dns: dnsMatch,
  rdap: { nameservers: ['ns9.example.com'], dnssec: true },
  dnsObservedAt: '2026-01-01T12:00:00Z',
  rdapObservedAt: '2026-01-01T12:05:00Z'
});
assert.equal(conflictReport.overall_status, VERIFICATION_STATUS.MISMATCH);

// Partial DNSSEC data with matching NS must not become match
const partialDnssecReport = verifyDomain({
  domain: 'example.com',
  dns: dnsMatch,
  rdap: { nameservers: rdapMatch.nameservers },
  dnsObservedAt: '2026-01-01T12:00:00Z',
  rdapObservedAt: '2026-01-01T12:05:00Z'
});
assert.equal(partialDnssecReport.overall_status, VERIFICATION_STATUS.INSUFFICIENT_DATA);

// Single snapshot.queriedAt must NOT be reused as two independent timestamps
const singleTsHandlers = createIntelligenceToolHandlers({
  origin: 'https://mock.test',
  fetchJson: async () => ({
    ok: true,
    status: 200,
    body: {
      status: 'ok',
      data: { snapshot: { dns: dnsMatch, rdap: rdapMatch, queriedAt: '2026-01-01T12:00:00Z' }, securityAudit: null },
      evidence: []
    }
  })
});
const singleTsVerify = JSON.parse((await singleTsHandlers.intel_verify_domain({ domain: 'example.com' })).content[0].text);
assert.equal(singleTsVerify.overall_status, VERIFICATION_STATUS.INSUFFICIENT_DATA);
assert.equal(singleTsVerify.temporal_alignment.status, VERIFICATION_STATUS.INSUFFICIENT_DATA);

// Upstream status: 'unavailable' must return MCP error even on HTTP 200
const unavailHandlers = createIntelligenceToolHandlers({
  origin: 'https://mock.test',
  fetchJson: async () => ({
    ok: true,
    status: 200,
    body: { status: 'unavailable', error: { code: 'ledger_unavailable', message: 'Disabled', retryable: true } }
  })
});
assert.equal((await unavailHandlers.intel_verify_domain({ domain: 'example.com' })).isError, true);

// Strict ISO 8601 validation (requires timezone, rejects invalid calendar dates)
assert.equal(validateIsoTimestamp('2026-01-01T12:00:00'), null);
assert.equal(validateIsoTimestamp('2026-02-30T00:00:00Z'), null);
assert.equal(validateIsoTimestamp('2026-01-01T12:00:00+02:00'), '2026-01-01T10:00:00.000Z');
assert.equal(validateIsoTimestamp('2026-01-01T12:00:00+25:00'), null);

// All MCP handlers must treat HTTP 200 with status: 'unavailable' or 'error' as errors
assert.equal((await unavailHandlers.intel_get_domain_current({ domain: 'example.com' })).isError, true);
assert.equal((await unavailHandlers.intel_get_domain_history({ domain: 'example.com' })).isError, true);
assert.equal((await unavailHandlers.intel_get_domain_changes({ domain: 'example.com', since: '2026-01-01T00:00:00Z' })).isError, true);
assert.equal((await unavailHandlers.intel_get_evidence({ id: 'obs_' + 'd'.repeat(40) })).isError, true);
assert.equal((await unavailHandlers.intel_research_domain({ domain: 'example.com' })).isError, true);

// Strict DNS hostname validation (empty labels, hyphens, lengths, IDNA, root, null MX)
assert.equal(normalizeDnsName('a..b.com'), null);
assert.equal(normalizeDnsName('-bad.example.com'), null);
assert.equal(normalizeDnsName('bad-.example.com'), null);
assert.equal(normalizeDnsName('bad name.example.com'), null);
assert.equal(normalizeDnsName('bad_label.example.com'), null);
assert.equal(normalizeDnsName('a'.repeat(64) + '.com'), null);
assert.equal(normalizeDnsName(('a'.repeat(50) + '.').repeat(6) + 'com'), null);
assert.equal(normalizeDnsName('.'), null);
assert.equal(normalizeDnsName('.', { allowRoot: true }), '.');
assert.equal(normalizeDnsName('bücher.de'), 'xn--bcher-kva.de');
assert.equal(normalizeMxData('0 .'), '0 .');
assert.equal(normalizeMxData('10 -invalid.example.com'), '10 -invalid.example.com');

// Raw vs normalized nameserver preservation (malformed value MUST prevent match/partial_match)
const rawCompare = compareDnsAndRdapNameservers(
  { recordSets: [{ type: 'NS', records: [{ data: 'NS1.EXAMPLE.COM.' }, { data: 'bad..ns.example' }] }] },
  { nameservers: ['ns1.example.com', 'invalid_ns'] }
);
assert.equal(rawCompare.status, VERIFICATION_STATUS.INCOMPLETE);
assert.deepEqual(rawCompare.dns_nameservers, ['ns1.example.com']);
assert.deepEqual(rawCompare.invalid_dns_nameservers, ['bad..ns.example']);
assert.deepEqual(rawCompare.rdap_nameservers, ['ns1.example.com']);
assert.deepEqual(rawCompare.invalid_rdap_nameservers, ['invalid_ns']);

// Full verifyDomain with a malformed NS must never return overall match
const malformedFullReport = verifyDomain({
  domain: 'example.com',
  dns: { recordSets: [{ type: 'NS', records: [{ data: 'ns1.example.com' }, { data: 'bad..ns.example' }] }] },
  rdap: { nameservers: ['ns1.example.com'] },
  dnsObservedAt: '2026-01-01T12:00:00Z',
  rdapObservedAt: '2026-01-01T12:05:00Z'
});
assert.equal(malformedFullReport.overall_status, VERIFICATION_STATUS.INCOMPLETE);

console.log('Domain verification & Intelligence MCP unit tests passed.');
