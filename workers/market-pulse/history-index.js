const DAY_INDEX_KEY = "history:index";
const REPORT_INDEX_KEY = "report:index";
const REPORT_RETRY_KEY = "report:index:retry";
const DAY_MS = 86400000;
export const HISTORY_RETENTION_DAYS = 100;
const INDEX_TTL = 60 * 60 * 24 * HISTORY_RETENTION_DAYS;
const REPORT_INDEX_MAX_KEYS = 10000;
const REPORT_PAGE_RETRY_MS = 60 * 60 * 1000;
const DAY_KEY_PATTERN = /^day:\d{4}-\d{2}-\d{2}$/;
const REPORT_KEY_PATTERN = /^report:\d{4}-\d{2}-\d{2}:.+$/;

function uniqueSorted(values, pattern, limit) {
  return [...new Set((Array.isArray(values) ? values : []).filter((value) =>
    typeof value === "string" && pattern.test(value)
  ))].sort((a, b) => b.localeCompare(a)).slice(0, limit);
}

function recentDayKeys(now = new Date()) {
  return Array.from({ length: HISTORY_RETENTION_DAYS }, (_, offset) => {
    const date = new Date(now.getTime() - offset * DAY_MS).toISOString().slice(0, 10);
    return "day:" + date;
  });
}

export async function getHistoryIndex(kv, now = new Date()) {
  const stored = await kv.get(DAY_INDEX_KEY, "json");
  const hasStoredIndex = Array.isArray(stored);
  let keys = uniqueSorted(stored, DAY_KEY_PATTERN, HISTORY_RETENTION_DAYS);

  // The index is new. Bootstrap it using deterministic date keys, not KV.list().
  // Persist even an empty array so an empty history is not rescanned on every read.
  if (!hasStoredIndex) {
    const candidates = recentDayKeys(now);
    const found = await Promise.all(candidates.map(async (key) => {
      const item = await kv.get(key, "json");
      return item ? key : null;
    }));
    keys = uniqueSorted(found.filter(Boolean), DAY_KEY_PATTERN, HISTORY_RETENTION_DAYS);
  }

  // Keep the latest pointer authoritative when a day write reaches KV before
  // its secondary index update, or when KV propagation is briefly delayed.
  const latest = await kv.get("latest", "json");
  if (latest?.date && /^\d{4}-\d{2}-\d{2}$/.test(latest.date)) {
    keys = uniqueSorted(["day:" + latest.date, ...keys], DAY_KEY_PATTERN, HISTORY_RETENTION_DAYS);
  }

  if (!hasStoredIndex) {
    await kv.put(DAY_INDEX_KEY, JSON.stringify(keys), { expirationTtl: INDEX_TTL });
  }
  return keys;
}

export async function rememberHistoryDay(kv, key, now = new Date()) {
  if (!DAY_KEY_PATTERN.test(key)) throw new TypeError("Expected a day:YYYY-MM-DD history key.");
  const keys = uniqueSorted([key, ...(await getHistoryIndex(kv, now))], DAY_KEY_PATTERN, HISTORY_RETENTION_DAYS);
  await kv.put(DAY_INDEX_KEY, JSON.stringify(keys), { expirationTtl: INDEX_TTL });
  return keys;
}

export async function readHistory(kv, days = 14, now = new Date()) {
  const requested = Number.parseInt(days, 10);
  const limit = Number.isFinite(requested) ? Math.max(1, Math.min(HISTORY_RETENTION_DAYS, requested)) : 14;
  const keys = await getHistoryIndex(kv, now);
  const rows = [];

  for (const key of keys) {
    if (rows.length >= limit) break;
    const item = await kv.get(key, "json");
    if (item) rows.push(item);
  }

  return rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

function normalizeReportIndex(value) {
  return {
    version: 1,
    complete: value?.complete === true,
    keys: uniqueSorted(value?.keys, REPORT_KEY_PATTERN, REPORT_INDEX_MAX_KEYS),
    cursor: typeof value?.cursor === "string" ? value.cursor : null,
    indexedAt: typeof value?.indexedAt === "string" ? value.indexedAt : null
  };
}

export async function getReportKeyIndex(kv, now = new Date()) {
  let index = normalizeReportIndex(await kv.get(REPORT_INDEX_KEY, "json"));
  if (index.complete) return { available: true, ...index, reason: null, retryAfter: null };

  const retryState = await kv.get(REPORT_RETRY_KEY, "json");
  const retryAfterMs = Date.parse(retryState?.retryAfter || "");
  if (Number.isFinite(retryAfterMs) && retryAfterMs > now.getTime()) {
    return {
      available: false,
      ...index,
      reason: retryState.reason || "report_index_backfill_deferred",
      retryAfter: retryState.retryAfter
    };
  }

  const keys = new Set(index.keys);
  let complete = false;
  let nextCursor = index.cursor || undefined;
  try {
    // One bounded list operation per backfill window. The cursor is retained
    // so large mission ledgers resume later instead of repeatedly scanning page 1.
    const page = await kv.list({ prefix: "report:", limit: 1000, cursor: nextCursor });
    for (const item of page.keys || []) {
      if (typeof item.name === "string" && REPORT_KEY_PATTERN.test(item.name)) keys.add(item.name);
    }
    complete = page.list_complete === true || !page.cursor;
    nextCursor = complete ? null : page.cursor;

    index = {
      version: 1,
      complete,
      keys: uniqueSorted([...keys], REPORT_KEY_PATTERN, REPORT_INDEX_MAX_KEYS),
      cursor: nextCursor,
      indexedAt: now.toISOString()
    };
    await kv.put(REPORT_INDEX_KEY, JSON.stringify(index), { expirationTtl: INDEX_TTL });

    if (!complete) {
      const retryAfter = new Date(now.getTime() + REPORT_PAGE_RETRY_MS).toISOString();
      await kv.put(REPORT_RETRY_KEY, JSON.stringify({ retryAfter, reason: "report_index_page_pending" }), { expirationTtl: Math.ceil(REPORT_PAGE_RETRY_MS / 1000) });
      return { available: false, ...index, reason: "report_index_page_pending", retryAfter };
    }

    return { available: true, ...index, reason: null, retryAfter: null };
  } catch (error) {
    const retryAfter = new Date(now.getTime() + 6 * 60 * 60 * 1000).toISOString();
    const reason = /list\(\).*limit exceeded|quota|rate.?limit/i.test(String(error?.message || error))
      ? "kv_list_quota_exceeded"
      : "report_index_backfill_unavailable";
    try {
      await kv.put(REPORT_RETRY_KEY, JSON.stringify({ retryAfter, reason }), { expirationTtl: 6 * 60 * 60 });
      if (index.keys.length) {
        await kv.put(REPORT_INDEX_KEY, JSON.stringify({ ...index, indexedAt: now.toISOString() }), { expirationTtl: INDEX_TTL });
      }
    } catch {}
    return { available: false, ...index, reason, retryAfter };
  }
}

export async function rememberReportKey(kv, key, now = new Date()) {
  if (!REPORT_KEY_PATTERN.test(key)) throw new TypeError("Expected a report:YYYY-MM-DD:… key.");
  const index = normalizeReportIndex(await kv.get(REPORT_INDEX_KEY, "json"));
  const keys = uniqueSorted([key, ...index.keys], REPORT_KEY_PATTERN, REPORT_INDEX_MAX_KEYS);
  await kv.put(REPORT_INDEX_KEY, JSON.stringify({
    ...index,
    keys,
    indexedAt: now.toISOString()
  }), { expirationTtl: INDEX_TTL });
  return { ...index, keys };
}

export const HISTORY_INDEX_KEY = DAY_INDEX_KEY;
export const REPORT_INDEX_NAME = REPORT_INDEX_KEY;
