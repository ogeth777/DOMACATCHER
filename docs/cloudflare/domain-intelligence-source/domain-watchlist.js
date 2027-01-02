import { auditDomainDnsSecurity, getDomainSnapshot } from './domain-intelligence.js';

const DEFAULT_RECORD_TYPES = ['A', 'AAAA', 'MX', 'NS', 'TXT'];
const MAX_WATCHLIST_DOMAINS = 5;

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

function isTransientRdapFailure(rdap) {
  return rdap?.found === false &&
    typeof rdap.reason === 'string' &&
    rdap.reason.startsWith('RDAP lookup unavailable:');
}

function categoryChange(area, previous, current) {
  if (JSON.stringify(previous) === JSON.stringify(current)) return null;
  return { area, previous: previous ?? null, current: current ?? null };
}

export function compareDomainSnapshots(previous, current) {
  const changes = [];
  const dnsChange = categoryChange('dns_records', previous?.dns, current.dns);
  if (dnsChange) changes.push(dnsChange);

  for (const [area, key] of [
    ['rdap_registration', 'found'],
    ['rdap_statuses', 'statuses'],
    ['rdap_events', 'events'],
    ['nameservers', 'nameservers'],
    ['dnssec', 'dnssec']
  ]) {
    const change = categoryChange(area, previous?.rdap?.[key], current.rdap[key]);
    if (change) changes.push(change);
  }

  if (current.securityAudit) {
    const auditChange = categoryChange('dns_security_findings', previous?.securityAudit, current.securityAudit);
    if (auditChange) changes.push(auditChange);
  }

  return changes;
}

function baselineDomainKey(value) {
  return String(value || '').trim().toLowerCase().replace(/\.$/, '');
}

/**
 * Stateless domain monitoring for repeat visits.
 * The caller stores baselineForNextRun and supplies it to the next call;
 * the service does not retain private watchlists or run background polling.
 */
export async function monitorDomainChanges({
  domains,
  baseline = [],
  recordTypes = DEFAULT_RECORD_TYPES,
  includeSecurityAudit = false
}) {
  if (!Array.isArray(domains) || domains.length < 1 || domains.length > MAX_WATCHLIST_DOMAINS) {
    throw new TypeError('Provide between 1 and 5 domain names.');
  }

  const uniqueDomains = [...new Set(domains.map((domain) => String(domain).trim()).filter(Boolean))];
  if (!uniqueDomains.length || uniqueDomains.length > MAX_WATCHLIST_DOMAINS) {
    throw new TypeError('Provide between 1 and 5 unique domain names.');
  }

  const baselineByDomain = new Map(
    (Array.isArray(baseline) ? baseline : [])
      .filter((entry) => entry && typeof entry === 'object' && entry.snapshot && typeof entry.snapshot === 'object')
      .map((entry) => [baselineDomainKey(entry.domain), entry.snapshot])
  );

  const results = await Promise.all(uniqueDomains.map(async (inputDomain) => {
    const key = baselineDomainKey(inputDomain);
    const previous = baselineByDomain.get(key) || null;

    try {
      const currentSnapshot = await getDomainSnapshot(inputDomain, recordTypes);
      if (includeSecurityAudit) {
        currentSnapshot.securityAudit = await auditDomainDnsSecurity(currentSnapshot.domain);
      }

      const comparable = comparableSnapshot(currentSnapshot);
      // A transient RDAP failure (bootstrap/network/timeout/upstream HTTP) is
      // returned as an explicit partial snapshot so DNS evidence still flows,
      // but it must not overwrite the last known-good RDAP baseline or raise
      // false registration-drift alerts. Definitive RDAP results (found=false
      // for a 404 or no IANA service) still compare normally.
      if (previous?.rdap && isTransientRdapFailure(currentSnapshot.rdap)) {
        comparable.rdap = structuredClone(previous.rdap);
      }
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
        domain: inputDomain,
        status: 'error',
        changeStatus: 'not_compared',
        error: String(error?.message || 'Domain monitoring failed'),
        nextBaseline: previous ? { domain: inputDomain, snapshot: previous } : null
      };
    }
  }));

  const baselineForNextRun = results
    .map((result) => result.nextBaseline)
    .filter(Boolean);

  return {
    checkedAt: new Date().toISOString(),
    mode: 'stateless_repeat_monitoring',
    domainsRequested: uniqueDomains.length,
    domainsChecked: results.filter((result) => result.status === 'checked').length,
    domainsWithChanges: results.filter((result) => result.changeStatus === 'changed').length,
    domainsWithErrors: results.filter((result) => result.status === 'error').length,
    recordTypes,
    securityAuditIncluded: Boolean(includeSecurityAudit),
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
