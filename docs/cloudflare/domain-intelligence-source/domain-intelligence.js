import { domainToASCII } from 'node:url';

const DNS_RESOLVER = 'https://cloudflare-dns.com/dns-query';
const RDAP_BOOTSTRAP = 'https://data.iana.org/rdap/dns.json';
export const DNS_RECORD_TYPES = Object.freeze(['A', 'AAAA', 'CAA', 'CNAME', 'MX', 'NS', 'SOA', 'SRV', 'TXT', 'HTTPS', 'SVCB']);

class DomainInputError extends TypeError {}

function normalizeDomain(input) {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw || raw.length > 253 || /[\s/@?#\\:]/.test(raw) || raw.includes('://')) {
    throw new DomainInputError('Provide a hostname only, such as example.com. Do not include a URL, path, port or credentials.');
  }
  const ascii = domainToASCII(raw.replace(/\.$/, '')).toLowerCase();
  if (!ascii || ascii.length > 253 || !ascii.includes('.') || !/^[a-z0-9.-]+$/.test(ascii)) {
    throw new DomainInputError('The hostname is not a valid DNS domain name.');
  }
  const labels = ascii.split('.');
  if (labels.some((label) => !label || label.length > 63 || label.startsWith('-') || label.endsWith('-'))) {
    throw new DomainInputError('The hostname contains an invalid DNS label.');
  }
  if (!/[a-z]/.test(labels.at(-1))) {
    throw new DomainInputError('Provide a domain name with an alphabetic or internationalized top-level domain.');
  }
  return ascii;
}

function timeoutSignal() {
  return typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(8000) : undefined;
}

async function fetchJson(url, accept) {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: accept },
    signal: timeoutSignal()
  });
  if (!response.ok) throw new Error('Upstream lookup returned HTTP ' + response.status + '.');
  return response.json();
}

function dnsStatusName(code) {
  return ({ 0: 'NOERROR', 1: 'FORMERR', 2: 'SERVFAIL', 3: 'NXDOMAIN', 4: 'NOTIMP', 5: 'REFUSED' })[code] || 'OTHER';
}

function normalizeRecordTypes(input) {
  const values = input === undefined || input === null ? ['A', 'AAAA', 'MX', 'NS', 'TXT'] : input;
  if (!Array.isArray(values) || values.length < 1 || values.length > 5) {
    throw new DomainInputError('Choose between one and five DNS record types.');
  }
  const types = [...new Set(values.map((value) => String(value).toUpperCase()))];
  if (types.length !== values.length || types.some((type) => !DNS_RECORD_TYPES.includes(type))) {
    throw new DomainInputError('Unsupported or duplicate DNS record type. Supported types: ' + DNS_RECORD_TYPES.join(', ') + '.');
  }
  return types;
}

async function queryPublicDns(name, type) {
  const url = new URL(DNS_RESOLVER);
  url.searchParams.set('name', name);
  url.searchParams.set('type', type);
  const payload = await fetchJson(url, 'application/dns-json');
  const statusCode = Number.isInteger(payload.Status) ? payload.Status : null;
  return {
    queryName: name,
    type,
    statusCode,
    status: statusCode === null ? 'UNKNOWN' : dnsStatusName(statusCode),
    dnssecValidated: payload.AD === true,
    records: Array.isArray(payload.Answer) ? payload.Answer.map((record) => ({
      name: String(record.name || '').replace(/\.$/, ''),
      ttl: Number.isFinite(record.TTL) ? record.TTL : null,
      data: String(record.data || '')
    })) : []
  };
}

export async function lookupDomainDns(input, recordTypes) {
  const domain = normalizeDomain(input);
  const types = normalizeRecordTypes(recordTypes);
  const recordSets = await Promise.all(types.map((type) => queryPublicDns(domain, type)));
  return {
    domain,
    queriedAt: new Date().toISOString(),
    resolver: DNS_RESOLVER,
    recordSets,
    notes: [
      'DNS answers are resolver observations and may reflect caching, resolver location and delegation state.',
      'An empty answer is not proof that a domain is available or unregistered.',
      'DNS records do not establish legal ownership or prove that a website is safe.'
    ]
  };
}

let cachedBootstrap;
let cachedBootstrapExpiresAt = 0;

async function getRdapBootstrap() {
  if (cachedBootstrap && Date.now() < cachedBootstrapExpiresAt) return cachedBootstrap;
  const bootstrap = await fetchJson(RDAP_BOOTSTRAP, 'application/json');
  if (!Array.isArray(bootstrap.services)) throw new Error('The IANA RDAP bootstrap response was invalid.');
  cachedBootstrap = bootstrap;
  cachedBootstrapExpiresAt = Date.now() + 60 * 60 * 1000;
  return bootstrap;
}

function rdapBaseForDomain(bootstrap, domain) {
  const tld = domain.split('.').at(-1);
  const service = bootstrap.services.find((entry) =>
    Array.isArray(entry) && Array.isArray(entry[0]) && Array.isArray(entry[1]) &&
    entry[0].some((value) => String(value).toLowerCase() === tld)
  );
  const base = service?.[1]?.find((value) => typeof value === 'string' && value.startsWith('https://'));
  return base ? base.replace(/\/+$/, '') + '/' : null;
}

function safeRdapEvents(events) {
  if (!Array.isArray(events)) return [];
  const allowed = new Set(['registration', 'expiration', 'last changed', 'last update of rdap database']);
  return events.filter((event) => allowed.has(String(event.eventAction || '').toLowerCase())).map((event) => ({
    action: String(event.eventAction || '').toLowerCase(),
    date: typeof event.eventDate === 'string' ? event.eventDate : null
  }));
}

function rdapUnavailable(domain, reason, details = {}) {
  return {
    domain,
    found: false,
    queriedAt: new Date().toISOString(),
    ...(details.rdapServer ? { rdapServer: details.rdapServer } : {}),
    ...(details.source ? { source: details.source } : {}),
    reason
  };
}

function describeRdapLookupFailure(error, stage) {
  const message = error instanceof Error ? error.message : String(error || '');
  const name = error && typeof error === 'object' ? String(error.name || '') : '';
  const httpStatus = message.match(/HTTP (\d{3})/)?.[1];
  const timedOut = name === 'TimeoutError' || name === 'AbortError' || /timed out|timeout|abort/i.test(message);
  if (stage === 'bootstrap') {
    if (message.includes('bootstrap response was invalid')) {
      return 'RDAP lookup unavailable: the IANA RDAP bootstrap response was invalid.';
    }
    if (httpStatus) {
      return 'RDAP lookup unavailable: the IANA RDAP bootstrap lookup failed with HTTP ' + httpStatus + '.';
    }
    if (timedOut) {
      return 'RDAP lookup unavailable: the IANA RDAP bootstrap lookup timed out.';
    }
    return 'RDAP lookup unavailable: the IANA RDAP bootstrap lookup could not be completed because the bootstrap service was unreachable.';
  }
  if (timedOut) {
    return 'RDAP lookup unavailable: the authoritative RDAP lookup timed out before the registry responded.';
  }
  return 'RDAP lookup unavailable: the authoritative RDAP lookup could not be completed because the registry service was unreachable.';
}

export async function lookupDomainRdap(input) {
  const domain = normalizeDomain(input);
  let stage = 'bootstrap';
  let base = null;
  let sourceUrl = RDAP_BOOTSTRAP;
  try {
    const bootstrap = await getRdapBootstrap();
    base = rdapBaseForDomain(bootstrap, domain);
    if (!base) {
      return {
        domain,
        found: false,
        queriedAt: new Date().toISOString(),
        source: RDAP_BOOTSTRAP,
        reason: 'IANA has no RDAP service listed for this top-level domain.'
      };
    }
    stage = 'rdap';
    sourceUrl = base + 'domain/' + encodeURIComponent(domain);
    const response = await fetch(sourceUrl, {
      headers: { Accept: 'application/rdap+json, application/json' },
      signal: timeoutSignal()
    });
    if (response.status === 404) {
      return {
        domain,
        found: false,
        queriedAt: new Date().toISOString(),
        rdapServer: base,
        source: sourceUrl,
        reason: 'The RDAP service returned no registration record for this domain. This alone is not a definitive availability check.'
      };
    }
    if (!response.ok) {
      return rdapUnavailable(domain, 'RDAP lookup unavailable: the authoritative RDAP service returned HTTP ' + response.status + '.', {
        rdapServer: base,
        source: sourceUrl
      });
    }
    let data;
    try {
      data = await response.json();
    } catch {
      return rdapUnavailable(domain, 'RDAP lookup unavailable: the authoritative RDAP service returned an invalid JSON response.', {
        rdapServer: base,
        source: sourceUrl
      });
    }
    return {
      domain,
      found: true,
      queriedAt: new Date().toISOString(),
      rdapServer: base,
      source: sourceUrl,
      handle: typeof data.handle === 'string' ? data.handle : null,
      registeredName: typeof data.ldhName === 'string' ? data.ldhName : domain,
      statuses: Array.isArray(data.status) ? data.status.map(String) : [],
      events: safeRdapEvents(data.events),
      nameservers: Array.isArray(data.nameservers)
        ? data.nameservers.map((server) => String(server.ldhName || server.unicodeName || '')).filter(Boolean)
        : [],
      dnssec: typeof data.secureDNS?.delegationSigned === 'boolean' ? data.secureDNS.delegationSigned : null,
      notices: Array.isArray(data.notices) ? data.notices.slice(0, 5).map((notice) => ({
        title: typeof notice.title === 'string' ? notice.title : '',
        description: Array.isArray(notice.description) ? notice.description.map(String).slice(0, 3) : []
      })) : [],
      privacy: 'Registrant contact details are intentionally omitted from this public response.'
    };
  } catch (error) {
    if (error instanceof DomainInputError) throw error;
    return rdapUnavailable(domain, describeRdapLookupFailure(error, stage), {
      rdapServer: base || undefined,
      source: sourceUrl
    });
  }
}

export async function getDomainSnapshot(input, recordTypes) {
  const domain = normalizeDomain(input);
  const [dns, rdap] = await Promise.all([
    lookupDomainDns(domain, recordTypes),
    lookupDomainRdap(domain)
  ]);
  return {
    domain,
    queriedAt: new Date().toISOString(),
    dns,
    rdap,
    disclaimer: 'A DNS/RDAP snapshot is technical reference data, not proof of legal ownership, domain availability, trademark clearance, or website safety. Verify material decisions against the authoritative registry and current DNS delegation.'
  };
}

function sanitizeDnsText(value) {
  return String(value || '').replace(/mailto:[^,;\s"]+/gi, 'mailto:[redacted]');
}

export async function auditDomainDnsSecurity(input) {
  const domain = normalizeDomain(input);
  const checks = [
    ['mx', domain, 'MX'],
    ['txt', domain, 'TXT'],
    ['dmarc', '_dmarc.' + domain, 'TXT'],
    ['caa', domain, 'CAA'],
    ['ds', domain, 'DS'],
    ['mtaSts', '_mta-sts.' + domain, 'TXT'],
    ['tlsReporting', '_smtp._tls.' + domain, 'TXT']
  ];
  const entries = await Promise.all(checks.map(async ([key, name, type]) => [key, await queryPublicDns(name, type)]));
  const evidence = Object.fromEntries(entries);
  for (const item of Object.values(evidence)) {
    item.records = item.records.map((record) => ({ ...record, data: sanitizeDnsText(record.data) }));
  }
  const findings = [];
  const add = (id, severity, title, detail, refs) => findings.push({ id, severity, title, detail, evidence: refs });
  const mx = evidence.mx.records;
  const rootTxt = evidence.txt.records.map((record) => record.data);
  const spf = rootTxt.filter((value) => /^\s*"?v=spf1\b/i.test(value));
  const dmarc = evidence.dmarc.records.map((record) => record.data).filter((value) => /^\s*"?v=DMARC1\b/i.test(value));
  const caa = evidence.caa.records;
  const ds = evidence.ds.records;
  const mta = evidence.mtaSts.records.map((record) => record.data).filter((value) => /^\s*"?v=STSv1\b/i.test(value));
  const tlsRpt = evidence.tlsReporting.records.map((record) => record.data).filter((value) => /^\s*"?v=TLSRPTv1\b/i.test(value));

  const nullMxRecords = mx.filter((record) => /^0\s+\.\s*$/.test(String(record.data || '').trim()));
  const hasNullMx = nullMxRecords.length > 0;
  const publishesOnlyNullMx = mx.length === 1 && nullMxRecords.length === 1;
  const hasReceivingMx = mx.length > 0 && !publishesOnlyNullMx;

  if (publishesOnlyNullMx) {
    add('mx-records', 'info', 'Null MX published — domain does not accept email', 'The domain publishes MX 0 ., the RFC 7505 No Service MX. This explicitly states that the domain does not accept email; it is not a normal mail exchanger.', ['mx']);
  } else if (hasNullMx) {
    add('mx-records', 'warning', 'Null MX mixed with other MX answers', 'RFC 7505 requires a Null MX to be the only MX record. The resolver returned a Null MX alongside other MX answers; review the zone configuration.', ['mx']);
  } else if (!mx.length) {
    add('mx-records', 'info', 'No MX answer returned', 'The resolver returned no MX answer for the apex domain. This is not a problem for a domain that does not receive email.', ['mx']);
  } else {
    add('mx-records', 'pass', 'MX records found', 'The domain publishes ' + mx.length + ' ordinary MX answer record(s).', ['mx']);
  }

  if (spf.length === 0) {
    add('spf', hasReceivingMx ? 'warning' : 'info', 'No SPF record found', hasReceivingMx ? 'Ordinary MX records are present, but no TXT record beginning with v=spf1 was returned. Verify the intended email-sending configuration.' : publishesOnlyNullMx ? 'No SPF record was returned. Null MX says this domain does not accept inbound mail, but it does not prove that the domain never sends email; verify the intended outbound mail policy.' : 'No SPF record was returned. Verify whether this domain sends email before treating this as a configuration issue.', ['txt', 'mx']);
  } else if (spf.length > 1) {
    add('spf', 'warning', 'Multiple SPF records found', 'More than one SPF record was returned. A domain should publish a single SPF policy record; review the DNS configuration.', ['txt']);
  } else if (/(^|\s)\+all(?:\s|$)/i.test(spf[0])) {
    add('spf', 'warning', 'SPF uses +all', 'The SPF policy appears to authorize every sender. Review this policy with the domain mail administrator.', ['txt']);
  } else {
    add('spf', 'pass', 'One SPF record found', 'One SPF policy record was returned. This check does not evaluate every included mechanism or the complete SPF lookup limit.', ['txt']);
  }

  if (dmarc.length === 0) {
    add('dmarc', hasReceivingMx ? 'warning' : 'info', 'No DMARC record found', hasReceivingMx ? 'Ordinary MX records are present, but no DMARC TXT record was returned at _dmarc. Verify the intended domain email-authentication policy.' : publishesOnlyNullMx ? 'No DMARC record was returned. Null MX says this domain does not accept inbound mail, but it does not prove that the domain never sends email; verify the intended DMARC policy if outbound mail is used.' : 'No DMARC record was returned. Verify whether this domain uses email before treating this as a configuration issue.', ['dmarc', 'mx']);
  } else if (dmarc.length > 1) {
    add('dmarc', 'warning', 'Multiple DMARC records found', 'More than one DMARC policy record was returned. Verify the DNS configuration against the DMARC specification.', ['dmarc']);
  } else {
    const policy = dmarc[0].match(/(?:^|;)\s*p\s*=\s*(none|quarantine|reject)\b/i)?.[1]?.toLowerCase() || null;
    if (policy === 'none') {
      add('dmarc', 'info', 'DMARC monitoring policy', 'A DMARC record is present with p=none. It requests monitoring rather than quarantine or rejection.', ['dmarc']);
    } else if (policy === 'quarantine' || policy === 'reject') {
      add('dmarc', 'pass', 'DMARC enforcement policy published', 'A DMARC record is present with p=' + policy + '. This reports the published policy only; it does not test mail delivery or alignment.', ['dmarc']);
    } else {
      add('dmarc', 'unknown', 'DMARC policy needs review', 'A DMARC record was returned, but a recognized p= policy could not be extracted.', ['dmarc']);
    }
  }

  add('caa', caa.length ? 'pass' : 'info', caa.length ? 'CAA records found' : 'No CAA answer returned', caa.length ? 'The domain publishes ' + caa.length + ' CAA answer record(s), which can express which certificate authorities may issue certificates.' : 'No CAA record was returned. CAA is optional; the absence of a record does not by itself mean HTTPS is unsafe.', ['caa']);
  if (ds.length) {
    const validated = evidence.ds.dnssecValidated;
    add('dnssec', validated ? 'pass' : 'unknown', validated ? 'DS record returned with resolver validation indication' : 'DS record returned; validation not indicated', validated ? 'A DS answer was returned and the DNS-over-HTTPS resolver set the authenticated-data flag. This is resolver evidence, not an independent end-to-end DNSSEC test.' : 'A DS answer was returned, but this resolver response did not indicate authenticated data. Confirm the delegation chain with an independent DNSSEC validator.', ['ds']);
  } else {
    add('dnssec', 'info', 'No DS answer returned', 'No DS record was returned. The response alone does not establish whether the zone is intentionally unsigned or whether DNSSEC is configured correctly.', ['ds']);
  }
  add('mta-sts', mta.length ? 'pass' : 'info', mta.length ? 'MTA-STS TXT record found' : 'No MTA-STS TXT record returned', mta.length ? 'An MTA-STS discovery TXT record was returned. This check does not fetch or validate the HTTPS policy file.' : 'No MTA-STS discovery TXT record was returned. MTA-STS is optional.', ['mtaSts']);
  add('tls-reporting', tlsRpt.length ? 'pass' : 'info', tlsRpt.length ? 'SMTP TLS reporting TXT record found' : 'No SMTP TLS reporting TXT record returned', tlsRpt.length ? 'An SMTP TLS reporting TXT record was returned. Reporting delivery and mailbox ownership are not tested.' : 'No SMTP TLS reporting TXT record was returned. TLS reporting is optional.', ['tlsReporting']);

  return {
    domain,
    checkedAt: new Date().toISOString(),
    resolver: DNS_RESOLVER,
    checks: ['MX mail-routing records', 'SPF policy in apex TXT records', 'DMARC policy at _dmarc', 'CAA certificate-authority policy', 'DS delegation records and resolver AD indication', 'MTA-STS discovery TXT record', 'SMTP TLS reporting TXT record'],
    evidence,
    findings,
    summary: {
      pass: findings.filter((item) => item.severity === 'pass').length,
      warning: findings.filter((item) => item.severity === 'warning').length,
      info: findings.filter((item) => item.severity === 'info').length,
      unknown: findings.filter((item) => item.severity === 'unknown').length
    },
    limitations: [
      'This is a DNS evidence review, not a penetration test, vulnerability scan, mail-delivery test, certificate check or guarantee that a domain or website is safe.',
      'No DNS, registrar, mail-server or account settings are changed.',
      'SPF includes, DMARC policy inheritance, MTA-STS policy files, TLS report delivery and complete DNSSEC chains are not fully validated.',
      'TXT values containing mailto destinations are redacted in the returned evidence.'
    ],
    sources: [
      'https://www.rfc-editor.org/rfc/rfc7208',
      'https://www.rfc-editor.org/rfc/rfc7489',
      'https://www.rfc-editor.org/rfc/rfc8659',
      'https://www.rfc-editor.org/rfc/rfc8461',
      'https://www.rfc-editor.org/rfc/rfc8460',
      'https://www.rfc-editor.org/rfc/rfc4034'
    ]
  };
}

export function isDomainInputError(error) {
  return error instanceof DomainInputError;
}
