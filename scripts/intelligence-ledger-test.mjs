import assert from "node:assert/strict";
import { normalizeDomain, buildDomainFacets } from "../workers/market-pulse/ledger.js";

assert.equal(normalizeDomain("Example.COM"), "example.com");
assert.equal(normalizeDomain("example.com."), "example.com");
assert.equal(normalizeDomain("bücher.com"), "xn--bcher-kva.com");

for (const value of [
  "", "localhost", "127.0.0.1", "example.local", "example.test",
  "https://example.com", "example.com/path", "example.com:443",
  "user@example.com", "foo..com", "-bad.example.com", "bad-.example.com"
]) {
  assert.throws(() => normalizeDomain(value), undefined, "must reject " + value);
}

const baseSnapshot = {
  domain: "example.com",
  dns: {
    recordSets: [
      { type: "A", queryName: "example.com", status: "NOERROR", statusCode: 0, dnssecValidated: true, records: [
        { name: "example.com", data: "192.0.2.1", ttl: 300 },
        { name: "example.com", data: "192.0.2.2", ttl: 300 }
      ] },
      { type: "MX", queryName: "example.com", status: "NOERROR", statusCode: 0, dnssecValidated: false, records: [
        { name: "example.com", data: "10 mail.example.com", ttl: 600 }
      ] }
    ]
  },
  rdap: {
    found: true, registeredName: "EXAMPLE.COM",
    statuses: ["client transfer prohibited", "active"],
    events: [{ action: "registration", date: "2020-01-01" }],
    nameservers: ["ns2.example.com", "ns1.example.com"], dnssec: true
  }
};
const security = {
  checkedAt: "2026-12-28T00:00:00.000Z",
  findings: [
    { id: "spf", severity: "pass", title: "SPF present", detail: "One SPF record", evidence: ["txt"] },
    { id: "dmarc", severity: "warning", title: "DMARC absent", detail: "No DMARC", evidence: ["dmarc"] }
  ],
  summary: { pass: 1, warning: 1, info: 0, unknown: 0 }
};
const first = buildDomainFacets(baseSnapshot, security);
const reorderedSnapshot = structuredClone(baseSnapshot);
reorderedSnapshot.dns.recordSets.reverse();
reorderedSnapshot.dns.recordSets[1].records.reverse();
reorderedSnapshot.rdap.statuses.reverse();
reorderedSnapshot.rdap.nameservers.reverse();
const second = buildDomainFacets(reorderedSnapshot, { ...security, findings: [...security.findings].reverse() });
const map = (facets) => new Map(facets.map((facet) => [facet.facet, JSON.stringify(facet.payload)]));
assert.deepEqual(map(first), map(second), "unordered source fields must produce deterministic facet payloads");
assert.equal(first.find((facet) => facet.facet === "dns:A").payload.records.length, 2);
assert.equal("ttl" in first.find((facet) => facet.facet === "dns:A").payload.records[0], false);
assert.deepEqual(first.find((facet) => facet.facet === "rdap:statuses").payload, ["active", "client transfer prohibited"]);
assert.deepEqual(first.find((facet) => facet.facet === "rdap:nameservers").payload, ["ns1.example.com", "ns2.example.com"]);
assert.equal(first.find((facet) => facet.facet === "dns_security:findings").payload[0].id, "dmarc");
assert.equal(first.length, 9);

console.log("Intelligence Ledger unit checks passed: domain validation, IDNA normalization, deterministic evidence facets, TTL-independent DNS snapshots, and sorted RDAP/security fields.");
