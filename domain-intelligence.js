export class DomainInputError extends TypeError {};

export const DNS_RECORD_TYPES = Object.freeze(["A", "AAAA", "CAA", "CNAME", "MX", "NS", "SOA", "SRV", "TXT", "HTTPS", "SVCB"]);
const DEFAULT_RECORD_TYPES = ["A", "AAAA", "MX", "NS", "TXT"];
const DNS_RESOLVER = "https://cloudflare-dns.com/dns-query";
const RDAP_BOOTSTRAP = "https://data.iana.org/rdap/dns.json";
const LOOKUP_TIMEOUT_MS = 8000;

export function normalizeDomain(input) {
  const raw = typeof input === "string" ? input.trim() : "";
  if (!raw || raw.length > 253 || /[\s/@?#\\]/.test(raw) || raw.includes("://")) {
    throw new DomainInputError("Provide a hostname only, such as example.com.");
  }
  let url;
  try {
    url = new URL("https://" + raw.replace(/\.$/, "") + "/");
  } catch {
    throw new DomainInputError("The domain name is not valid.");
  }
  if (url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash) {
    throw new DomainInputError("Provide a domain name only, without a URL, port, or path.");
  }
  const domain = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!domain || domain.length > 253 || !domain.includes(".") || /^(\d{1,3}\.){3}\d{1,3}$/.test(domain)) {
    throw new DomainInputError("Provide a public DNS domain name, not an IP address or local hostname.");
  }
  const labels = domain.split(".");
  if (labels.some(label => !label || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) {
    throw new DomainInputError("The domain name contains an invalid DNS label.");
  }
  return domain;
}

function timeoutSignal() {
  return typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(LOOKUP_TIMEOUT_MS)
    : undefined;
}

function dnsStatusName(code) {
  return ({ 0: "NOERROR", 1: "FORMERR", 2: "SERVFAIL", 3: "NXDOMAIN", 4: "NOTIMP", 5: "REFUSED" })[code] || "UNKNOWN";
}

function normalizeRecordTypes(recordTypes) {
  if (recordTypes === undefined || recordTypes === null) return DEFAULT_RECORD_TYPES;
  if (!Array.isArray(recordTypes) || recordTypes.length < 1 || recordTypes.length > 5) {
    throw new DomainInputError("Choose between one and five DNS record types.");
  }
  const types = [...new Set(recordTypes.map(type => String(type).toUpperCase()))];
  if (types.some(type => !DNS_RECORD_TYPES.includes(type))) {
    throw new DomainInputError("Unsupported DNS record type. Supported: " + DNS_RECORD_TYPES.join(", "));
  }
  return types;
}

export async function lookupDomainDns(input, recordTypes, fetchImpl = fetch) {
  const domain = normalizeDomain(input);
  const types = normalizeRecordTypes(recordTypes);
  const recordSets = await Promise.all(types.map(async type => {
    const url = new URL(DNS_RESOLVER);
    url.searchParams.set("name", domain);
    url.searchParams.set("type", type);
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/dns-json" },
      signal: timeoutSignal()
    });
    if (!response.ok) throw new Error("DNS resolver returned HTTP " + response.status + " for " + type + ".");
    const payload = await response.json();
    const statusCode = Number.isInteger(payload.Status) ? payload.Status : null;
    return {
      type,
      statusCode,
      status: statusCode === null ? "UNKNOWN" : dnsStatusName(statusCode),
      dnssecValidated: payload.AD === true,
      records: Array.isArray(payload.Answer)
        ? payload.Answer.map(record => ({
            name: String(record.name || "").replace(/\.$/, ""),
            ttl: Number.isFinite(record.TTL) ? record.TTL : null,
            data: String(record.data || "")
          }))
        : []
    };
  }));
  return {
    domain,
    queriedAt: new Date().toISOString(),
    resolver: DNS_RESOLVER,
    recordSets,
    notes: [
      "DNS answers are resolver observations and may reflect caching or delegation state.",
      "DNS records do not establish legal ownership or prove that a website is safe."
    ]
  };
}

let cachedBootstrap = null;
let cachedBootstrapExpiresAt = 0;

async function getRdapBootstrap(fetchImpl) {
  if (cachedBootstrap && Date.now() < cachedBootstrapExpiresAt) return cachedBootstrap;
  const response = await fetchImpl(RDAP_BOOTSTRAP, {
    headers: { Accept: "application/json" },
    signal: timeoutSignal()
  });
  if (!response.ok) throw new Error("IANA RDAP bootstrap returned HTTP " + response.status + ".");
  const value = await response.json();
  if (!Array.isArray(value.services)) throw new Error("IANA RDAP bootstrap response was invalid.");
  cachedBootstrap = value;
  cachedBootstrapExpiresAt = Date.now() + 60 * 60 * 1000;
  return value;
}

function rdapBaseForDomain(bootstrap, domain) {
  const tld = domain.split(".").at(-1);
  const service = bootstrap.services.find(entry =>
    Array.isArray(entry) && Array.isArray(entry[0]) && Array.isArray(entry[1]) &&
    entry[0].some(value => String(value).toLowerCase() === tld)
  );
  const base = service?.[1]?.find(value => typeof value === "string" && value.startsWith("https://"));
  return base ? base.replace(/\/+$/, "") + "/" : null;
}

function safeRdapEvents(events) {
  if (!Array.isArray(events)) return [];
  const allowed = new Set(["registration", "expiration", "last changed", "last update of rdap database"]);
  return events
    .filter(event => allowed.has(String(event.eventAction || "").toLowerCase()))
    .map(event => ({
      action: String(event.eventAction || "").toLowerCase(),
      date: typeof event.eventDate === "string" ? event.eventDate : null
    }));
}

export async function lookupDomainRdap(input, fetchImpl = fetch) {
  const domain = normalizeDomain(input);
  const bootstrap = await getRdapBootstrap(fetchImpl);
  const base = rdapBaseForDomain(bootstrap, domain);
  if (!base) {
    return {
      domain,
      found: false,
      queriedAt: new Date().toISOString(),
      source: RDAP_BOOTSTRAP,
      reason: "IANA has no RDAP service listed for this top-level domain."
    };
  }
  const sourceUrl = base + "domain/" + encodeURIComponent(domain);
  const response = await fetchImpl(sourceUrl, {
    headers: { Accept: "application/rdap+json, application/json" },
    signal: timeoutSignal()
  });
  if (response.status === 404) {
    return { domain, found: false, queriedAt: new Date().toISOString(), rdapServer: base, source: sourceUrl, reason: "The RDAP service returned no registration record for this domain." };
  }
  if (!response.ok) throw new Error("The authoritative RDAP service returned HTTP " + response.status + ".");
  const data = await response.json();
  return {
    domain,
    found: true,
    queriedAt: new Date().toISOString(),
    rdapServer: base,
    source: sourceUrl,
    handle: typeof data.handle === "string" ? data.handle : null,
    registeredName: typeof data.ldhName === "string" ? data.ldhName : domain,
    statuses: Array.isArray(data.status) ? data.status.map(value => String(value)) : [],
    events: safeRdapEvents(data.events),
    nameservers: Array.isArray(data.nameservers)
      ? data.nameservers.map(server => String(server.ldhName || server.unicodeName || "")).filter(Boolean)
      : [],
    dnssec: typeof data.secureDNS?.delegationSigned === "boolean" ? data.secureDNS.delegationSigned : null,
    notices: Array.isArray(data.notices)
      ? data.notices.slice(0, 5).map(notice => ({
          title: typeof notice.title === "string" ? notice.title : "",
          description: Array.isArray(notice.description) ? notice.description.map(String).slice(0, 3) : []
        }))
      : [],
    privacy: "Registrant contact details are intentionally omitted from this public response."
  };
}

export async function getDomainSnapshot(input, recordTypes, fetchImpl = fetch) {
  const domain = normalizeDomain(input);
  const [dns, rdap] = await Promise.all([
    lookupDomainDns(domain, recordTypes, fetchImpl),
    lookupDomainRdap(domain, fetchImpl)
  ]);
  return {
    domain,
    queriedAt: new Date().toISOString(),
    dns,
    rdap,
    disclaimer: "A DNS/RDAP snapshot is technical reference data, not proof of legal ownership, domain availability, trademark clearance, or website safety. Verify material decisions against the authoritative registry and current DNS delegation."
  };
}
