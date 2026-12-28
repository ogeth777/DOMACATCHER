import assert from "node:assert/strict";
import {
  DNS_RECORD_TYPES,
  isDomainInputError,
  lookupDomainDns
} from "../docs/cloudflare/domain-intelligence-source/domain-intelligence.js";
import { compareDomainSnapshots } from "../docs/cloudflare/domain-intelligence-source/domain-watchlist.js";

assert.ok(DNS_RECORD_TYPES.includes("A") && DNS_RECORD_TYPES.includes("HTTPS"));
await assert.rejects(() => lookupDomainDns("https://example.com"), error => isDomainInputError(error));
await assert.rejects(() => lookupDomainDns("example.com/path"), error => isDomainInputError(error));
await assert.rejects(() => lookupDomainDns("localhost"), error => isDomainInputError(error));

const previous = {
  dns: { recordSets: [{ type: "A", status: "NOERROR", statusCode: 0, dnssecValidated: true, records: ["192.0.2.1"] }] },
  rdap: { found: true, statuses: ["active"], events: [{ action: "registration", date: "2020-01-01T00:00:00Z" }], nameservers: ["ns1.example.com"], dnssec: true }
};
const unchanged = structuredClone(previous);
const same = compareDomainSnapshots(previous, unchanged);
assert.equal(same.length, 0, "Identical evidence must not produce change alerts");
const changed = structuredClone(previous);
changed.dns.recordSets[0].records = ["192.0.2.2"];
changed.rdap.nameservers = ["ns2.example.com"];
const changes = compareDomainSnapshots(previous, changed);
assert.ok(changes.some(change => change.area === "dns_records"));
assert.ok(changes.some(change => change.area === "nameservers"));
console.log("Domain Intelligence source-mirror tests passed: hostname validation and DNS/RDAP change comparison.");
