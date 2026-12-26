import { domainToASCII } from 'node:url';
import { getDomainSnapshot } from './domain-intelligence.js';

export const DOMAIN_WATCHLIST_RECORD_TYPES = Object.freeze(['A', 'AAAA', 'MX', 'NS', 'TXT']);
export const DOMAIN_WATCHLIST_MAX_DOMAINS = 3;

const normalizeKey = (value) => {
  if (typeof value !== 'string') return '';
  return domainToASCII(value.trim().replace(/\.$/, '')).toLowerCase();
};

function sortedStrings(values) {
  return [...new Set((Array.isArray(values) ? values : []).map((value) => String(value)).filter(Boolean))].sort();
}

function sortedRecords(values) {
  return (Array.isArray(values) ? values : [])
    .map((record) => ({
      name: String(record?.name || ''),
      data: String(record?.data || '')
    }))
    .sort((a, b) => (a.name + '\u0000' + a.data).localeCompare(b.name + '\u0000' + b.data));
}

/**
 * Build a compact baseline that is stable across observations.
 * TTL and retrieval timestamps are intentionally excluded from comparisons:
 * they naturally change even when the underlying DNS configuration does not.
 */
export function buildDomainWatchSnapshot(snapshot) {
  const rdap = snapshot?.rdap || {};
  const dns = snapshot?.dns || {};
  const allowedEvents = new Set(['registration', 'expiration', 'last changed']);
  const events = (Array.isArray(rdap.events) ? rdap.events : [])
    .filter((event) => allowedEvents.has(String(event?.action || '').toLowerCase()))
    .map((event) => ({
      action: String(event.action || '').toLowerCase(),
      date: typeof event.date === 'string' ? event.date : null
    }))
    .sort((a, b) => a.action.localeCompare(b.action) || String(a.date || '').localeCompare(String(b.date || '')));

  const recordSets = (Array.isArray(dns.recordSets) ? dns.recordSets : [])
    .map((set) => ({
      type: String(set?.type || '').toUpperCase(),
      status: String(set?.status || 'UNKNOWN'),
      dnssecValidated: set?.dnssecValidated === true,
      records: sortedRecords(set?.records)
    }))
    .sort((a, b) => a.type.localeCompare(b.type));

  return {
    version: 1,
    domain: String(snapshot?.domain || ''),
    checkedAt: typeof snapshot?.queriedAt === 'string' ? snapshot.queriedAt : new Date().toISOString(),
    dns: {
      resolver: typeof dns.resolver === 'string' ? dns.resolver : null,
      recordSets
    },
    rdap: {
      found: rdap.found === true,
      registeredName: typeof rdap.registeredName === 'string' ? rdap.registeredName : null,
      statuses: sortedStrings(rdap.statuses),
      nameservers: sortedStrings(rdap.nameservers),
      dnssec: typeof rdap.dnssec === 'boolean' ? rdap.dnssec : null,
      events,
      source: typeof rdap.source === 'string' ? rdap.source : null,
      rdapServer: typeof rdap.rdapServer === 'string' ? rdap.rdapServer : null
    }
  };
}

function equalValue(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function compareDomainWatchSnapshots(previous, current) {
  const changes = [];
  const previousSets = new Map((previous?.dns?.recordSets || []).map((set) => [set.type, set]));
  const currentSets = new Map((current?.dns?.recordSets || []).map((set) => [set.type, set]));
  const types = [...new Set([...previousSets.keys(), ...currentSets.keys()])].sort();

  for (const type of types) {
    const before = previousSets.get(type) || null;
    const after = currentSets.get(type) || null;
    if (!equalValue(before?.status, after?.status) || !equalValue(before?.records, after?.records)) {
      changes.push({
        area: 'dns',
        field: type + ' records',
        before: before ? { status: before.status, records: before.records } : null,
        after: after ? { status: after.status, records: after.records } : null
      });
    }
    if (!equalValue(before?.dnssecValidated, after?.dnssecValidated)) {
      changes.push({
        area: 'dns',
        field: type + ' resolver validation indication',
        before: before?.dnssecValidated ?? null,
        after: after?.dnssecValidated ?? null
      });
    }
  }

  const rdapFields = [
    ['registration record', 'found'],
    ['registered name', 'registeredName'],
    ['registration statuses', 'statuses'],
    ['nameservers', 'nameservers'],
    ['DNSSEC delegation indication', 'dnssec'],
    ['registration lifecycle events', 'events']
  ];
  for (const [label, key] of rdapFields) {
    if (!equalValue(previous?.rdap?.[key], current?.rdap?.[key])) {
      changes.push({
        area: 'rdap',
        field: label,
        before: previous?.rdap?.[key] ?? null,
        after: current?.rdap?.[key] ?? null
      });
    }
  }
  return changes;
}

export async function monitorDomainChanges(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TypeError('Provide a JSON object with a domains array and an optional baseline array.');
  }
  if (!Array.isArray(payload.domains) || payload.domains.length < 1 || payload.domains.length > DOMAIN_WATCHLIST_MAX_DOMAINS) {
    throw new TypeError('Provide between one and three domains per check.');
  }
  const normalizedDomains = payload.domains.map(normalizeKey);
  if (normalizedDomains.some((domain) => !domain)) {
    throw new TypeError('Each domain must be a non-empty hostname.');
  }
  if (new Set(normalizedDomains).size !== normalizedDomains.length) {
    throw new TypeError('Each domain may appear only once in a check.');
  }
  const baseline = payload.baseline ?? [];
  if (!Array.isArray(baseline) || baseline.length > DOMAIN_WATCHLIST_MAX_DOMAINS) {
    throw new TypeError('Baseline must be an array containing no more than three previous snapshots.');
  }
  let baselineBytes;
  try { baselineBytes = JSON.stringify(baseline).length; }
  catch { throw new TypeError('Baseline must contain valid JSON data.'); }
  if (baselineBytes > 40000) {
    throw new TypeError('Baseline is too large. Keep only the baselineForNextRun returned by this service.');
  }

  const previousByDomain = new Map();
  for (const item of baseline) {
    const validStringList = (value) => Array.isArray(value) && value.every((entry) => typeof entry === 'string');
    const validNullableString = (value) => value === null || typeof value === 'string';
    const validDnsSets = Array.isArray(item?.dns?.recordSets) && item.dns.recordSets.every((set) =>
      set && typeof set === 'object' &&
      typeof set.type === 'string' &&
      typeof set.status === 'string' &&
      typeof set.dnssecValidated === 'boolean' &&
      Array.isArray(set.records) &&
      set.records.every((record) => record && typeof record.name === 'string' && typeof record.data === 'string')
    );
    const validEvents = Array.isArray(item?.rdap?.events) && item.rdap.events.every((event) =>
      event && typeof event.action === 'string' && validNullableString(event.date)
    );
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
        item.version !== 1 || !normalizeKey(item.domain) ||
        typeof item.checkedAt !== 'string' ||
        !item.dns || typeof item.dns !== 'object' ||
        !validNullableString(item.dns.resolver) || !validDnsSets ||
        !item.rdap || typeof item.rdap !== 'object' ||
        typeof item.rdap.found !== 'boolean' ||
        !validNullableString(item.rdap.registeredName) ||
        !validStringList(item.rdap.statuses) ||
        !validStringList(item.rdap.nameservers) ||
        !(item.rdap.dnssec === null || typeof item.rdap.dnssec === 'boolean') ||
        !validEvents ||
        !validNullableString(item.rdap.source) ||
        !validNullableString(item.rdap.rdapServer)) {
      throw new TypeError('Each baseline item must be a complete version 1 DNS/RDAP snapshot returned by this service.');
    }
    const key = normalizeKey(item.domain);
    if (previousByDomain.has(key)) {
      throw new TypeError('Baseline contains the same domain more than once: ' + key + '.');
    }
    previousByDomain.set(key, item);
  }

  const checkedAt = new Date().toISOString();
  const observations = await Promise.all(normalizedDomains.map(async (domain) => {
    try {
      const rawSnapshot = await getDomainSnapshot(domain, DOMAIN_WATCHLIST_RECORD_TYPES);
      const current = buildDomainWatchSnapshot(rawSnapshot);
      const previous = previousByDomain.get(domain);
      const changes = previous ? compareDomainWatchSnapshots(previous, current) : [];
      return {
        current,
        result: {
          domain: current.domain,
          status: !previous ? 'baseline_missing' : changes.length ? 'changed' : 'unchanged',
          previousCheckedAt: typeof previous?.checkedAt === 'string' ? previous.checkedAt : null,
          checkedAt: current.checkedAt,
          changeCount: changes.length,
          changes,
          sources: {
            dnsResolver: current.dns.resolver,
            rdap: current.rdap.source
          }
        }
      };
    } catch (error) {
      return {
        current: null,
        result: {
          domain,
          status: 'error',
          error: String(error?.message || 'Domain monitoring failed. Retry later.')
        }
      };
    }
  }));

  const results = observations.map((item) => item.result);
  const baselineForNextRun = observations
    .map((item) => item.current)
    .filter(Boolean);

  return {
    checkedAt,
    domainCount: normalizedDomains.length,
    results,
    baselineForNextRun,
    nextRun: 'Save baselineForNextRun in the calling agent. Pass it as baseline with the same domains on the next call. The service does not store watchlists or run background polling.',
    limits: {
      maxDomainsPerCheck: DOMAIN_WATCHLIST_MAX_DOMAINS,
      monitoredDnsTypes: DOMAIN_WATCHLIST_RECORD_TYPES,
      ignoredVolatileFields: ['DNS TTL', 'lookup timestamps', 'RDAP database refresh timestamp']
    },
    disclaimer: 'DNS/RDAP changes are observations, not proof of domain ownership, availability, website compromise or security. Verify important changes with the authoritative registry and DNS sources.'
  };
}
