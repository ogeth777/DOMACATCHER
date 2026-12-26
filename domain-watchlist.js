import { auditDomainDnsSecurity, getDomainSnapshot, DNS_RECORD_TYPES } from './domain-intelligence.js';

const DEFAULT_RECORD_TYPES = ['A', 'AAAA', 'MX', 'NS', 'TXT'];
const MAX_WATCHLIST_DOMAINS = 5;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sortedStrings(values) {
  return (Array.isArray(values) ? values : []).map((value) => String(value)).sort();
}

function comparableSnapshot(snapshot) {
  const dns = snapshot?.dns || {};
  const rdap = snapshot?.rdap || {};
  const recordSets = (Array.isArray(dns.recordSets) ? dns.recordSets : []).map((set) => ({
    type: String(set.type || ''),
    status: String(set.status || ''),
    statusCode: Number.isFinite(set.statusCode) ? set.statusCode : null,
    dnssecValidated: typeof set.dnssecValidated === 'boolean' ? set.dnssecValidated : null,
    records: (Array.isArray(set.records) ? set.records : [])
      .map((record) => String(record?.data ?? ''))
      .sort()
  })).sort((a, b) => a.type.localeCompare(b.type));

  const events = (Array.isArray(rdap.events) ? rdap.events : [])
    .filter((event) => String(event?.action || '').toLowerCase() !== 'last update of rdap database')
    .map((event) => ({
      action: String(event.action || ''),
      date: String(event.date || '')
    }))
    .sort((a, b) => (a.action + a.date).localeCompare(b.action + b.date));

  const result = {
    dns: { recordSets },
    rdap: {
      found: typeof rdap.found === 'boolean' ? rdap.found : null,
      registeredName: typeof rdap.registeredName === 'string' ? rdap.registeredName : null,
      statuses: sortedStrings(rdap.statuses),
      events,
      nameservers: sortedStrings(rdap.nameservers),
      dnssec: typeof rdap.dnssec === 'boolean' ? rdap.dnssec : null
    }
  };

  if (snapshot?.securityAudit && typeof snapshot.securityAudit === 'object') {
    const audit = snapshot.securityAudit;
    result.securityAudit = {
      findings: (Array.isArray(audit.findings) ? audit.findings : []).map((finding) => ({
        id: String(finding.id || ''),
        severity: String(finding.severity || ''),
        title: String(finding.title || ''),
        detail: String(finding.detail || '')
      })).sort((a, b) => a.id.localeCompare(b.id)),
      summary: audit.summary && typeof audit.summary === 'object'
        ? {
            pass: Number(audit.summary.pass) || 0,
            warning: Number(audit.summary.warning) || 0,
            info: Number(audit.summary.info) || 0,
            unknown: Number(audit.summary.unknown) || 0
          }
        : null
    };
  }

  return result;
}

function categoryChange(area, previous, current) {
  if (JSON.stringify(previous) === JSON.stringify(current)) return null;
  return { area, previous: previous ?? null, current: current ?? null };
}

export function compareDomainSnapshots(previous, current) {
  const changes = [];
  const dnsChange = categoryChange('dns_records', previous?.dns, current?.dns);
  if (dnsChange) changes.push(dnsChange);

  for (const [area, key] of [
    ['rdap_registration', 'found'],
    ['rdap_registered_name', 'registeredName'],
    ['rdap_statuses', 'statuses'],
    ['rdap_events', 'events'],
    ['nameservers', 'nameservers'],
    ['dnssec', 'dnssec']
  ]) {
    const change = categoryChange(area, previous?.rdap?.[key], current?.rdap?.[key]);
    if (change) changes.push(change);
  }

  if (current?.securityAudit && previous?.securityAudit) {
    const auditChange = categoryChange('dns_security_findings', previous.securityAudit, current.securityAudit);
    if (auditChange) changes.push(auditChange);
  }

  return changes;
}

function baselineDomainKey(value) {
  return String(value || '').trim().toLowerCase().replace(/\.$/, '');
}

function assertComparableSnapshot(snapshot, domain) {
  if (!isPlainObject(snapshot) || !isPlainObject(snapshot.dns) ||
      !Array.isArray(snapshot.dns.recordSets) || !isPlainObject(snapshot.rdap)) {
    throw new TypeError('Invalid baseline snapshot for ' + domain + ': expected DNS record sets and RDAP evidence.');
  }

  for (const set of snapshot.dns.recordSets) {
    if (!isPlainObject(set) || !DNS_RECORD_TYPES.includes(set.type) ||
        typeof set.status !== 'string' ||
        !(set.statusCode === null || Number.isInteger(set.statusCode)) ||
        !(set.dnssecValidated === null || typeof set.dnssecValidated === 'boolean') ||
        !Array.isArray(set.records) || set.records.some((record) => typeof record !== 'string')) {
      throw new TypeError('Invalid DNS record set in baseline for ' + domain + '.');
    }
  }

  const rdap = snapshot.rdap;
  if (!(rdap.found === null || typeof rdap.found === 'boolean') ||
      !(rdap.registeredName === null || typeof rdap.registeredName === 'string') ||
      !Array.isArray(rdap.statuses) || rdap.statuses.some((value) => typeof value !== 'string') ||
      !Array.isArray(rdap.events) || rdap.events.some((event) =>
        !isPlainObject(event) || typeof event.action !== 'string' || typeof event.date !== 'string') ||
      !Array.isArray(rdap.nameservers) || rdap.nameservers.some((value) => typeof value !== 'string') ||
      !(rdap.dnssec === null || typeof rdap.dnssec === 'boolean')) {
    throw new TypeError('Invalid RDAP evidence in baseline for ' + domain + '.');
  }

  if (snapshot.securityAudit !== undefined) {
    const audit = snapshot.securityAudit;
    if (!isPlainObject(audit) || !Array.isArray(audit.findings) ||
        audit.findings.some((finding) =>
          !isPlainObject(finding) || ['id', 'severity', 'title', 'detail'].some((key) => typeof finding[key] !== 'string'))) {
      throw new TypeError('Invalid DNS security findings in baseline for ' + domain + '.');
    }
    if (audit.summary !== null && audit.summary !== undefined &&
        (!isPlainObject(audit.summary) || ['pass', 'warning', 'info', 'unknown'].some((key) =>
          !Number.isFinite(audit.summary[key])))) {
      throw new TypeError('Invalid DNS security summary in baseline for ' + domain + '.');
    }
  }
}

function normalizeRequestedDomains(domains) {
  if (!Array.isArray(domains) || domains.length < 1 || domains.length > MAX_WATCHLIST_DOMAINS) {
    throw new TypeError('Provide between 1 and 5 domain names.');
  }

  const unique = new Map();
  for (const value of domains) {
    if (typeof value !== 'string' || !value.trim()) {
      throw new TypeError('Every domain entry must be a non-empty hostname.');
    }
    const displayValue = value.trim();
    const key = baselineDomainKey(displayValue);
    if (!key) throw new TypeError('Every domain entry must be a non-empty hostname.');
    if (!unique.has(key)) unique.set(key, displayValue);
  }
  return [...unique.entries()].map(([key, domain]) => ({ key, domain }));
}

function validateBaseline(baseline) {
  if (baseline === undefined) return new Map();
  if (!Array.isArray(baseline) || baseline.length > MAX_WATCHLIST_DOMAINS) {
    throw new TypeError('Baseline must be an array containing no more than 5 domain snapshots.');
  }

  const result = new Map();
  for (const entry of baseline) {
    if (!isPlainObject(entry) || typeof entry.domain !== 'string' ||
        !entry.domain.trim() || entry.domain.trim().length > 253) {
      throw new TypeError('Every baseline entry must include a valid domain name.');
    }
    const key = baselineDomainKey(entry.domain);
    if (result.has(key)) throw new TypeError('Baseline contains duplicate domain entries for ' + key + '.');
    assertComparableSnapshot(entry.snapshot, key);
    result.set(key, entry.snapshot);
  }
  return result;
}

/**
 * Stateless domain monitoring for repeat visits.
 * The caller stores baselineForNextRun and supplies it to the next call;
 * the service does not retain private watchlists or run background polling.
 */
export async function monitorDomainChanges({
  domains,
  baseline,
  recordTypes = DEFAULT_RECORD_TYPES,
  includeSecurityAudit = false
}) {
  const requestedDomains = normalizeRequestedDomains(domains);
  const baselineByDomain = validateBaseline(baseline);

  if (!Array.isArray(recordTypes) || recordTypes.length < 1 || recordTypes.length > 5 ||
      recordTypes.some((type) => !DNS_RECORD_TYPES.includes(type)) ||
      new Set(recordTypes).size !== recordTypes.length) {
    throw new TypeError('Choose between one and five unique supported DNS record types.');
  }
  if (typeof includeSecurityAudit !== 'boolean') {
    throw new TypeError('includeSecurityAudit must be a boolean.');
  }

  const results = await Promise.all(requestedDomains.map(async ({ key, domain }) => {
    const previous = baselineByDomain.get(key) || null;

    try {
      const currentSnapshot = await getDomainSnapshot(domain, recordTypes);
      if (includeSecurityAudit) {
        currentSnapshot.securityAudit = await auditDomainDnsSecurity(currentSnapshot.domain);
      }

      const comparable = comparableSnapshot(currentSnapshot);
      const changes = previous ? compareDomainSnapshots(previous, comparable) : [];
      const changeStatus = !previous
        ? 'baseline_created'
        : changes.length
          ? 'changed'
          : 'unchanged';

      return {
        domain: currentSnapshot.domain,
        status: 'checked',
        changeStatus,
        changeCount: changes.length,
        changes,
        checkedAt: currentSnapshot.queriedAt,
        currentSnapshot,
        nextBaseline: { domain: currentSnapshot.domain, snapshot: comparable }
      };
    } catch (error) {
      return {
        domain,
        status: 'error',
        changeStatus: 'not_compared',
        error: String(error?.message || 'Domain monitoring failed'),
        nextBaseline: previous ? { domain, snapshot: previous } : null
      };
    }
  }));

  const baselineForNextRun = results
    .map((result) => result.nextBaseline)
    .filter(Boolean);

  return {
    checkedAt: new Date().toISOString(),
    mode: 'stateless_repeat_monitoring',
    domainsRequested: requestedDomains.length,
    domainsChecked: results.filter((result) => result.status === 'checked').length,
    domainsWithChanges: results.filter((result) => result.changeStatus === 'changed').length,
    domainsWithErrors: results.filter((result) => result.status === 'error').length,
    recordTypes: [...recordTypes],
    securityAuditIncluded: includeSecurityAudit,
    results: results.map(({ nextBaseline, ...result }) => result),
    baselineForNextRun,
    baselineInstructions: 'Store baselineForNextRun in the calling agent and pass it as baseline on the next visit. This service does not retain watchlists or run background checks.',
    limitations: [
      'DNS results are observations from the configured public resolver and may reflect caching or propagation delays.',
      'RDAP registration metadata does not prove legal ownership or domain availability.',
      'DNS record comparison ignores TTL and retrieval timestamps to reduce false change alerts.',
      'Security findings are compared only when includeSecurityAudit is true for the current and previous snapshots.',
      'This is read-only monitoring, not a penetration test or website safety guarantee.'
    ]
  };
}
