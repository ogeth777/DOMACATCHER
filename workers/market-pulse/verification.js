import { normalizeDomain, normalizeDnsName, validateIsoTimestamp } from "./ledger.js";

export const VERIFICATION_STATUS = Object.freeze({
  MATCH: "match",
  MISMATCH: "mismatch",
  PARTIAL_MATCH: "partial_match",
  INSUFFICIENT_DATA: "insufficient_data",
  UNAVAILABLE: "unavailable",
  INCOMPLETE: "incomplete"
});

const DEFAULT_MAX_SKEW_SECONDS = 86400; // Configurable policy default (24h); not a verified operational guarantee of upstream collection cadence.
const MIN_MAX_SKEW_SECONDS = 60;
const MAX_MAX_SKEW_SECONDS = 604800; // 7 days
const EVIDENCE_ID_PATTERN = /^obs_[a-f0-9]{40}$/;

export function validateMaxSkewSeconds(value) {
  if (value === undefined) return DEFAULT_MAX_SKEW_SECONDS;
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
    throw new RangeError("maxSkewSeconds must be a finite integer.");
  }
  if (value < MIN_MAX_SKEW_SECONDS || value > MAX_MAX_SKEW_SECONDS) {
    throw new RangeError(`maxSkewSeconds must be between ${MIN_MAX_SKEW_SECONDS} and ${MAX_MAX_SKEW_SECONDS} seconds.`);
  }
  return value;
}

export function sanitizeEvidenceRefs(refs) {
  if (!Array.isArray(refs)) return [];
  return [...new Set(refs.filter((ref) => typeof ref === "string" && EVIDENCE_ID_PATTERN.test(ref)))];
}

function compareText(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function normalizeNameserverList(values) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map(normalizeDnsName).filter(Boolean))].sort(compareText);
}

export function extractDnsNameservers(dns) {
  const sets = Array.isArray(dns?.recordSets) ? dns.recordSets : [];
  const nsSet = sets.find((set) => String(set?.type || "").toUpperCase() === "NS");
  if (!nsSet) return { present: false, values: [], dnssecValidated: null, statusCode: null };
  const records = Array.isArray(nsSet.records) ? nsSet.records : [];
  return {
    present: true,
    values: normalizeNameserverList(records.map((r) => r?.data)),
    dnssecValidated: typeof nsSet.dnssecValidated === "boolean" ? nsSet.dnssecValidated : null,
    statusCode: Number.isInteger(nsSet.statusCode) ? nsSet.statusCode : null
  };
}

export function checkTemporalAlignment(tsA, tsB, maxSkewSeconds = DEFAULT_MAX_SKEW_SECONDS) {
  const isoA = validateIsoTimestamp(tsA);
  const isoB = validateIsoTimestamp(tsB);
  if (!isoA || !isoB) {
    return {
      aligned: null,
      status: VERIFICATION_STATUS.INSUFFICIENT_DATA,
      skew_seconds: null,
      max_skew_seconds: maxSkewSeconds,
      source_a_observed_at: isoA,
      source_b_observed_at: isoB,
      reason: "One or both observation timestamps are missing or invalid ISO 8601 values."
    };
  }
  const skewSeconds = Math.abs(Math.floor((Date.parse(isoA) - Date.parse(isoB)) / 1000));
  const aligned = skewSeconds <= maxSkewSeconds;
  return {
    aligned,
    status: aligned ? VERIFICATION_STATUS.MATCH : VERIFICATION_STATUS.INCOMPLETE,
    skew_seconds: skewSeconds,
    max_skew_seconds: maxSkewSeconds,
    source_a_observed_at: isoA,
    source_b_observed_at: isoB,
    reason: aligned
      ? "Observations fall within the temporal alignment window."
      : `Observation skew (${skewSeconds}s) exceeds the maximum allowed window (${maxSkewSeconds}s).`
  };
}

export function compareDnsAndRdapNameservers(dns, rdap, options = {}) {
  const paginationComplete = options.paginationComplete !== false;
  const evidenceRefs = Array.isArray(options.evidenceRefs) ? options.evidenceRefs : [];
  const caveats = [
    "Different nameservers between DNS and RDAP may reflect propagation delay, delegation updates, or registry caching; this is not proof of malicious activity."
  ];

  if (!dns && !rdap) {
    return {
      check: "nameservers_dns_vs_rdap",
      status: VERIFICATION_STATUS.UNAVAILABLE,
      sources: ["dns", "rdap"],
      sources_independent: null,
    independence_note: "DNS delegation and RDAP share registry/registrar authority and are not fully independent.",
      dns_nameservers: [],
      rdap_nameservers: [],
      only_in_dns: [],
      only_in_rdap: [],
      shared: [],
      evidence_refs: evidenceRefs,
      caveats
    };
  }
  if (!dns || !rdap) {
    return {
      check: "nameservers_dns_vs_rdap",
      status: VERIFICATION_STATUS.INSUFFICIENT_DATA,
      sources: ["dns", "rdap"],
      sources_independent: null,
    independence_note: "DNS delegation and RDAP share registry/registrar authority and are not fully independent.",
      dns_nameservers: dns ? extractDnsNameservers(dns).values : [],
      rdap_nameservers: rdap ? normalizeNameserverList(rdap.nameservers) : [],
      only_in_dns: [],
      only_in_rdap: [],
      shared: [],
      evidence_refs: evidenceRefs,
      caveats: [...caveats, !dns ? "DNS observation is missing." : "RDAP observation is missing."]
    };
  }

  const dnsNs = extractDnsNameservers(dns);
  const rawDnsNs = Array.isArray((Array.isArray(dns?.recordSets) ? dns.recordSets.find((s) => String(s?.type || "").toUpperCase() === "NS")?.records : []))
    ? dns.recordSets.find((s) => String(s?.type || "").toUpperCase() === "NS").records.map((r) => String(r?.data ?? "").trim()).filter(Boolean)
    : [];
  const rawRdapNs = Array.isArray(rdap?.nameservers)
    ? rdap.nameservers.map((v) => String(v ?? "").trim()).filter(Boolean)
    : [];
  const invalidDnsNs = rawDnsNs.filter((v) => normalizeDnsName(v) === null);
  const invalidRdapNs = rawRdapNs.filter((v) => normalizeDnsName(v) === null);
  const rdapNs = normalizeNameserverList(rdap.nameservers);

  if (!paginationComplete) {
    return {
      check: "nameservers_dns_vs_rdap",
      status: VERIFICATION_STATUS.INCOMPLETE,
      sources: ["dns", "rdap"],
      sources_independent: null,
    independence_note: "DNS delegation and RDAP share registry/registrar authority and are not fully independent.",
      dns_nameservers: dnsNs.values,
      rdap_nameservers: rdapNs,
      only_in_dns: [],
      only_in_rdap: [],
      shared: [],
      evidence_refs: evidenceRefs,
      caveats: [...caveats, "Collection pagination was incomplete; empty or missing nameservers cannot be treated as deleted."]
    };
  }

  if (!dnsNs.present || dnsNs.values.length === 0 || rdapNs.length === 0) {
    return {
      check: "nameservers_dns_vs_rdap",
      status: VERIFICATION_STATUS.INSUFFICIENT_DATA,
      sources: ["dns", "rdap"],
      sources_independent: null,
    independence_note: "DNS delegation and RDAP share registry/registrar authority and are not fully independent.",
      dns_nameservers: dnsNs.values,
      rdap_nameservers: rdapNs,
      only_in_dns: [],
      only_in_rdap: [],
      shared: [],
      evidence_refs: evidenceRefs,
      caveats: [...caveats, "At least one source returned no nameserver records."]
    };
  }

  if (invalidDnsNs.length > 0 || invalidRdapNs.length > 0) {
    return {
      check: "nameservers_dns_vs_rdap",
      status: VERIFICATION_STATUS.INCOMPLETE,
      sources: ["dns", "rdap"],
      sources_independent: null,
      independence_note: "DNS delegation and RDAP share registry/registrar authority and are not fully independent.",
      dns_nameservers: dnsNs.values,
      rdap_nameservers: rdapNs,
      raw_dns_nameservers: rawDnsNs,
      raw_rdap_nameservers: rawRdapNs,
      invalid_dns_nameservers: invalidDnsNs,
      invalid_rdap_nameservers: invalidRdapNs,
      only_in_dns: [],
      only_in_rdap: [],
      shared: [],
      evidence_refs: evidenceRefs,
      caveats: [
        ...caveats,
        "Malformed nameserver values were detected and excluded from normalized comparison; they are preserved in raw/invalid fields for audit. Comparison is incomplete."
      ]
    };
  }

  const dnsSet = new Set(dnsNs.values);
  const rdapSet = new Set(rdapNs);
  const shared = dnsNs.values.filter((ns) => rdapSet.has(ns));
  const onlyInDns = dnsNs.values.filter((ns) => !rdapSet.has(ns));
  const onlyInRdap = rdapNs.filter((ns) => !dnsSet.has(ns));

  let status = VERIFICATION_STATUS.MATCH;
  if (onlyInDns.length > 0 || onlyInRdap.length > 0) {
    status = shared.length > 0 ? VERIFICATION_STATUS.PARTIAL_MATCH : VERIFICATION_STATUS.MISMATCH;
  }

  return {
    check: "nameservers_dns_vs_rdap",
    status,
    sources: ["dns", "rdap"],
    sources_independent: null,
    independence_note: "DNS delegation and RDAP share registry/registrar authority and are not fully independent.",
    dns_nameservers: dnsNs.values,
    rdap_nameservers: rdapNs,
    raw_dns_nameservers: rawDnsNs,
    raw_rdap_nameservers: rawRdapNs,
    invalid_dns_nameservers: invalidDnsNs,
    invalid_rdap_nameservers: invalidRdapNs,
    only_in_dns: onlyInDns,
    only_in_rdap: onlyInRdap,
    shared,
    evidence_refs: evidenceRefs,
    caveats
  };
}

export function compareDnssec(dns, rdap, options = {}) {
  const evidenceRefs = Array.isArray(options.evidenceRefs) ? options.evidenceRefs : [];
  const caveats = [
    "DNS dnssecValidated (resolver validation of a specific answer) and RDAP dnssec (registry delegation-signed flag) measure different layers and are not directly equivalent.",
    "DNS and RDAP share registry/registrar delegation authority and are not assumed to be fully independent."
  ];
  const dnsNs = dns ? extractDnsNameservers(dns) : { dnssecValidated: null };
  const dnsFlag = dnsNs.dnssecValidated;
  const rdapFlag = typeof rdap?.dnssec === "boolean" ? rdap.dnssec : null;

  if (dnsFlag === null && rdapFlag === null) {
    return {
      check: "dnssec_dns_vs_rdap",
      status: VERIFICATION_STATUS.UNAVAILABLE,
      sources: ["dns", "rdap"],
      sources_independent: null,
      independence_note: "DNS delegation and RDAP share registry/registrar authority and are not fully independent.",
      dns_dnssec_validated: null,
      rdap_dnssec_signed: null,
      evidence_refs: evidenceRefs,
      caveats
    };
  }
  return {
    check: "dnssec_dns_vs_rdap",
    status: VERIFICATION_STATUS.INSUFFICIENT_DATA,
    sources: ["dns", "rdap"],
    sources_independent: null,
    independence_note: "DNS delegation and RDAP share registry/registrar authority and are not fully independent.",
    dns_dnssec_validated: dnsFlag,
    rdap_dnssec_signed: rdapFlag,
    dns_establishes: dnsFlag === null ? null : "Whether the resolver validated the DNS response signature (AD flag).",
    rdap_establishes: rdapFlag === null ? null : "Whether the registry RDAP record indicates delegation signing.",
    evidence_refs: evidenceRefs,
    caveats
  };
}

export function compareDomaToRdap(doma, rdap, options = {}) {
  const evidenceRefs = Array.isArray(options.evidenceRefs) ? options.evidenceRefs : [];
  const caveats = [
    "Doma and RDAP are not assumed to be independent sources.",
    "A Doma token holder change is not proof of legal domain ownership transfer.",
    "No Doma MCP schema is invented here; external Doma contract fixtures are required for deeper field-level verification."
  ];

  if (!doma) {
    return {
      check: "doma_vs_rdap",
      status: VERIFICATION_STATUS.UNAVAILABLE,
      sources: ["doma", "rdap"],
      sources_independent: false,
      reason: "No verified Doma observation payload was supplied. CrytoEdge does not fabricate Doma records.",
      evidence_refs: evidenceRefs,
      caveats
    };
  }

  if (!rdap) {
    return {
      check: "doma_vs_rdap",
      status: VERIFICATION_STATUS.INSUFFICIENT_DATA,
      sources: ["doma", "rdap"],
      sources_independent: false,
      reason: "RDAP observation is unavailable for cross-checking against the supplied Doma observation.",
      evidence_refs: evidenceRefs,
      caveats
    };
  }

  return {
    check: "doma_vs_rdap",
    status: VERIFICATION_STATUS.INSUFFICIENT_DATA,
    sources: ["doma", "rdap"],
    sources_independent: false,
    reason: "Doma observation schema verification is blocked pending verifiable Doma MCP tool contracts/response fixtures.",
    evidence_refs: evidenceRefs,
    caveats
  };
}

export function verifyDomain(input = {}) {
  const domain = normalizeDomain(input.domain);
  const dns = input.dns || null;
  const rdap = input.rdap || null;
  const securityAudit = input.securityAudit || null;
  const doma = input.doma || null;
  const paginationComplete = input.paginationComplete !== false;
  const maxSkewSeconds = validateMaxSkewSeconds(input.maxSkewSeconds);
  const evidenceRefs = sanitizeEvidenceRefs(input.evidenceRefs);

  const temporalAlignment = checkTemporalAlignment(
    input.dnsObservedAt || dns?.queriedAt || null,
    input.rdapObservedAt || rdap?.queriedAt || null,
    maxSkewSeconds
  );

  const checks = [
    compareDnsAndRdapNameservers(dns, rdap, { paginationComplete, evidenceRefs }),
    compareDnssec(dns, rdap, { evidenceRefs }),
    compareDomaToRdap(doma, rdap, { evidenceRefs })
  ];

  const coreStatuses = checks
    .filter((c) => c.check !== "doma_vs_rdap")
    .map((c) => c.status);

  let overallStatus;
  if (!paginationComplete) {
    overallStatus = VERIFICATION_STATUS.INCOMPLETE;
  } else if (coreStatuses.includes(VERIFICATION_STATUS.MISMATCH)) {
    overallStatus = VERIFICATION_STATUS.MISMATCH;
  } else if (coreStatuses.includes(VERIFICATION_STATUS.PARTIAL_MATCH)) {
    overallStatus = VERIFICATION_STATUS.PARTIAL_MATCH;
  } else if (coreStatuses.every((s) => s === VERIFICATION_STATUS.UNAVAILABLE)) {
    overallStatus = VERIFICATION_STATUS.UNAVAILABLE;
  } else if (temporalAlignment.status === VERIFICATION_STATUS.INCOMPLETE) {
    overallStatus = VERIFICATION_STATUS.INCOMPLETE;
  } else if (temporalAlignment.status === VERIFICATION_STATUS.INSUFFICIENT_DATA) {
    overallStatus = VERIFICATION_STATUS.INSUFFICIENT_DATA;
  } else if (coreStatuses.includes(VERIFICATION_STATUS.INCOMPLETE)) {
    overallStatus = VERIFICATION_STATUS.INCOMPLETE;
  } else if (coreStatuses.includes(VERIFICATION_STATUS.INSUFFICIENT_DATA) || coreStatuses.includes(VERIFICATION_STATUS.UNAVAILABLE)) {
    overallStatus = VERIFICATION_STATUS.INSUFFICIENT_DATA;
  } else if (coreStatuses.every((s) => s === VERIFICATION_STATUS.MATCH)) {
    overallStatus = VERIFICATION_STATUS.MATCH;
  } else {
    overallStatus = VERIFICATION_STATUS.INSUFFICIENT_DATA;
  }

  return {
    domain,
    overall_status: overallStatus,
    pagination_complete: paginationComplete,
    temporal_alignment: temporalAlignment,
    sources_available: {
      dns: Boolean(dns),
      rdap: Boolean(rdap),
      dns_security: Boolean(securityAudit),
      doma: Boolean(doma)
    },
    checks,
    evidence_refs: evidenceRefs,
    caveats: [
      "Verification compares normalized public observations only and is not legal ownership advice.",
      "Doma and RDAP are not assumed to be independent sources.",
      "Different nameservers are not proof of malicious activity.",
      "Token holder changes are not proof of legal ownership transfer."
    ]
  };
}
