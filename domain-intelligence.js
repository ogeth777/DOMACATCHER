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


function sanitizeDnsText(value) {
  return String(value || "").replace(/mailto:[^,;\\s"]+/gi, "mailto:[redacted]");
}

async function queryPublicDns(name, type, fetchImpl = fetch) {
  const url = new URL(DNS_RESOLVER);
  url.searchParams.set("name", name);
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
    queryName: name,
    type,
    statusCode,
    status: statusCode === null ? "UNKNOWN" : dnsStatusName(statusCode),
    dnssecValidated: payload.AD === true,
    records: Array.isArray(payload.Answer)
      ? payload.Answer.map(record => ({
          name: String(record.name || "").replace(/\\.$/, ""),
          ttl: Number.isFinite(record.TTL) ? record.TTL : null,
          data: sanitizeDnsText(record.data)
        }))
      : []
  };
}

function firstPolicyValue(records, prefix) {
  return records.find(record => new RegExp("^\\\\s*\\\\\"?" + prefix, "i").test(record.data))?.data || null;
}

/**
 * Read-only evidence-based review of publicly visible DNS email and issuance controls.
 * This intentionally reports observations rather than a numeric security score.
 */
export async function auditDomainDnsSecurity(input, fetchImpl = fetch) {
  const domain = normalizeDomain(input);
  const checks = [
    ["mx", domain, "MX"],
    ["txt", domain, "TXT"],
    ["dmarc", "_dmarc." + domain, "TXT"],
    ["caa", domain, "CAA"],
    ["ds", domain, "DS"],
    ["mtaSts", "_mta-sts." + domain, "TXT"],
    ["tlsReporting", "_smtp._tls." + domain, "TXT"]
  ];
  const entries = await Promise.all(checks.map(async ([key, name, type]) =>
    [key, await queryPublicDns(name, type, fetchImpl)]
  ));
  const evidence = Object.fromEntries(entries);
  const findings = [];
  const add = (id, severity, title, detail, evidenceRefs) =>
    findings.push({ id, severity, title, detail, evidence: evidenceRefs });

  const mx = evidence.mx.records;
  const rootTxt = evidence.txt.records.map(record => record.data);
  const spf = rootTxt.filter(value => /^\\s*"?v=spf1\\b/i.test(value));
  const dmarc = evidence.dmarc.records.map(record => record.data)
    .filter(value => /^\\s*"?v=DMARC1\\b/i.test(value));
  const caa = evidence.caa.records;
  const ds = evidence.ds.records;
  const mta = evidence.mtaSts.records.map(record => record.data)
    .filter(value => /^\\s*"?v=STSv1\\b/i.test(value));
  const tlsRpt = evidence.tlsReporting.records.map(record => record.data)
    .filter(value => /^\\s*"?v=TLSRPTv1\\b/i.test(value));

  if (!mx.length) {
    add("mx-records", "info", "No MX answer returned",
      "The resolver returned no MX answer for the apex domain. This is not a problem for a domain that does not receive email.",
      ["mx"]);
  } else {
    add("mx-records", "pass", "MX records found",
      "The domain publishes " + mx.length + " MX answer record(s).",
      ["mx"]);
  }

  if (spf.length === 0) {
    add("spf", mx.length ? "warning" : "info", "No SPF record found",
      mx.length
        ? "MX records are present, but no TXT record beginning with v=spf1 was returned. Verify the intended email-sending configuration."
        : "No SPF record was returned. Add one only if this domain sends email.",
      ["txt", "mx"]);
  } else if (spf.length > 1) {
    add("spf", "warning", "Multiple SPF records found",
      "More than one SPF record was returned. A domain should publish a single SPF policy record; review the DNS configuration.",
      ["txt"]);
  } else if (/(^|\\s)\\+all(?:\\s|$)/i.test(spf[0])) {
    add("spf", "warning", "SPF uses +all",
      "The SPF policy appears to authorize every sender. Review this policy with the domain's mail administrator.",
      ["txt"]);
  } else {
    add("spf", "pass", "One SPF record found",
      "One SPF policy record was returned. This check does not evaluate every included mechanism or the complete SPF lookup limit.",
      ["txt"]);
  }

  if (dmarc.length === 0) {
    add("dmarc", mx.length ? "warning" : "info", "No DMARC record found",
      mx.length
        ? "No DMARC TXT record was returned at _dmarc. Verify the intended domain email-authentication policy."
        : "No DMARC record was returned. This may be intentional when the domain does not send or receive email.",
      ["dmarc", "mx"]);
  } else if (dmarc.length > 1) {
    add("dmarc", "warning", "Multiple DMARC records found",
      "More than one DMARC policy record was returned. Verify the DNS configuration against the DMARC specification.",
      ["dmarc"]);
  } else {
    const policy = dmarc[0].match(/(?:^|;)\\s*p\\s*=\\s*(none|quarantine|reject)\\b/i)?.[1]?.toLowerCase() || null;
    if (policy === "none") {
      add("dmarc", "info", "DMARC monitoring policy",
        "A DMARC record is present with p=none. It requests reporting/monitoring rather than quarantine or rejection.",
        ["dmarc"]);
    } else if (policy === "quarantine" || policy === "reject") {
      add("dmarc", "pass", "DMARC enforcement policy published",
        "A DMARC record is present with p=" + policy + ". This reports the published policy only; it does not test mail delivery or alignment.",
        ["dmarc"]);
    } else {
      add("dmarc", "unknown", "DMARC policy needs review",
        "A DMARC record was returned, but a recognized p= policy could not be extracted.",
        ["dmarc"]);
    }
  }

  if (caa.length) {
    add("caa", "pass", "CAA records found",
      "The domain publishes " + caa.length + " CAA answer record(s), which can express which certificate authorities may issue certificates.",
      ["caa"]);
  } else {
    add("caa", "info", "No CAA answer returned",
      "No CAA record was returned. CAA is optional; the absence of a record does not by itself mean HTTPS is unsafe.",
      ["caa"]);
  }

  if (ds.length) {
    const validated = entries.some(([key, result]) => key === "ds" && result.dnssecValidated);
    add("dnssec", validated ? "pass" : "unknown",
      validated ? "DS record returned with resolver validation indication" : "DS record returned; validation not indicated",
      validated
        ? "A DS answer was returned and the DNS-over-HTTPS resolver set the authenticated-data flag. This is resolver evidence, not an independent end-to-end DNSSEC test."
        : "A DS answer was returned, but this resolver response did not indicate authenticated data. Confirm the delegation chain with an independent DNSSEC validator.",
      ["ds"]);
  } else {
    add("dnssec", "info", "No DS answer returned",
      "No DS record was returned for the domain. The response alone does not establish whether the zone is intentionally unsigned or whether DNSSEC is configured correctly.",
      ["ds"]);
  }

  add("mta-sts", mta.length ? "pass" : "info",
    mta.length ? "MTA-STS TXT record found" : "No MTA-STS TXT record returned",
    mta.length
      ? "An MTA-STS discovery TXT record was returned. This check does not fetch or validate the HTTPS policy file."
      : "No MTA-STS discovery TXT record was returned. MTA-STS is optional.",
    ["mtaSts"]);

  add("tls-reporting", tlsRpt.length ? "pass" : "info",
    tlsRpt.length ? "SMTP TLS reporting TXT record found" : "No SMTP TLS reporting TXT record returned",
    tlsRpt.length
      ? "An SMTP TLS reporting TXT record was returned. Reporting delivery and mailbox ownership are not tested."
      : "No SMTP TLS reporting TXT record was returned. TLS reporting is optional.",
    ["tlsReporting"]);

  return {
    domain,
    checkedAt: new Date().toISOString(),
    resolver: DNS_RESOLVER,
    checks: [
      "MX mail-routing records",
      "SPF policy in apex TXT records",
      "DMARC policy at _dmarc",
      "CAA certificate-authority policy",
      "DS delegation records and resolver AD indication",
      "MTA-STS discovery TXT record",
      "SMTP TLS reporting TXT record"
    ],
    evidence,
    findings,
    summary: {
      pass: findings.filter(item => item.severity === "pass").length,
      warning: findings.filter(item => item.severity === "warning").length,
      info: findings.filter(item => item.severity === "info").length,
      unknown: findings.filter(item => item.severity === "unknown").length
    },
    limitations: [
      "This is a DNS evidence review, not a penetration test, vulnerability scan, mail-delivery test, certificate check or guarantee that a domain or website is safe.",
      "No DNS, registrar, mail-server or account settings are changed.",
      "SPF includes, DMARC policy inheritance, MTA-STS policy files, TLS report delivery and complete DNSSEC chains are not fully validated.",
      "TXT values containing mailto destinations are redacted in the returned evidence."
    ],
    sources: [
      "https://www.rfc-editor.org/rfc/rfc7208",
      "https://www.rfc-editor.org/rfc/rfc7489",
      "https://www.rfc-editor.org/rfc/rfc8659",
      "https://www.rfc-editor.org/rfc/rfc8461",
      "https://www.rfc-editor.org/rfc/rfc8460",
      "https://www.rfc-editor.org/rfc/rfc4034"
    ]
  };
}
