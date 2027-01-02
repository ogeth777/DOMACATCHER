import assert from "node:assert/strict";
import {
  DNS_RECORD_TYPES,
  getDomainSnapshot,
  isDomainInputError,
  lookupDomainDns,
  lookupDomainRdap
} from "../docs/cloudflare/domain-intelligence-source/domain-intelligence.js";
import { compareDomainSnapshots, monitorDomainChanges } from "../docs/cloudflare/domain-intelligence-source/domain-watchlist.js";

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
// RDAP failures must be isolated from DNS: a bootstrap, network, timeout,
// HTTP or JSON failure returns an explicit partial RDAP object instead of
// rejecting the whole snapshot, and invents no registration fields.
const originalFetch = globalThis.fetch;
let bootstrapBehavior = "throw";
let rdapBehavior = "success";
function jsonResponse(body, init = {}) {
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" }, ...init });
}
globalThis.fetch = async (url) => {
  const parsed = new URL(String(url));
  if (parsed.hostname === "data.iana.org" && parsed.pathname === "/rdap/dns.json") {
    if (bootstrapBehavior === "throw") throw new TypeError("fetch failed");
    if (bootstrapBehavior === "http500") return new Response("bootstrap down", { status: 500 });
    if (bootstrapBehavior === "invalid") return jsonResponse({ version: "1.0" });
    return jsonResponse({
      version: "1.0",
      services: [
        [["com"], ["https://rdap.verisign.com/com/v1/"]],
        [["xyz"], ["https://rdap.centralnic.com/xyz/"]]
      ]
    });
  }
  if (parsed.hostname === "cloudflare-dns.com") {
    const name = parsed.searchParams.get("name");
    const type = parsed.searchParams.get("type");
    const data = type === "A" ? "192.0.2.1" : type === "NS" ? "ns1.example.com." : "";
    return jsonResponse({ Status: 0, AD: true, Answer: data ? [{ name, type: type === "A" ? 1 : 2, TTL: 300, data }] : [] });
  }
  if (parsed.hostname === "rdap.verisign.com" || parsed.hostname === "rdap.centralnic.com") {
    if (rdapBehavior === "throw") throw new TypeError("fetch failed");
    if (rdapBehavior === "timeout") {
      const error = new Error("timed out");
      error.name = "TimeoutError";
      throw error;
    }
    if (rdapBehavior === "http503") return new Response("upstream unavailable", { status: 503 });
    if (rdapBehavior === "http404") return jsonResponse({ errorCode: 404, title: "not found" }, { status: 404 });
    if (rdapBehavior === "invalidJson") return new Response("not json", { status: 200, headers: { "content-type": "application/json" } });
    const domain = decodeURIComponent(parsed.pathname.split("/domain/")[1] || "example.com");
    return jsonResponse({
      handle: "TEST-HANDLE",
      ldhName: domain.toUpperCase(),
      status: ["client update prohibited"],
      events: [
        { eventAction: "registration", eventDate: "2020-01-01T00:00:00Z" },
        { eventAction: "expiration", eventDate: "2030-01-01T00:00:00Z" }
      ],
      nameservers: [{ ldhName: "NS1.EXAMPLE.COM" }],
      secureDNS: { delegationSigned: true },
      notices: [{ title: "Terms", description: ["Example terms"] }]
    });
  }
  throw new Error("Unexpected fetch in test: " + parsed);
};
try {
  bootstrapBehavior = "throw";
  let result = await lookupDomainRdap("crytoedge.xyz");
  assert.equal(result.found, false);
  assert.match(result.reason, /bootstrap.*unreachable/);
  assert.equal(result.source, "https://data.iana.org/rdap/dns.json");
  assert.ok(!("registeredName" in result), "bootstrap failure must not invent registeredName");

  bootstrapBehavior = "invalid";
  result = await lookupDomainRdap("crytoedge.xyz");
  assert.equal(result.found, false);
  assert.match(result.reason, /bootstrap response was invalid/);

  bootstrapBehavior = "http500";
  result = await lookupDomainRdap("crytoedge.xyz");
  assert.equal(result.found, false);
  assert.match(result.reason, /bootstrap lookup failed with HTTP 500/);

  bootstrapBehavior = "success";
  rdapBehavior = "success";
  const snapshot = await getDomainSnapshot("example.com", ["A"]);
  assert.equal(snapshot.rdap.found, true);
  assert.deepEqual(
    Object.keys(snapshot.rdap).sort(),
    ["dnssec", "domain", "events", "found", "handle", "nameservers", "notices", "privacy", "queriedAt", "rdapServer", "registeredName", "source", "statuses"].sort(),
    "successful RDAP schema must remain unchanged"
  );
  assert.equal(snapshot.dns.recordSets[0].records[0].data, "192.0.2.1");

  rdapBehavior = "http503";
  const xyzSnapshot = await getDomainSnapshot("crytoedge.xyz", ["A", "NS"]);
  assert.equal(xyzSnapshot.dns.domain, "crytoedge.xyz");
  assert.equal(xyzSnapshot.dns.recordSets.length, 2);
  assert.equal(xyzSnapshot.rdap.found, false);
  assert.match(xyzSnapshot.rdap.reason, /authoritative RDAP service returned HTTP 503/);
  assert.equal(xyzSnapshot.rdap.rdapServer, "https://rdap.centralnic.com/xyz/");
  assert.equal(xyzSnapshot.rdap.source, "https://rdap.centralnic.com/xyz/domain/crytoedge.xyz");
  assert.ok(!("registeredName" in xyzSnapshot.rdap), "HTTP failure must not invent registration fields");

  rdapBehavior = "throw";
  result = await lookupDomainRdap("crytoedge.xyz");
  assert.equal(result.found, false);
  assert.match(result.reason, /registry service was unreachable/);

  rdapBehavior = "timeout";
  result = await lookupDomainRdap("crytoedge.xyz");
  assert.equal(result.found, false);
  assert.match(result.reason, /timed out/);

  rdapBehavior = "invalidJson";
  result = await lookupDomainRdap("crytoedge.xyz");
  assert.equal(result.found, false);
  assert.match(result.reason, /invalid JSON/);

  rdapBehavior = "http404";
  result = await lookupDomainRdap("crytoedge.xyz");
  assert.equal(result.found, false);
  assert.equal(result.reason.startsWith("RDAP lookup unavailable:"), false, "definitive 404 must not be marked transient");
  assert.match(result.reason, /no registration record/);

  // Transient RDAP failure during monitoring preserves the last known-good
  // RDAP baseline instead of reporting false registration drift.
  rdapBehavior = "http503";
  const previousComparable = {
    dns: { recordSets: [{ type: "A", status: "NOERROR", statusCode: 0, dnssecValidated: true, records: ["192.0.2.1"] }] },
    rdap: {
      found: true,
      registeredName: "EXAMPLE.COM",
      statuses: ["client update prohibited"],
      events: [{ action: "registration", date: "2020-01-01T00:00:00Z" }],
      nameservers: ["NS1.EXAMPLE.COM"],
      dnssec: true
    }
  };
  const monitor = await monitorDomainChanges({
    domains: ["example.com"],
    baseline: [{ domain: "example.com", snapshot: previousComparable }],
    recordTypes: ["A"]
  });
  assert.equal(monitor.domainsWithErrors, 0);
  assert.equal(monitor.results[0].status, "checked");
  assert.equal(monitor.results[0].changeStatus, "unchanged");
  assert.equal(monitor.results[0].changes.length, 0);
  assert.equal(monitor.results[0].currentSnapshot.rdap.found, false);
  assert.match(monitor.results[0].currentSnapshot.rdap.reason, /HTTP 503/);
  assert.equal(monitor.baselineForNextRun[0].snapshot.rdap.found, true, "transient RDAP failure must preserve the previous RDAP baseline");
} finally {
  globalThis.fetch = originalFetch;
}
console.log("Domain Intelligence source-mirror tests passed: hostname validation, DNS/RDAP change comparison, and RDAP failure isolation.");
