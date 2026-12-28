import assert from "node:assert/strict";
import {
  getHistoryIndex,
  readHistory,
  rememberHistoryDay,
  getReportKeyIndex,
  rememberReportKey,
  HISTORY_INDEX_KEY,
  REPORT_INDEX_NAME,
  HISTORY_RETENTION_DAYS
} from "../workers/market-pulse/history-index.js";

class MemoryKV {
  constructor(entries = {}) {
    this.data = new Map(Object.entries(entries));
    this.gets = 0; this.puts = 0; this.lists = 0;
    this.listFails = false;
  }
  async get(key, type) {
    this.gets++;
    const value = this.data.get(key);
    if (value === undefined) return null;
    if (type === "json") return typeof value === "string" ? JSON.parse(value) : structuredClone(value);
    return String(value);
  }
  async put(key, value, options = {}) {
    this.puts++;
    this.data.set(key, String(value));
    this.lastPutOptions = options;
  }
  async delete(key) { this.data.delete(key); }
  async list({ prefix, limit, cursor }) {
    this.lists++;
    if (this.listFails) throw new Error("KV list() limit exceeded for the day.");
    const keys = [...this.data.keys()].filter((key) => key.startsWith(prefix)).sort();
    const offset = cursor ? Number(cursor) : 0;
    const page = keys.slice(offset, offset + limit).map((name) => ({ name }));
    const next = offset + page.length;
    return { keys: page, list_complete: next >= keys.length, cursor: next < keys.length ? String(next) : undefined };
  }
}

const now = new Date("2026-12-29T00:00:00.000Z");
const date = (offset) => new Date(now.getTime() - offset * 86400000).toISOString().slice(0, 10);
const snapshot = (offset) => ({
  schemaVersion: 2, date: date(offset),
  capturedAt: new Date(now.getTime() - offset * 86400000).toISOString(),
  source: "Doma MCP",
  domains: { totalCount: 1000 - offset },
  tokens: { totalCount: 2000 - offset },
  listings: { totalCount: 3000 - offset }
});

// Daily snapshot reads bootstrap through deterministic get() calls and never call list().
const kv = new MemoryKV({
  ["day:" + date(0)]: JSON.stringify(snapshot(0)),
  ["day:" + date(1)]: JSON.stringify(snapshot(1)),
  ["day:" + date(3)]: JSON.stringify(snapshot(3)),
  latest: JSON.stringify(snapshot(0))
});
const history = await readHistory(kv, 3, now);
assert.deepEqual(history.map((item) => item.date), [date(3), date(1), date(0)]);
assert.ok(kv.data.has(HISTORY_INDEX_KEY));
assert.equal(kv.lists, 0);
const firstListGetCount = kv.gets;
const secondHistory = await readHistory(kv, 2, now);
assert.deepEqual(secondHistory.map((item) => item.date), [date(1), date(0)]);
assert.ok(kv.gets - firstListGetCount <= 4, "indexed reads should not rescan 100 possible days");
await rememberHistoryDay(kv, "day:" + date(2), now);
assert.ok((await getHistoryIndex(kv, now)).includes("day:" + date(2)));
assert.equal(kv.lastPutOptions.expirationTtl, HISTORY_RETENTION_DAYS * 86400);

// Mission report index backfills once, then serves reports from KV get() only.
const reportKv = new MemoryKV({
  ["report:" + date(0) + ":alpha"]: JSON.stringify({ date: date(0), agentRef: "a1" }),
  ["report:" + date(1) + ":beta"]: JSON.stringify({ date: date(1), agentRef: "a2" })
});
const reportIndex = await getReportKeyIndex(reportKv, now);
assert.equal(reportIndex.available, true);
assert.equal(reportIndex.keys.length, 2);
assert.equal(reportKv.lists, 1);
await rememberReportKey(reportKv, "report:" + date(0) + ":gamma", now);
const cachedReportIndex = await getReportKeyIndex(reportKv, now);
assert.equal(cachedReportIndex.available, true);
assert.ok(cachedReportIndex.keys.includes("report:" + date(0) + ":gamma"));
assert.equal(reportKv.lists, 1, "completed report index should not re-list KV");
assert.equal(reportKv.data.has(REPORT_INDEX_NAME), true);

// Large report ledgers resume from a stored KV cursor without repeating the first page.
const largeEntries = {};
for (let n = 0; n < 1001; n++) {
  const name = "report:" + date(0) + ":item-" + String(n).padStart(4, "0");
  largeEntries[name] = JSON.stringify({ date: date(0), agentRef: "a" + n });
}
const largeKv = new MemoryKV(largeEntries);
const firstPage = await getReportKeyIndex(largeKv, now);
assert.equal(firstPage.available, false);
assert.equal(firstPage.reason, "report_index_page_pending");
assert.equal(firstPage.keys.length, 1000);
assert.ok(firstPage.cursor);
const listsAfterFirstPage = largeKv.lists;
const stillCoolingDown = await getReportKeyIndex(largeKv, new Date(now.getTime() + 1000));
assert.equal(stillCoolingDown.available, false);
assert.equal(largeKv.lists, listsAfterFirstPage, "the page cooldown prevents repeated index scans");
const secondPage = await getReportKeyIndex(largeKv, new Date(now.getTime() + 60 * 60 * 1000 + 1));
assert.equal(secondPage.available, true);
assert.equal(secondPage.keys.length, 1001);
assert.equal(largeKv.lists, 2, "the next page resumes after the saved cursor");

// If the daily KV list quota has been exhausted, callers get an explicit partial state
// and subsequent calls respect the retry cooldown instead of hammering list().
const limitedKv = new MemoryKV();
limitedKv.listFails = true;
const unavailable = await getReportKeyIndex(limitedKv, now);
assert.equal(unavailable.available, false);
assert.equal(unavailable.reason, "kv_list_quota_exceeded");
assert.ok(unavailable.retryAfter);
const listsAfterFailure = limitedKv.lists;
const unavailableAgain = await getReportKeyIndex(limitedKv, new Date(now.getTime() + 1000));
assert.equal(unavailableAgain.available, false);
assert.equal(limitedKv.lists, listsAfterFailure, "backfill cooldown must prevent repeated quota-consuming list calls");

console.log("Market Pulse KV index tests passed: daily get()-only history, cursor-resumed report backfill, indexed reads and quota-aware cooldown.");
