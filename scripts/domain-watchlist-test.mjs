import assert from 'node:assert/strict';
import { buildDomainWatchSnapshot, compareDomainWatchSnapshots } from '../domain-watchlist.js';

const previous = buildDomainWatchSnapshot({
  domain: 'example.com',
  queriedAt: '2026-12-25T10:00:00.000Z',
  dns: {
    resolver: 'https://cloudflare-dns.com/dns-query',
    recordSets: [
      { type: 'A', status: 'NOERROR', dnssecValidated: true, records: [{ name: 'example.com', ttl: 30, data: '192.0.2.1' }] },
      { type: 'MX', status: 'NOERROR', dnssecValidated: true, records: [{ name: 'example.com', ttl: 60, data: '10 mail.example.com.' }] }
    ]
  },
  rdap: {
    found: true,
    registeredName: 'EXAMPLE.COM',
    statuses: ['client transfer prohibited'],
    nameservers: ['NS1.EXAMPLE.NET'],
    dnssec: true,
    events: [
      { action: 'registration', date: '2020-01-01T00:00:00Z' },
      { action: 'last update of rdap database', date: '2026-12-25T09:00:00Z' }
    ],
    source: 'https://rdap.example/domain/example.com'
  }
});

const sameExceptVolatileFields = buildDomainWatchSnapshot({
  domain: 'example.com',
  queriedAt: '2026-12-26T10:00:00.000Z',
  dns: {
    resolver: 'https://cloudflare-dns.com/dns-query',
    recordSets: [
      { type: 'A', status: 'NOERROR', dnssecValidated: true, records: [{ name: 'example.com', ttl: 300, data: '192.0.2.1' }] },
      { type: 'MX', status: 'NOERROR', dnssecValidated: true, records: [{ name: 'example.com', ttl: 120, data: '10 mail.example.com.' }] }
    ]
  },
  rdap: {
    found: true,
    registeredName: 'EXAMPLE.COM',
    statuses: ['client transfer prohibited'],
    nameservers: ['NS1.EXAMPLE.NET'],
    dnssec: true,
    events: [
      { action: 'registration', date: '2020-01-01T00:00:00Z' },
      { action: 'last update of rdap database', date: '2026-12-26T09:00:00Z' }
    ],
    source: 'https://rdap.example/domain/example.com'
  }
});

assert.equal(compareDomainWatchSnapshots(previous, sameExceptVolatileFields).length, 0, 'TTL and observation timestamps must not trigger false changes');

const changed = buildDomainWatchSnapshot({
  domain: 'example.com',
  queriedAt: '2026-12-26T11:00:00.000Z',
  dns: {
    resolver: 'https://cloudflare-dns.com/dns-query',
    recordSets: [
      { type: 'A', status: 'NOERROR', dnssecValidated: true, records: [{ name: 'example.com', ttl: 300, data: '198.51.100.10' }] },
      { type: 'MX', status: 'NOERROR', dnssecValidated: false, records: [{ name: 'example.com', ttl: 120, data: '20 mail.example.net.' }] }
    ]
  },
  rdap: {
    found: true,
    registeredName: 'EXAMPLE.COM',
    statuses: ['client transfer prohibited', 'client update prohibited'],
    nameservers: ['NS2.EXAMPLE.NET'],
    dnssec: false,
    events: [
      { action: 'registration', date: '2020-01-01T00:00:00Z' },
      { action: 'expiration', date: '2027-01-01T00:00:00Z' }
    ],
    source: 'https://rdap.example/domain/example.com'
  }
});

const changes = compareDomainWatchSnapshots(previous, changed);
assert.ok(changes.some((change) => change.area === 'dns' && change.field === 'A records'));
assert.ok(changes.some((change) => change.area === 'rdap' && change.field === 'nameservers'));
assert.ok(changes.some((change) => change.area === 'rdap' && change.field === 'DNSSEC delegation indication'));
assert.ok(changes.some((change) => change.area === 'rdap' && change.field === 'registration lifecycle events'));
console.log('Domain Watchlist baseline and diff tests passed.');
