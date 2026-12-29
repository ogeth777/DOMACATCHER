const ORIGIN = "https://www.crytoedge.xyz";
const COLLECTOR_VERSION = "ledger-v1";
const RETENTION_DAYS = 365;
const MAX_TRACKED_DOMAINS = 250;
const MAX_STORED_DOMAINS = 2000;
const MAX_NEW_DOMAINS_PER_DAY = 25;
const MAX_DAILY_COLLECTIONS = 20;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const VALID_TLDS_EXCLUDED = new Set(["local", "localhost", "test", "invalid", "example", "internal", "lan", "home"]);

function response(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "content-type, accept",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    }
  });
}

function errorResponse(code, message, status = 400, retryable = false, retryAfter = null) {
  return response({
    status: "unavailable",
    error: { code, message, retryable, retry_after_seconds: retryAfter }
  }, status);
}

export function normalizeDomain(input) {
  const raw = typeof input === "string" ? input.trim() : "";
  if (!raw || raw.length > 253 || /[\s/@?#\\:]/.test(raw) || raw.includes("://")) {
    throw new TypeError("Provide a hostname only, such as example.com. Do not include a URL, path, port or credentials.");
  }
  let ascii;
  try { ascii = new URL("https://" + raw.replace(/\.$/, "")).hostname.toLowerCase(); }
  catch { throw new TypeError("The hostname is not a valid DNS domain name."); }
  if (!ascii || ascii.length > 253 || !ascii.includes(".") || !/^[a-z0-9.-]+$/.test(ascii)) {
    throw new TypeError("The hostname is not a valid public DNS domain name.");
  }
  const labels = ascii.split(".");
  if (labels.some((label) => !label || label.length > 63 || label.startsWith("-") || label.endsWith("-"))) {
    throw new TypeError("The hostname contains an invalid DNS label.");
  }
  const tld = labels.at(-1);
  if (!/[a-z]/.test(tld) || VALID_TLDS_EXCLUDED.has(tld)) {
    throw new TypeError("Use a public DNS domain, not an IP address or reserved local/test name.");
  }
  return ascii;
}

async function sha256(value) {
  const bytes = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
}

function stableJson(value) {
  return JSON.stringify(canonical(value));
}

function compareText(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function normalizeDnsName(value, { allowRoot = false } = {}) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (raw === ".") return allowRoot ? "." : null;
  if (/[\s/@?#\\:]/.test(raw) || raw.includes("..") || raw.startsWith(".")) return null;
  const withoutTrailingDot = raw.replace(/\.$/, "");
  if (!withoutTrailingDot || withoutTrailingDot.length > 253) return null;
  let ascii;
  try {
    ascii = new URL("https://" + withoutTrailingDot).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (!ascii || ascii.length > 253 || !/^[a-z0-9.-]+$/.test(ascii)) return null;
  const labels = ascii.split(".");
  if (labels.some((label) => !label || label.length > 63 || label.startsWith("-") || label.endsWith("-"))) {
    return null;
  }
  return ascii;
}

export function normalizeMxData(value) {
  const trimmed = String(value ?? "").trim();
  const match = trimmed.match(/^(\d+)\s+(\S+)$/);
  if (!match) return trimmed;
  const priority = Number.parseInt(match[1], 10);
  const exchange = normalizeDnsName(match[2], { allowRoot: true });
  if (!Number.isFinite(priority) || priority < 0 || priority > 65535 || !exchange) {
    return trimmed;
  }
  return `${priority} ${exchange}`;
}

const STRICT_ISO_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/;

export function validateIsoTimestamp(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const trimmed = value.trim();
  const match = STRICT_ISO_PATTERN.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }
  // Verify the calendar date does not roll over (e.g. 2026-02-30 -> 2026-03-02).
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  if (match[9]) {
    const offH = Number(match[10]);
    const offM = Number(match[11]);
    if (offH > 23 || offM > 59) return null;
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

function sortedStrings(values) {
  return (Array.isArray(values) ? values : []).map(String).sort(compareText);
}

function sortedNormalizedNames(values) {
  return [...new Set((Array.isArray(values) ? values : []).map(normalizeDnsName).filter(Boolean))].sort(compareText);
}

export function buildDomainFacets(snapshot, securityAudit) {
  const facets = [];
  const dns = snapshot?.dns || {};
  for (const set of (Array.isArray(dns.recordSets) ? dns.recordSets : [])) {
    const type = String(set.type || "").toUpperCase();
    if (!type) continue;
    facets.push({
      source: "dns",
      facet: "dns:" + type,
      payload: {
        queryName: normalizeDnsName(set.queryName || snapshot.domain || "") ?? String(set.queryName || snapshot.domain || "").trim(),
        type,
        statusCode: Number.isInteger(set.statusCode) ? set.statusCode : null,
        status: String(set.status || "UNKNOWN"),
        dnssecValidated: typeof set.dnssecValidated === "boolean" ? set.dnssecValidated : null,
        records: (Array.isArray(set.records) ? set.records : [])
          .map((record) => {
            const rawData = String(record.data || "").trim();
            const rawName = String(record.name || "").trim();
            const normalizedName = normalizeDnsName(rawName);
            let data = rawData;
            let normalizationFailed = normalizedName === null && rawName.length > 0;
            if (type === "MX") {
              const mx = normalizeMxData(rawData);
              data = mx;
              const mxMatch = rawData.match(/^(\d+)\s+(\S+)$/);
              if (!mxMatch || normalizeDnsName(mxMatch[2], { allowRoot: true }) === null) {
                normalizationFailed = true;
              }
            } else if (type === "NS" || type === "CNAME") {
              const normTarget = normalizeDnsName(rawData);
              if (normTarget === null) {
                normalizationFailed = true;
              } else {
                data = normTarget;
              }
            }
            return {
              name: normalizedName ?? rawName,
              data,
              ...(normalizationFailed ? { rawData, normalizationFailed: true } : {})
            };
          })
          .sort((a, b) => compareText(a.name, b.name) || compareText(a.data, b.data))
      }
    });
  }

  const rdap = snapshot?.rdap;
  if (rdap && typeof rdap === "object") {
    const rdapFields = {
      "rdap:registration": { found: typeof rdap.found === "boolean" ? rdap.found : null, registeredName: rdap.registeredName ? normalizeDnsName(rdap.registeredName) : null },
      "rdap:statuses": [...new Set((Array.isArray(rdap.statuses) ? rdap.statuses : []).map((s) => String(s || "").trim().toLowerCase()).filter(Boolean))].sort(compareText),
      "rdap:events": (Array.isArray(rdap.events) ? rdap.events : [])
        .map((event) => ({ action: String(event.action || "").trim().toLowerCase(), date: validateIsoTimestamp(event.date) || event.date || null }))
        .sort((a, b) => compareText(a.action, b.action) || compareText(String(a.date), String(b.date))),
      "rdap:nameservers": sortedNormalizedNames(rdap.nameservers),
      "rdap:dnssec": typeof rdap.dnssec === "boolean" ? rdap.dnssec : null
    };
    for (const [facet, payload] of Object.entries(rdapFields)) facets.push({ source: "rdap", facet, payload });
  }

  if (securityAudit && typeof securityAudit === "object") {
    const findings = (Array.isArray(securityAudit.findings) ? securityAudit.findings : [])
      .map((item) => ({
        id: String(item.id || ""),
        severity: String(item.severity || "unknown"),
        title: String(item.title || ""),
        detail: String(item.detail || ""),
        evidence: sortedStrings(item.evidence)
      }))
      .sort((a, b) => compareText(a.id, b.id));
    facets.push({ source: "dns_security", facet: "dns_security:findings", payload: findings });
    facets.push({
      source: "dns_security",
      facet: "dns_security:summary",
      payload: {
        pass: Number(securityAudit.summary?.pass) || 0,
        warning: Number(securityAudit.summary?.warning) || 0,
        info: Number(securityAudit.summary?.info) || 0,
        unknown: Number(securityAudit.summary?.unknown) || 0
      }
    });
  }
  return facets;
}

async function first(db, sql, ...params) {
  let statement = db.prepare(sql);
  if (params.length) statement = statement.bind(...params);
  return statement.first();
}

async function all(db, sql, ...params) {
  let statement = db.prepare(sql);
  if (params.length) statement = statement.bind(...params);
  const result = await statement.all();
  return result.results || [];
}

async function run(db, sql, ...params) {
  let statement = db.prepare(sql);
  if (params.length) statement = statement.bind(...params);
  return statement.run();
}

function nowIso() { return new Date().toISOString(); }
function dayKey() { return nowIso().slice(0, 10); }
function parseLimit(value) {
  const number = Number.parseInt(value || String(DEFAULT_LIMIT), 10);
  return Number.isFinite(number) ? Math.max(1, Math.min(MAX_LIMIT, number)) : DEFAULT_LIMIT;
}
async function consumeResearchRateLimit(request, db) {
  const ip = request.headers.get("cf-connecting-ip");
  if (!ip) return { allowed: true, retryAfter: null };
  const keyHash = await sha256("crytoedge-ledger-rate-v1|" + ip);
  const now = Math.floor(Date.now() / 1000);
  const windowSeconds = 600;
  await run(db,
    "INSERT INTO intel_rate_limits(key_hash,window_start,request_count) VALUES(?,?,1) ON CONFLICT(key_hash) DO UPDATE SET request_count=CASE WHEN intel_rate_limits.window_start<=? THEN 1 ELSE intel_rate_limits.request_count+1 END,window_start=CASE WHEN intel_rate_limits.window_start<=? THEN excluded.window_start ELSE intel_rate_limits.window_start END",
    keyHash, now, now - windowSeconds, now - windowSeconds);
  const row = await first(db, "SELECT window_start,request_count FROM intel_rate_limits WHERE key_hash=?", keyHash);
  const remaining = Math.max(0, windowSeconds - (now - Number(row?.window_start || now)));
  return { allowed: Number(row?.request_count || 0) <= 8, retryAfter: remaining };
}

function encodeCursor(value) {
  return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeCursor(value) {
  try {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = atob(base64);
    const split = decoded.indexOf("|");
    if (split <= 0 || split >= decoded.length - 1) throw new Error("malformed");
    const ts = decoded.slice(0, split);
    if (!Number.isFinite(Date.parse(ts))) throw new Error("invalid_timestamp");
    return decoded;
  } catch { throw new TypeError("Invalid pagination cursor."); }
}

async function fetchUpstream(path) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort("upstream_timeout"), 9000);
  try {
    const result = await fetch(ORIGIN + path, {
      method: "GET",
      headers: { accept: "application/json", "cache-control": "no-cache" },
      signal: controller.signal,
      cf: { cacheTtl: 0, cacheEverything: false }
    });
    const text = await result.text();
    let data;
    try { data = JSON.parse(text); }
    catch { throw new Error("Domain evidence endpoint returned invalid JSON (HTTP " + result.status + ")."); }
    if (!result.ok) throw new Error("Domain evidence endpoint returned HTTP " + result.status + ".");
    return data;
  } finally { clearTimeout(timeout); }
}

async function collectDomain(domain) {
  const query = new URLSearchParams({ domain });
  for (const type of ["A", "AAAA", "MX", "NS", "TXT"]) query.append("type", type);
  const [snapshotResult, securityResult] = await Promise.allSettled([
    fetchUpstream("/api/domain-intel?" + query.toString()),
    fetchUpstream("/api/domain-security?domain=" + encodeURIComponent(domain))
  ]);
  let snapshot = snapshotResult.status === "fulfilled" ? snapshotResult.value : null;
  let securityAudit = securityResult.status === "fulfilled" ? securityResult.value : null;
  if (snapshot && (snapshot.ok === false || !snapshot.domain || !snapshot.dns || !snapshot.rdap || !Array.isArray(snapshot.dns.recordSets))) {
    snapshotResult.status = "rejected";
    snapshotResult.reason = new Error("Domain snapshot response did not match the expected DNS/RDAP contract.");
    snapshot = null;
  }
  if (securityAudit && (!Array.isArray(securityAudit.findings) || !securityAudit.summary)) {
    securityResult.status = "rejected";
    securityResult.reason = new Error("Domain security response did not match the expected evidence contract.");
    securityAudit = null;
  }
  const failedSources = [];
  if (snapshotResult.status === "rejected") failedSources.push({ source: "dns_rdap", error: String(snapshotResult.reason?.message || "upstream_unavailable").slice(0, 240) });
  if (securityResult.status === "rejected") failedSources.push({ source: "dns_security", error: String(securityResult.reason?.message || "upstream_unavailable").slice(0, 240) });
  const observedAt = validateIsoTimestamp(snapshot?.queriedAt)
    || validateIsoTimestamp(securityAudit?.checkedAt)
    || nowIso();
  return {
    domain,
    snapshot,
    securityAudit,
    failedSources,
    status: snapshot && securityAudit ? "ok" : snapshot || securityAudit ? "partial" : "unavailable",
    observedAt
  };
}

async function ensureEntity(db, domain, at) {
  const id = "dom_" + (await sha256(domain)).slice(0, 32);
  await run(db,
    "INSERT INTO intel_entities(id,kind,canonical_key,display_name,first_seen_at,last_seen_at) VALUES(?,'domain',?,?,?,?) ON CONFLICT(canonical_key) DO UPDATE SET last_seen_at=excluded.last_seen_at,updated_at=CURRENT_TIMESTAMP",
    id, domain, domain, at, at);
  return first(db, "SELECT id FROM intel_entities WHERE canonical_key=?", domain);
}

async function saveObservation(db, entityId, facet, at) {
  const payloadJson = stableJson(facet.payload);
  const contentHash = await sha256(payloadJson);
  const current = await first(db,
    "SELECT o.id,o.content_hash,o.payload_hash FROM intel_current_state s JOIN intel_observations o ON o.id=s.observation_id WHERE s.entity_id=? AND s.source=? AND s.facet=?",
    entityId, facet.source, facet.facet);
  // A new receipt is created for every successful observation, even when unchanged.
  // Change events are created only when the latest content digest changes.
  const observationHash = await sha256(contentHash + "|" + at);
  const observationId = "obs_" + (await sha256([entityId, facet.source, facet.facet, contentHash, at].join("|"))).slice(0, 40);
  await run(db,
    "INSERT OR IGNORE INTO intel_observations(id,entity_id,source,facet,status,observed_at,source_updated_at,payload_hash,content_hash,payload_json,collector_version) VALUES(?,?,?,?,'ok',?,?,?,?,?,?)",
    observationId, entityId, facet.source, facet.facet, at, facet.sourceUpdatedAt || null, observationHash, contentHash, payloadJson, COLLECTOR_VERSION);
  if (current && current.content_hash !== contentHash) {
    const eventId = "evt_" + (await sha256([entityId, facet.facet, observationId].join("|"))).slice(0, 40);
    await run(db,
      "INSERT OR IGNORE INTO intel_change_events(event_id,entity_id,facet,event_type,previous_observation_id,current_observation_id,detected_at,rule_version,details_json) VALUES(?,?,?,'changed',?,?,?,'change-v1',?)",
      eventId, entityId, facet.facet, current.id, observationId, at,
      JSON.stringify({ previousEvidenceId: current.id, currentEvidenceId: observationId, previousHash: current.content_hash, currentHash: contentHash }));
  }
  await run(db,
    "INSERT INTO intel_current_state(entity_id,source,facet,observation_id,status,last_checked_at,last_success_at,checked_count) VALUES(?,?,?,?,'ok',?,?,1) ON CONFLICT(entity_id,source,facet) DO UPDATE SET observation_id=excluded.observation_id,status='ok',last_checked_at=excluded.last_checked_at,last_success_at=excluded.last_success_at,checked_count=intel_current_state.checked_count+1",
    entityId, facet.source, facet.facet, observationId, at, at);
  return { id: observationId, source: facet.source, facet: facet.facet, observed_at: at, hash: observationHash, content_hash: contentHash };
}

async function markUnavailable(db, entityId, source, at) {
  await run(db,
    "INSERT INTO intel_current_state(entity_id,source,facet,observation_id,status,last_checked_at,last_success_at,checked_count) VALUES(?,?, 'source_status',NULL,'unavailable',?,NULL,1) ON CONFLICT(entity_id,source,facet) DO UPDATE SET status='unavailable',last_checked_at=excluded.last_checked_at,checked_count=intel_current_state.checked_count+1",
    entityId, source, at);
}

export async function persistResearch(db, result, tracked = false) {
  const at = result.observedAt || nowIso();
  const entity = await ensureEntity(db, result.domain, at);
  const evidence = [];
  const facets = [];
  if (result.snapshot) {
    const domainFacets = buildDomainFacets(result.snapshot, null);
    // DNS/RDAP does not expose a distinct source-update timestamp. Keep observed_at separate.
    for (const facet of domainFacets) facet.sourceUpdatedAt = null;
    facets.push(...domainFacets);
  }
  if (result.securityAudit) {
    const securityFacets = buildDomainFacets({}, result.securityAudit);
    // checkedAt is an observation time, not an upstream source-update timestamp.
    for (const facet of securityFacets) facet.sourceUpdatedAt = null;
    facets.push(...securityFacets);
  }
  const dnsAvailable = Boolean(result.snapshot?.dns && Array.isArray(result.snapshot.dns.recordSets));
  const rdapAvailable = Boolean(result.snapshot?.rdap && typeof result.snapshot.rdap === "object");
  const securityAvailable = Boolean(result.securityAudit && Array.isArray(result.securityAudit.findings) && result.securityAudit.summary);
  const sourceExpected = ["dns", "rdap", "dns_security"];
  for (const facet of facets) {
    const item = await saveObservation(db, entity.id, facet, at);
    evidence.push(item);
  }
  for (const source of sourceExpected) {
    const available = source === "dns"
      ? dnsAvailable
      : source === "rdap"
        ? rdapAvailable
        : securityAvailable;
    if (!available) await markUnavailable(db, entity.id, source, at);
  }
  const snapshotId = "snap_" + crypto.randomUUID().replace(/-/g, "");
  const dnsId = evidence.find((item) => item.source === "dns")?.id || null;
  const rdapId = evidence.find((item) => item.source === "rdap")?.id || null;
  const securityId = evidence.find((item) => item.source === "dns_security")?.id || null;
  const status = result.status;
  const coverage = {
    sources: {
      dns: dnsAvailable,
      rdap: rdapAvailable,
      dns_security: securityAvailable
    },
    failed_sources: result.failedSources
  };
  await run(db,
    "INSERT INTO intel_snapshots(snapshot_id,entity_id,captured_at,status,dns_observation_id,rdap_observation_id,security_observation_id,coverage_json,evidence_json) VALUES(?,?,?,?,?,?,?,?,?)",
    snapshotId, entity.id, at, status, dnsId, rdapId, securityId, JSON.stringify(coverage), JSON.stringify(evidence));
  for (const item of evidence) {
    await run(db,
      "INSERT OR IGNORE INTO intel_snapshot_evidence(snapshot_id,observation_id) VALUES(?,?)",
      snapshotId, item.id);
  }
  if (tracked) {
    await run(db,
      "INSERT INTO intel_tracked_domains(domain,enabled,created_at,last_checked_at,next_check_at,consecutive_failures,last_status,last_error_code) VALUES(?,1,?,?,strftime('%Y-%m-%dT%H:%M:%fZ',?,'+1 day'),?,?,?) ON CONFLICT(domain) DO UPDATE SET enabled=1,last_checked_at=excluded.last_checked_at,next_check_at=excluded.next_check_at,consecutive_failures=CASE WHEN excluded.last_status='ok' THEN 0 ELSE intel_tracked_domains.consecutive_failures+1 END,last_status=excluded.last_status,last_error_code=excluded.last_error_code",
      result.domain, at, at, at, status === "ok" ? 0 : 1, status, result.failedSources.map((item) => item.source).join(",").slice(0, 120) || null);
  } else {
    await run(db,
      "UPDATE intel_tracked_domains SET last_checked_at=?,next_check_at=strftime('%Y-%m-%dT%H:%M:%fZ',?,'+1 day'),consecutive_failures=CASE WHEN ?='ok' THEN 0 ELSE consecutive_failures+1 END,last_status=?,last_error_code=? WHERE domain=?",
      at, at, status, status, result.failedSources.map((item) => item.source).join(",").slice(0, 120) || null, result.domain);
  }
  return {
    snapshot_id: snapshotId,
    evidence,
    changed_facets: evidence.length ? await first(db, "SELECT COUNT(*) AS count FROM intel_change_events WHERE entity_id=? AND detected_at=?", entity.id, at) : { count: 0 },
    coverage
  };
}

async function enforceNewDomainLimits(db, domain, tracked) {
  const existing = await first(db, "SELECT id FROM intel_entities WHERE canonical_key=?", domain);
  if (!existing) {
    const total = await first(db, "SELECT COUNT(*) AS count FROM intel_entities WHERE kind='domain'");
    if (Number(total?.count || 0) >= MAX_STORED_DOMAINS) {
      throw Object.assign(new Error("The shared public domain history has reached its storage limit."), { status: 429, code: "domain_history_capacity" });
    }
    const day = dayKey();
    const update = await run(db,
      "INSERT INTO intel_daily_limits(day,new_domains,checks) VALUES(?,1,0) ON CONFLICT(day) DO UPDATE SET new_domains=new_domains+1 WHERE new_domains < ?",
      day, MAX_NEW_DOMAINS_PER_DAY);
    const changed = update.meta?.changes ?? update.meta?.rows_written ?? 0;
    if (!changed) throw Object.assign(new Error("Daily new-domain storage limit reached. Try again tomorrow."), { status: 429, code: "daily_domain_limit" });
  }
  if (tracked) {
    const row = await first(db, "SELECT COUNT(*) AS count FROM intel_tracked_domains WHERE enabled=1");
    const already = await first(db, "SELECT domain FROM intel_tracked_domains WHERE domain=?", domain);
    if (!already && Number(row?.count || 0) >= MAX_TRACKED_DOMAINS) {
      throw Object.assign(new Error("The shared public watchlist is full. Existing domains remain queryable."), { status: 429, code: "watchlist_capacity" });
    }
  }
}

async function readBoundedJson(request, maxBytes) {
  const reader = request.body?.getReader();
  if (!reader) throw Object.assign(new Error("Expected a JSON request body."), { status: 400, code: "invalid_json" });
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch {}
      throw Object.assign(new Error("Research request must not exceed " + maxBytes + " bytes."), { status: 413, code: "request_too_large" });
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw Object.assign(new Error("Expected a valid UTF-8 JSON request body."), { status: 400, code: "invalid_json" }); }
}

async function research(request, env, url) {
  if (!env.INTEL_DB) return errorResponse("ledger_unavailable", "Intelligence Ledger storage is not configured.", 503, true, 60);
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 2048) return errorResponse("request_too_large", "Research request must not exceed 2 KB.", 413);
  let body;
  try { body = await readBoundedJson(request, 2048); }
  catch (error) { return errorResponse(error?.code || "invalid_json", error?.message || "Expected a valid JSON request body.", error?.status || 400); }
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => !["domain", "store", "track"].includes(key))) return errorResponse("invalid_request", "Expected only domain, store and track properties.");
  if (body.store !== undefined && typeof body.store !== "boolean") return errorResponse("invalid_store_option", "store must be true or false.");
  if (body.track !== undefined && typeof body.track !== "boolean") return errorResponse("invalid_track_option", "track must be true or false.");
  const rate = await consumeResearchRateLimit(request, env.INTEL_DB);
  if (!rate.allowed) return errorResponse("research_rate_limited", "Too many domain research requests from this network. Retry after the stated interval.", 429, true, rate.retryAfter);
  let domain;
  try { domain = normalizeDomain(body?.domain); }
  catch (error) { return errorResponse("invalid_domain", error.message); }
  const store = body?.store === true;
  const track = body?.track === true;
  if (track && !store) return errorResponse("explicit_storage_required", "Set store:true before enabling a public scheduled domain check.");
  if (store) {
    const recent = await first(env.INTEL_DB,
      "SELECT MAX(captured_at) AS last_checked_at FROM intel_snapshots WHERE entity_id=(SELECT id FROM intel_entities WHERE canonical_key=?)",
      domain);
    if (recent?.last_checked_at && Date.now() - Date.parse(recent.last_checked_at) < 5 * 60 * 1000) {
      return errorResponse("domain_cooldown", "This public domain was stored recently. Retry after the five-minute cooldown.", 429, true, 300);
    }
  }
  const result = await collectDomain(domain);
  if (result.status === "unavailable") {
    return response({
      status: "unavailable",
      summary: "No source returned a usable DNS/RDAP or DNS-security response. No negative domain state was recorded.",
      data: null,
      evidence: [],
      coverage: { history_starts: null, failed_sources: result.failedSources },
      freshness: { age_seconds: null, stale: true },
      error: { code: "sources_unavailable", retryable: true, retry_after_seconds: 60 }
    }, 502);
  }
  let persisted = null;
  if (store) {
    await enforceNewDomainLimits(env.INTEL_DB, domain, track);
    persisted = await persistResearch(env.INTEL_DB, result, track);
  }
  const failedSources = result.failedSources;
  return response({
    status: result.status,
    summary: result.status === "ok"
      ? "Current public DNS, RDAP and DNS-security observations were retrieved."
      : "Partial source coverage. Failed lookups were not treated as absent records.",
    data: { snapshot: result.snapshot, securityAudit: result.securityAudit },
    evidence: persisted?.evidence || [],
    snapshot_id: persisted?.snapshot_id || null,
    changed_facets: persisted?.changed_facets?.count || 0,
    coverage: {
      history_starts: persisted ? (await first(env.INTEL_DB, "SELECT MIN(captured_at) AS first_seen FROM intel_snapshots WHERE entity_id=(SELECT id FROM intel_entities WHERE canonical_key=?)", domain))?.first_seen : null,
      failed_sources: failedSources,
      stored: Boolean(persisted),
      tracked: Boolean(track),
      tracking_scope: track ? "shared_public_watchlist" : null
    },
    freshness: {
      observed_at: result.observedAt,
      age_seconds: Number.isFinite(Date.parse(result.observedAt))
        ? Math.max(0, Math.floor((Date.now() - Date.parse(result.observedAt)) / 1000))
        : null,
      stale: false
    },
    storage_disclosure: store
      ? "This domain name and source observations are stored in the shared public CrytoEdge Intelligence Ledger. Other users can query its public history. Tracked domains are checked once daily. No requester identity is attached to the domain observation; a one-way hashed network key is temporarily stored for abuse rate-limiting and deleted after 24 hours."
      : "No domain name or source observations were stored by this request. A one-way hashed network key may be temporarily stored for abuse rate-limiting and deleted after 24 hours."
  }, 200);
}

async function history(url, db) {
  const domain = normalizeDomain(url.searchParams.get("domain"));
  const limit = parseLimit(url.searchParams.get("limit"));
  const entity = await first(db, "SELECT id FROM intel_entities WHERE canonical_key=?", domain);
  if (!entity) return response({ status: "no_baseline", domain, snapshots: [], next_cursor: null, coverage: { history_starts: null } });
  let rows;
  const cursor = url.searchParams.get("cursor");
  if (cursor) {
    const decoded = decodeCursor(cursor);
    const split = decoded.indexOf("|");
    if (split < 0) throw new TypeError("Invalid pagination cursor.");
    rows = await all(db,
      "SELECT snapshot_id,captured_at,status,dns_observation_id,rdap_observation_id,security_observation_id,coverage_json,evidence_json FROM intel_snapshots WHERE entity_id=? AND (captured_at<? OR (captured_at=? AND snapshot_id<?)) ORDER BY captured_at DESC,snapshot_id DESC LIMIT ?",
      entity.id, decoded.slice(0, split), decoded.slice(0, split), decoded.slice(split + 1), limit + 1);
  } else {
    rows = await all(db,
      "SELECT snapshot_id,captured_at,status,dns_observation_id,rdap_observation_id,security_observation_id,coverage_json,evidence_json FROM intel_snapshots WHERE entity_id=? ORDER BY captured_at DESC,snapshot_id DESC LIMIT ?",
      entity.id, limit + 1);
  }
  const hasMore = rows.length > limit;
  rows = rows.slice(0, limit);
  const snapshots = [];
  for (const row of rows) {
    const evidence = JSON.parse(row.evidence_json || "[]");
    snapshots.push({
      snapshot_id: row.snapshot_id,
      captured_at: row.captured_at,
      status: row.status,
      coverage: JSON.parse(row.coverage_json || "{}"),
      evidence
    });
  }
  const last = rows.at(-1);
  const nextCursor = hasMore && last ? encodeCursor(last.captured_at + "|" + last.snapshot_id) : null;
  const firstSeen = await first(db, "SELECT MIN(captured_at) AS first_seen FROM intel_snapshots WHERE entity_id=?", entity.id);
  return response({
    status: "ok",
    domain,
    snapshots,
    next_cursor: nextCursor,
    coverage: { history_starts: firstSeen?.first_seen || null, returned: snapshots.length, limit }
  });
}

async function changes(url, db) {
  const domain = normalizeDomain(url.searchParams.get("domain"));
  const since = url.searchParams.get("since");
  if (!since) return errorResponse("since_required", "Provide a snapshot_id or ISO 8601 UTC timestamp.");
  const entity = await first(db, "SELECT id FROM intel_entities WHERE canonical_key=?", domain);
  if (!entity) return response({ status: "no_baseline", domain, events: [], next_cursor: null, coverage: { history_starts: null } });
  let sinceTime = since;
  if (since.startsWith("snap_")) {
    const snapshot = await first(db, "SELECT captured_at FROM intel_snapshots WHERE snapshot_id=? AND entity_id=?", since, entity.id);
    if (!snapshot) return errorResponse("unknown_snapshot", "The supplied snapshot_id was not found for this domain.", 404);
    sinceTime = snapshot.captured_at;
  } else if (!Number.isFinite(Date.parse(since))) {
    return errorResponse("invalid_since", "since must be an ISO 8601 timestamp or snapshot_id.");
  }
  const limit = parseLimit(url.searchParams.get("limit"));
  const cursor = url.searchParams.get("cursor");
  let rows;
  if (cursor) {
    const decoded = decodeCursor(cursor);
    const split = decoded.indexOf("|");
    if (split < 0) throw new TypeError("Invalid pagination cursor.");
    rows = await all(db,
      "SELECT event_id,facet,event_type,previous_observation_id,current_observation_id,detected_at,rule_version,details_json FROM intel_change_events WHERE entity_id=? AND detected_at>=? AND (detected_at<? OR (detected_at=? AND event_id<?)) ORDER BY detected_at DESC,event_id DESC LIMIT ?",
      entity.id, sinceTime, decoded.slice(0, split), decoded.slice(0, split), decoded.slice(split + 1), limit + 1);
  } else {
    rows = await all(db,
      "SELECT event_id,facet,event_type,previous_observation_id,current_observation_id,detected_at,rule_version,details_json FROM intel_change_events WHERE entity_id=? AND detected_at>=? ORDER BY detected_at DESC,event_id DESC LIMIT ?",
      entity.id, sinceTime, limit + 1);
  }
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).map((row) => ({
    event_id: row.event_id,
    facet: row.facet,
    event_type: row.event_type,
    previous_evidence_id: row.previous_observation_id,
    current_evidence_id: row.current_observation_id,
    detected_at: row.detected_at,
    rule_version: row.rule_version,
    details: JSON.parse(row.details_json || "{}")
  }));
  return response({
    status: "ok",
    domain,
    since: sinceTime,
    events: page,
    next_cursor: hasMore && page.length ? encodeCursor(page.at(-1).detected_at + "|" + page.at(-1).event_id) : null,
    coverage: { history_starts: (await first(db, "SELECT MIN(captured_at) AS first_seen FROM intel_snapshots WHERE entity_id=?", entity.id))?.first_seen || null }
  });
}

async function getEvidence(url, db) {
  const id = url.searchParams.get("id") || "";
  if (!/^obs_[a-f0-9]{40}$/.test(id)) return errorResponse("invalid_evidence_id", "Provide a valid CrytoEdge evidence ID.");
  const row = await first(db,
    "SELECT o.id,o.source,o.facet,o.status,o.observed_at,o.source_updated_at,o.payload_hash,o.content_hash,o.payload_json,e.canonical_key FROM intel_observations o JOIN intel_entities e ON e.id=o.entity_id WHERE o.id=?",
    id);
  if (!row) return errorResponse("evidence_not_found", "Evidence ID was not found.", 404);
  return response({
    status: "ok",
    evidence: {
      id: row.id,
      entity: row.canonical_key,
      source: row.source,
      facet: row.facet,
      observed_at: row.observed_at,
      source_updated_at: row.source_updated_at,
      hash: row.payload_hash,
      content_hash: row.content_hash || row.payload_hash,
      payload: JSON.parse(row.payload_json),
      provenance: row.source === "dns" || row.source === "rdap"
        ? "Public DNS/RDAP endpoint on CrytoEdge. A recorded observation is not proof of ownership or availability."
        : row.source === "dns_security"
          ? "CrytoEdge DNS security evidence based on public DNS records; not a penetration test or guarantee."
          : "Doma public market summary as captured by CrytoEdge."
    }
  });
}

async function coverage(db) {
  const [entities, observations, events, snapshots, tracked, latestRun, recentEvents] = await Promise.all([
    first(db, "SELECT COUNT(*) AS count FROM intel_entities"),
    first(db, "SELECT COUNT(*) AS count FROM intel_observations"),
    first(db, "SELECT COUNT(*) AS count FROM intel_change_events"),
    first(db, "SELECT COUNT(*) AS count FROM intel_snapshots"),
    all(db, "SELECT domain,last_checked_at,next_check_at,last_status,consecutive_failures FROM intel_tracked_domains WHERE enabled=1 ORDER BY next_check_at,domain LIMIT 250"),
    first(db, "SELECT run_id,source,started_at,finished_at,status,attempted,succeeded,failed,details_json FROM intel_collector_runs ORDER BY started_at DESC LIMIT 1"),
    all(db, "SELECT event_id,entity_id,facet,event_type,detected_at,current_observation_id FROM intel_change_events ORDER BY detected_at DESC LIMIT 20")
  ]);
  return response({
    status: "ok",
    service: "CrytoEdge Intelligence Ledger",
    database: Boolean(db),
    measurement: "Snapshots and change events are created only after successful source observations. Missing collection windows are not reconstructed. Tracked domains are on a shared public watchlist.",
    counts: {
      entities: entities?.count || 0,
      observations: observations?.count || 0,
      snapshots: snapshots?.count || 0,
      changeEvents: events?.count || 0,
      trackedDomains: tracked.length
    },
    trackedDomains: tracked,
    latestCollectorRun: latestRun ? { ...latestRun, details: JSON.parse(latestRun.details_json || "{}") } : null,
    latestChanges: recentEvents,
    limits: {
      maxStoredDomains: MAX_STORED_DOMAINS,
      maxTrackedDomains: MAX_TRACKED_DOMAINS,
      maxNewDomainsPerUtcDay: MAX_NEW_DOMAINS_PER_DAY,
      maxScheduledDomainChecksPerUtcDay: MAX_DAILY_COLLECTIONS,
      historyRetentionDays: RETENTION_DAYS,
      researchRateLimit: { requests: 8, windowSeconds: 600, key: "one_way_hashed_network_address" }
    }
  });
}

async function runTrackedCollection(db) {
  const started = nowIso();
  const runId = "run_" + crypto.randomUUID().replace(/-/g, "");
  await run(db,
    "INSERT INTO intel_collector_runs(run_id,source,started_at,status,details_json) VALUES(?,'dns_rdap',?,'running','{}')",
    runId, started);
  const domains = await all(db,
    "SELECT domain FROM intel_tracked_domains WHERE enabled=1 AND next_check_at<=? ORDER BY next_check_at,domain LIMIT ?",
    started, MAX_DAILY_COLLECTIONS);
  let succeeded = 0;
  let failed = 0;
  const failedItems = [];
  for (const row of domains) {
    try {
      const result = await collectDomain(row.domain);
      if (result.status === "unavailable") throw new Error(result.failedSources.map((item) => item.error).join("; "));
      await persistResearch(db, result, false);
      succeeded++;
    } catch (error) {
      failed++;
      failedItems.push({ domain: row.domain, error: String(error?.message || "collection_failed").slice(0, 200) });
      await run(db,
        "UPDATE intel_tracked_domains SET last_checked_at=?,next_check_at=strftime('%Y-%m-%dT%H:%M:%fZ',?,'+1 day'),consecutive_failures=consecutive_failures+1,last_status='unavailable',last_error_code='collector_failed',enabled=CASE WHEN consecutive_failures+1>=7 THEN 0 ELSE enabled END WHERE domain=?",
        nowIso(), nowIso(), row.domain);
    }
  }
  const finished = nowIso();
  const status = failed === 0 ? "ok" : succeeded === 0 ? "failed" : "partial";
  await run(db,
    "UPDATE intel_collector_runs SET finished_at=?,status=?,attempted=?,succeeded=?,failed=?,details_json=? WHERE run_id=?",
    finished, status, domains.length, succeeded, failed, JSON.stringify({ failedItems, batchLimit: MAX_DAILY_COLLECTIONS }), runId);
  return { runId, status, attempted: domains.length, succeeded, failed };
}

async function cleanup(db) {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 86400000).toISOString();
  const runCutoff = new Date(Date.now() - 90 * 86400000).toISOString();
  // Keep the latest current observations for active shared-watchlist domains.
  // Historical snapshots, events and untracked entities expire after one year.
  await run(db, "DELETE FROM intel_change_events WHERE detected_at<?", cutoff);
  await run(db, "DELETE FROM intel_snapshots WHERE captured_at<?", cutoff);
  await run(db,
    "DELETE FROM intel_current_state WHERE entity_id IN (SELECT e.id FROM intel_entities e WHERE e.kind='domain' AND e.last_seen_at<? AND NOT EXISTS (SELECT 1 FROM intel_tracked_domains t WHERE t.domain=e.canonical_key AND t.enabled=1))",
    cutoff);
  await run(db,
    "DELETE FROM intel_tracked_domains WHERE enabled=0 AND COALESCE(last_checked_at,created_at)<?",
    cutoff);
  await run(db,
    "DELETE FROM intel_observations WHERE observed_at<? AND id NOT IN (SELECT observation_id FROM intel_current_state WHERE observation_id IS NOT NULL) AND id NOT IN (SELECT observation_id FROM intel_snapshot_evidence)",
    cutoff);
  await run(db,
    "DELETE FROM intel_entities WHERE kind='domain' AND last_seen_at<? AND NOT EXISTS (SELECT 1 FROM intel_tracked_domains t WHERE t.domain=intel_entities.canonical_key AND t.enabled=1) AND NOT EXISTS (SELECT 1 FROM intel_observations o WHERE o.entity_id=intel_entities.id)",
    cutoff);
  await run(db, "DELETE FROM intel_collector_runs WHERE started_at<?", runCutoff);
  await run(db, "DELETE FROM intel_rate_limits WHERE window_start<?", Math.floor(Date.now() / 1000) - 86400);
  await run(db, "DELETE FROM intel_daily_limits WHERE day<date('now','-90 day')");
}

export async function recordMarketMetrics(env, snapshot, options = {}) {
  if (!env.INTEL_DB || !snapshot?.domains || !snapshot?.tokens || !snapshot?.listings) {
    return { status: "skipped", reason: "missing_db_or_snapshot" };
  }
  const rawNetwork = String(options.network ?? snapshot.network ?? "").trim().toLowerCase();
  if (rawNetwork !== "mainnet" && rawNetwork !== "testnet") {
    return { status: "rejected", reason: "unknown_network", network: rawNetwork || null };
  }
  const network = rawNetwork;
  const at = validateIsoTimestamp(snapshot.capturedAt) || nowIso();
  const sourceUpdatedAt = validateIsoTimestamp(snapshot.sourceUpdatedAt) || null;
  const canonicalKey = `market:doma:${network}:aggregate`;
  const entityId = "market_" + (await sha256(`crytoedge:doma-market:${network}:aggregate`)).slice(0, 32);
  await run(env.INTEL_DB,
    "INSERT INTO intel_entities(id,kind,canonical_key,display_name,first_seen_at,last_seen_at) VALUES(?,'market_metric',?,?,?,?) ON CONFLICT(canonical_key) DO UPDATE SET last_seen_at=excluded.last_seen_at,updated_at=CURRENT_TIMESTAMP",
    entityId, canonicalKey, `Doma ${network} aggregate market metrics`, at, at);
  const entity = await first(env.INTEL_DB, "SELECT id FROM intel_entities WHERE canonical_key=?", canonicalKey);
  let recorded = 0;
  for (const [metric, value] of [
    ["domains_total", snapshot.domains.totalCount],
    ["fractional_tokens_total", snapshot.tokens.totalCount],
    ["active_listings_total", snapshot.listings.totalCount]
  ]) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) continue;
    const facet = {
      source: "doma_market",
      facet: `market:${network}:${metric}`,
      sourceUpdatedAt,
      payload: { network, value }
    };
    await saveObservation(env.INTEL_DB, entity.id, facet, at);
    recorded++;
  }
  return { status: recorded > 0 ? "ok" : "rejected", network, recorded };
}

export async function runScheduledDomains(env) {
  if (!env.INTEL_DB) return { status: "skipped", reason: "database_unavailable" };
  try {
    const result = await runTrackedCollection(env.INTEL_DB);
    await cleanup(env.INTEL_DB);
    return result;
  } catch (error) {
    console.error("Intelligence Ledger scheduled collection failed", String(error?.message || error));
    return { status: "failed", error: String(error?.message || error).slice(0, 240) };
  }
}

async function marketCurrent(url, db) {
  const network = String(url.searchParams.get("network") || "").trim().toLowerCase();
  if (network !== "mainnet" && network !== "testnet") {
    return errorResponse("invalid_network", "Provide network=mainnet or network=testnet.");
  }
  const canonicalKey = `market:doma:${network}:aggregate`;
  const entity = await first(db, "SELECT id,first_seen_at,last_seen_at FROM intel_entities WHERE canonical_key=?", canonicalKey);
  if (!entity) {
    return response({
      status: "no_baseline",
      network,
      metrics: {},
      evidence: [],
      coverage: { history_starts: null, last_seen_at: null }
    });
  }
  const rows = await all(db,
    "SELECT s.facet,s.last_checked_at,s.last_success_at,o.id AS observation_id,o.observed_at,o.source_updated_at,o.content_hash,o.payload_json FROM intel_current_state s JOIN intel_observations o ON o.id=s.observation_id WHERE s.entity_id=? AND s.source='doma_market' ORDER BY s.facet",
    entity.id);
  const metrics = {};
  const evidence = [];
  for (const row of rows) {
    const payload = JSON.parse(row.payload_json || "{}");
    const metricName = row.facet.replace(`market:${network}:`, "");
    metrics[metricName] = {
      value: payload.value ?? null,
      observed_at: row.observed_at,
      source_updated_at: row.source_updated_at,
      evidence_id: row.observation_id,
      content_hash: row.content_hash
    };
    evidence.push({ id: row.observation_id, facet: row.facet, observed_at: row.observed_at });
  }
  return response({
    status: "ok",
    network,
    metrics,
    evidence,
    coverage: { history_starts: entity.first_seen_at, last_seen_at: entity.last_seen_at }
  });
}

async function marketHistory(url, db) {
  const network = String(url.searchParams.get("network") || "").trim().toLowerCase();
  if (network !== "mainnet" && network !== "testnet") {
    return errorResponse("invalid_network", "Provide network=mainnet or network=testnet.");
  }
  const canonicalKey = `market:doma:${network}:aggregate`;
  const entity = await first(db, "SELECT id,first_seen_at FROM intel_entities WHERE canonical_key=?", canonicalKey);
  if (!entity) {
    return response({ status: "no_baseline", network, observations: [], next_cursor: null, coverage: { history_starts: null } });
  }
  const limit = parseLimit(url.searchParams.get("limit"));
  const cursor = url.searchParams.get("cursor");
  let rows;
  if (cursor) {
    const decoded = decodeCursor(cursor);
    const split = decoded.indexOf("|");
    if (split < 0) throw new TypeError("Invalid pagination cursor.");
    rows = await all(db,
      "SELECT id,facet,observed_at,source_updated_at,content_hash,payload_json FROM intel_observations WHERE entity_id=? AND source='doma_market' AND (observed_at<? OR (observed_at=? AND id<?)) ORDER BY observed_at DESC,id DESC LIMIT ?",
      entity.id, decoded.slice(0, split), decoded.slice(0, split), decoded.slice(split + 1), limit + 1);
  } else {
    rows = await all(db,
      "SELECT id,facet,observed_at,source_updated_at,content_hash,payload_json FROM intel_observations WHERE entity_id=? AND source='doma_market' ORDER BY observed_at DESC,id DESC LIMIT ?",
      entity.id, limit + 1);
  }
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).map((row) => ({
    evidence_id: row.id,
    facet: row.facet,
    metric: row.facet.replace(`market:${network}:`, ""),
    observed_at: row.observed_at,
    source_updated_at: row.source_updated_at,
    content_hash: row.content_hash,
    value: JSON.parse(row.payload_json || "{}").value ?? null
  }));
  return response({
    status: "ok",
    network,
    observations: page,
    next_cursor: hasMore && page.length ? encodeCursor(page.at(-1).observed_at + "|" + page.at(-1).evidence_id) : null,
    coverage: { history_starts: entity.first_seen_at }
  });
}

async function marketChanges(url, db) {
  const network = String(url.searchParams.get("network") || "").trim().toLowerCase();
  if (network !== "mainnet" && network !== "testnet") {
    return errorResponse("invalid_network", "Provide network=mainnet or network=testnet.");
  }
  const canonicalKey = `market:doma:${network}:aggregate`;
  const entity = await first(db, "SELECT id,first_seen_at FROM intel_entities WHERE canonical_key=?", canonicalKey);
  if (!entity) {
    return response({ status: "no_baseline", network, events: [], next_cursor: null, coverage: { history_starts: null } });
  }
  const limit = parseLimit(url.searchParams.get("limit"));
  const cursor = url.searchParams.get("cursor");
  let rows;
  if (cursor) {
    const decoded = decodeCursor(cursor);
    const split = decoded.indexOf("|");
    if (split < 0) throw new TypeError("Invalid pagination cursor.");
    rows = await all(db,
      "SELECT event_id,facet,event_type,previous_observation_id,current_observation_id,detected_at,rule_version,details_json FROM intel_change_events WHERE entity_id=? AND (detected_at<? OR (detected_at=? AND event_id<?)) ORDER BY detected_at DESC,event_id DESC LIMIT ?",
      entity.id, decoded.slice(0, split), decoded.slice(0, split), decoded.slice(split + 1), limit + 1);
  } else {
    rows = await all(db,
      "SELECT event_id,facet,event_type,previous_observation_id,current_observation_id,detected_at,rule_version,details_json FROM intel_change_events WHERE entity_id=? ORDER BY detected_at DESC,event_id DESC LIMIT ?",
      entity.id, limit + 1);
  }
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).map((row) => ({
    event_id: row.event_id,
    facet: row.facet,
    event_type: row.event_type,
    previous_evidence_id: row.previous_observation_id,
    current_evidence_id: row.current_observation_id,
    detected_at: row.detected_at,
    rule_version: row.rule_version,
    details: JSON.parse(row.details_json || "{}")
  }));
  return response({
    status: "ok",
    network,
    events: page,
    next_cursor: hasMore && page.length ? encodeCursor(page.at(-1).detected_at + "|" + page.at(-1).event_id) : null,
    coverage: { history_starts: entity.first_seen_at }
  });
}

export async function handleLedger(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, accept"
  } });
  if (path === "/api/domain-ledger/health" && request.method === "GET") {
    if (!env.INTEL_DB) return errorResponse("ledger_unavailable", "Intelligence Ledger database binding is missing.", 503, true, 60);
    return coverage(env.INTEL_DB);
  }
  if (!env.INTEL_DB) return errorResponse("ledger_unavailable", "Intelligence Ledger database binding is missing.", 503, true, 60);
  if (path === "/api/domain-ledger/research" && request.method === "POST") {
    try { return await research(request, env, url); }
    catch (error) {
      const status = Number(error?.status) || 502;
      return errorResponse(error?.code || "research_failed", String(error?.message || "Domain research failed.").slice(0, 300), status, status >= 500, status >= 500 ? 60 : null);
    }
  }
  if (path === "/api/domain-ledger/history" && request.method === "GET") {
    try { return await history(url, env.INTEL_DB); }
    catch (error) { return errorResponse("history_query_failed", String(error?.message || "History query failed."), 400); }
  }
  if (path === "/api/domain-ledger/changes" && request.method === "GET") {
    try { return await changes(url, env.INTEL_DB); }
    catch (error) { return errorResponse(error?.code || "change_query_failed", String(error?.message || "Change query failed."), error?.status || 400); }
  }
  if (path === "/api/domain-ledger/evidence" && request.method === "GET") return getEvidence(url, env.INTEL_DB);
  if (path === "/api/domain-ledger/coverage" && request.method === "GET") return coverage(env.INTEL_DB);
  if (path === "/api/domain-ledger/market" && request.method === "GET") return marketCurrent(url, env.INTEL_DB);
  if (path === "/api/domain-ledger/market/history" && request.method === "GET") {
    try { return await marketHistory(url, env.INTEL_DB); }
    catch (error) { return errorResponse("market_history_query_failed", String(error?.message || "Market history query failed."), 400); }
  }
  if (path === "/api/domain-ledger/market/changes" && request.method === "GET") {
    try { return await marketChanges(url, env.INTEL_DB); }
    catch (error) { return errorResponse("market_change_query_failed", String(error?.message || "Market change query failed."), 400); }
  }
  return errorResponse("not_found", "Intelligence Ledger endpoint not found.", 404);
}
