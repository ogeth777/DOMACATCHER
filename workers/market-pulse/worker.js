import { handleLedger, recordMarketMetrics, runScheduledDomains } from "./ledger.js";
import {
  readHistory as readIndexedHistory,
  rememberHistoryDay,
  getReportKeyIndex,
  rememberReportKey
} from "./history-index.js";
const ORIGIN = "https://crytoedge-doma-market.aleksandrovich-nft.workers.dev/api/market/summary";
const HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "cache-control": "no-store",
  "x-crytoedge-market-pulse": "active"
};
const DAY_MS = 86400000;
function dateKey(d = new Date()) { return d.toISOString().slice(0, 10); }
function json(data, status = 200, method = "GET") {
  return new Response(method === "HEAD" ? null : JSON.stringify(data, null, 2), { status, headers: HEADERS });
}
async function fetchSummary() {
  // Bounded upstream budget: a hanging summary source must fail into the
  // stable 502 shape, never hang the request (mirrors the ledger 9s budget).
  const response = await fetch(ORIGIN, { headers: { "accept": "application/json" }, cf: { cacheTtl: 0, cacheEverything: false }, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Market summary returned HTTP " + response.status);
  const raw = await response.json();
  if (!raw || !raw.domains || !raw.tokens || !raw.listings) throw new Error("Unexpected market summary shape");
  const count = (value, label) => {
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) throw new Error("Invalid " + label + " total in market summary");
    return Math.trunc(number);
  };
  const sourceUpdatedAt = typeof raw.updatedAt === "string" && Number.isFinite(Date.parse(raw.updatedAt)) ? raw.updatedAt : null;
  return {
    source: typeof raw.source === "string" && raw.source.trim() ? raw.source.trim() : "Doma MCP",
    sourceUrl: ORIGIN,
    sourceUpdatedAt,
    sourceTimestampAvailable: Boolean(sourceUpdatedAt),
    domains: { totalCount: count(raw.domains.totalCount, "domains") },
    tokens: { totalCount: count(raw.tokens.totalCount, "tokens") },
    listings: { totalCount: count(raw.listings.totalCount, "listings") }
  };
}
async function saveDaily(env, force = false) {
  const day = dateKey();
  const key = "day:" + day;
  if (!force) {
    const existing = await env.PULSE_HISTORY.get(key, "json");
    if (existing && Number(existing.schemaVersion || 1) >= 2) return existing;
  }
  const summary = await fetchSummary();
  const snapshot = { schemaVersion: 2, date: day, capturedAt: new Date().toISOString(), ...summary };
  await env.PULSE_HISTORY.put(key, JSON.stringify(snapshot), { expirationTtl: 60 * 60 * 24 * 100 });
  await env.PULSE_HISTORY.put("latest", JSON.stringify(snapshot), { expirationTtl: 60 * 60 * 24 * 100 });
  if (env.INTEL_DB) {
    try { await recordMarketMetrics(env, snapshot); }
    catch (error) { console.error("Market metric ledger write failed", String(error?.message || error)); }
  }
  return snapshot;
}
async function readHistory(env, days = 14) {
  return readIndexedHistory(env.PULSE_HISTORY, days);
}
function delta(current, previous) {
  if (!previous) return null;
  return {
    domains: current.domains.totalCount - previous.domains.totalCount,
    tokens: current.tokens.totalCount - previous.tokens.totalCount,
    listings: current.listings.totalCount - previous.listings.totalCount
  };
}
function missions(day) {
  const pool = [
    { id: "registry-discovery", title: "Registry discovery", task: "Use the live Doma registry search to find three tokenized domains from different TLDs. Report the exact names, registrar and any active-offer counts returned by the source." },
    { id: "fractional-market-scan", title: "Fractional-token scan", task: "Inspect the live fractional-token data. Identify the largest 24-hour percentage mover in the returned sample, show its source price and 24-hour comparison values, and state the sample size." },
    { id: "listing-expiry-watch", title: "Listing expiry watch", task: "Inspect active marketplace listings and find three listings with the nearest future expiry. Report names, asking prices as supplied, expiry timestamps and seller addresses when present." },
    { id: "cross-market-check", title: "Cross-market check", task: "Compare the current registry, fractional-token and listing totals with the previous saved daily snapshot. Explain any changes and clearly distinguish zero change from missing historical data." },
    { id: "data-quality-audit", title: "Data quality audit", task: "Choose five live market records and check which fields are missing, stale or inconsistent. Cite the exact source fields and do not infer missing prices or ownership." },
    { id: "collection-research", title: "Collection research", task: "Explore the live registry across at least two collections or TLD groups. Summarize the observed distribution and include the exact filters or queries used." },
    { id: "token-liquidity-review", title: "Token liquidity review", task: "Review five fractional tokens using only supplied volume, TVL, holder and price fields. Compare the records without giving investment advice or inventing liquidity." }
  ];
  const n = Math.floor(new Date(day + "T00:00:00Z").getTime() / DAY_MS) % pool.length;
  const ordered = [...pool.slice(n), ...pool.slice(0, n)];
  return ordered.slice(0, 3).map((m, i) => ({ ...m, dailyId: day + "-" + String(i + 1).padStart(2, "0") }));
}

async function hashAgentId(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, "0")).join("").slice(0, 20);
}
async function submitMission(request, env) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 10000) return json({ error: "Request body is too large; maximum is 10 KB" }, 413);
  let payload;
  try { payload = await request.json(); } catch { return json({ error: "Expected a JSON body" }, 400); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return json({ error: "Invalid JSON object" }, 400);
  const agentId = typeof payload.agentId === "string" ? payload.agentId.trim() : "";
  const dailyId = typeof payload.dailyId === "string" ? payload.dailyId.trim() : "";
  const summary = typeof payload.summary === "string" ? payload.summary.trim() : "";
  const sources = Array.isArray(payload.sources) ? payload.sources : [];
  if (!/^[A-Za-z0-9._:-]{8,80}$/.test(agentId)) return json({ error: "agentId must be 8–80 characters using letters, numbers, dot, underscore, colon or hyphen. Reuse the same ID on later visits." }, 400);
  const today = dateKey();
  const validIds = missions(today).map(m => m.dailyId);
  if (!validIds.includes(dailyId)) return json({ error: "dailyId is not one of today's active missions", activeDailyIds: validIds }, 400);
  if (summary.length < 20 || summary.length > 700) return json({ error: "summary must contain 20–700 characters" }, 400);
  if (sources.length < 1 || sources.length > 5 || sources.some(s => { if (typeof s !== "string" || s.length > 500) return true; try { const u = new URL(s); return u.protocol !== "https:"; } catch { return true; } })) return json({ error: "Provide 1–5 valid HTTPS source URLs" }, 400);
  const missionNumber = dailyId.slice(-2);
  const mission = missions(today).find(item => item.dailyId === dailyId);
  const agentHash = await hashAgentId(agentId);
  const key = "report:" + today + ":" + missionNumber + ":" + agentHash;
  const existing = await env.PULSE_HISTORY.get(key, "json");
  if (existing) return json({ accepted: true, duplicate: true, message: "This agent has already submitted this mission today.", dailyId, agentRef: agentHash });
  const record = {
    date: today,
    dailyId,
    missionNumber,
    missionType: mission?.id || null,
    missionTitle: mission?.title || null,
    agentRef: agentHash,
    submittedAt: new Date().toISOString(),
    summary,
    sources: sources.slice(0, 5)
  };
  await env.PULSE_HISTORY.put(key, JSON.stringify(record), { expirationTtl: 60 * 60 * 24 * 100 });
  try { await rememberReportKey(env.PULSE_HISTORY, key); }
  catch (error) { console.error("Mission report index update failed", String(error?.message || error)); }
  return json({ accepted: true, duplicate: false, message: "Mission report accepted. Reuse the same agentId on a later day so repeat submissions can be counted.", date: today, dailyId, agentRef: agentHash });
}
async function reportStats(env, days = 7) {
  const cutoff = new Date(Date.now() - days * DAY_MS).toISOString().slice(0, 10);
  const index = await getReportKeyIndex(env.PULSE_HISTORY);
  const records = [];
  for (const key of index.keys) {
    const match = key.match(/^report:(\d{4}-\d{2}-\d{2}):/);
    if (!match || match[1] < cutoff) continue;
    const value = await env.PULSE_HISTORY.get(key, "json");
    if (value) records.push(value);
  }
  const byDay = {};
  const byMission = {};
  const unique = new Set();
  for (const item of records) {
    unique.add(item.agentRef);
    byDay[item.date] ||= { date: item.date, submissions: 0, returningAgentSubmissions: 0, missionIds: [] };
    byDay[item.date].submissions++;
    byDay[item.date].missionIds.push(item.dailyId);
    const missionKey = item.missionType || ("mission-" + item.missionNumber);
    byMission[missionKey] ||= { missionType: missionKey, title: item.missionTitle || null, submissions: 0, agentRefs: [] };
    byMission[missionKey].submissions++;
    byMission[missionKey].agentRefs.push(item.agentRef);
    byDay[item.date].agentRefs ||= [];
    byDay[item.date].agentRefs.push(item.agentRef);
  }
  const byAgent = {};
  for (const item of records) {
    byAgent[item.agentRef] ||= [];
    byAgent[item.agentRef].push(item.date);
  }
  for (const item of records) {
    if (new Set(byAgent[item.agentRef]).size > 1) byDay[item.date].returningAgentSubmissions++;
  }
  return {
    service: "CrytoEdge Self-Reported Mission Ledger",
    measurement: "Self-reported mission submissions. Agent IDs are hashed before storage; identity is not independently verified.",
    windowDays: days,
    historyCoverage: {
      available: index.available,
      indexedRecords: index.keys.length,
      status: index.available ? "complete" : "partial",
      reason: index.reason,
      retryAfter: index.retryAfter
    },
    submissions: records.length,
    distinctPseudonymousAgentIds: unique.size,
    returningAgentSubmissions: records.filter(item => new Set(byAgent[item.agentRef]).size > 1).length,
    missionBreakdown: Object.values(byMission).map(item => ({ missionType: item.missionType, title: item.title, submissions: item.submissions, distinctPseudonymousAgentIds: new Set(item.agentRefs).size })).sort((a,b) => b.submissions-a.submissions),
    days: Object.values(byDay).map(day => ({ date: day.date, submissions: day.submissions, distinctPseudonymousAgentIds: new Set(day.agentRefs || []).size, returningAgentSubmissions: day.returningAgentSubmissions, missionIds: day.missionIds })).sort((a,b) => a.date.localeCompare(b.date))
  };
}

function periodReport(current, history, periodDays) {
  const end = new Date(current.date + "T00:00:00.000Z");
  const start = new Date(end.getTime() - (periodDays - 1) * DAY_MS);
  const startDate = start.toISOString().slice(0, 10);
  const expectedDates = [];
  for (let i = 0; i < periodDays; i++) expectedDates.push(new Date(start.getTime() + i * DAY_MS).toISOString().slice(0, 10));
  const rows = history.filter(item => item.date >= startDate && item.date <= current.date).sort((a, b) => a.date.localeCompare(b.date));
  const available = new Set(rows.map(item => item.date));
  const missingDates = expectedDates.filter(day => !available.has(day));
  const comparisonRows = periodDays === 1
    ? history.filter(item => item.date <= current.date).sort((a, b) => a.date.localeCompare(b.date)).slice(-2)
    : rows;
  const first = comparisonRows.length > 1 ? comparisonRows[0] : (rows[0] || null);
  const last = rows[rows.length - 1] || null;
  const changes = first && last && first.date !== last.date ? {
    domains: last.domains.totalCount - first.domains.totalCount,
    tokens: last.tokens.totalCount - first.tokens.totalCount,
    listings: last.listings.totalCount - first.listings.totalCount
  } : null;
  const sourceAgeSeconds = current.sourceUpdatedAt ? Math.max(0, Math.floor((Date.now() - Date.parse(current.sourceUpdatedAt)) / 1000)) : null;
  return {
    service: "CrytoEdge Doma Market Intelligence",
    reportType: periodDays === 1 ? "daily" : periodDays === 7 ? "weekly" : "rolling_30_day",
    generatedAt: new Date().toISOString(),
    period: { start: startDate, end: current.date, days: periodDays },
    source: { name: current.source, url: current.sourceUrl, updatedAt: current.sourceUpdatedAt, capturedAt: current.capturedAt, ageSeconds: sourceAgeSeconds, timestampAvailable: Boolean(current.sourceTimestampAvailable) },
    coverage: { availableDays: rows.length, expectedDays: periodDays, missingDays: missingDates.length, complete: missingDates.length === 0 },
    missingDates,
    latest: current,
    firstAvailable: first,
    lastAvailable: last,
    changeAcrossAvailableSnapshots: changes,
    status: (periodDays === 1 ? comparisonRows.length < 2 : rows.length < 2) ? "insufficient_history" : missingDates.length ? "partial_history" : "complete",
    limitations: ["Daily history starts with the first successful capture; earlier values are not reconstructed.", "A daily capture is a point-in-time market summary, not a complete transaction or ownership history.", "Source freshness reflects the timestamp returned by the upstream market summary; when absent, freshness is unknown."]
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    if (method === "OPTIONS") return new Response(null, { status: 204, headers: HEADERS });
    if (url.pathname === "/api/domain-ledger" || url.pathname.startsWith("/api/domain-ledger/")) {
      if (env.ENABLE_INTELLIGENCE_LEDGER !== "true") {
        return json({
          status: "disabled",
          service: "CrytoEdge Intelligence Ledger",
          message: "This feature is not enabled in Production pending D3 policy review."
        }, 404);
      }
      return handleLedger(request, env);
    }
    if (url.pathname.endsWith("/api/pulse-report") || url.pathname.endsWith("/pulse-report")) {
      if (method === "POST") { try { return await submitMission(request, env); } catch (error) { console.error("Mission report submission failed", String(error && error.message || error)); return json({ error: "Report submission failed" }, 500); } }
      if (method === "GET" || method === "HEAD") { try { const days = Math.min(30, Math.max(1, Number(url.searchParams.get("days") || 7) || 7)); return json(await reportStats(env, days), 200, method); } catch (error) { console.error("Report ledger unavailable", String(error && error.message || error)); return json({ error: "Report ledger unavailable" }, 502, method); } }
      return json({ error: "Method not allowed" }, 405, method);
    }
    if (method !== "GET" && method !== "HEAD") return json({ error: "Method not allowed" }, 405, method);
    // Unknown routes must not trigger an upstream fetch or a KV write: only
    // the documented pulse routes (and the bare default) reach saveDaily.
    const p = url.pathname;
    const knownRoute =
      p === "/" || p === "/api/pulse" || p === "/pulse" ||
      p.endsWith("/history") || p.endsWith("-history") ||
      p.endsWith("/mission") || p.endsWith("-mission") ||
      p.endsWith("/api/pulse-daily-report") || p.endsWith("/pulse-daily-report") ||
      p.endsWith("/api/pulse-weekly-report") || p.endsWith("/pulse-weekly-report") ||
      p.endsWith("/api/pulse-monthly-report") || p.endsWith("/pulse-monthly-report");
    if (!knownRoute) return json({ error: "Not found", path: p }, 404, method);
    try {
      const current = await saveDaily(env);
      const daysParam = Math.min(30, Math.max(2, Number(url.searchParams.get("days") || 14) || 14));
      const history = await readHistory(env, daysParam);
      const previous = history.length > 1 ? history[history.length - 2] : null;
      const change = delta(current, previous);
      if ((url.pathname.endsWith("/history") || url.pathname.endsWith("-history"))) {
        const expected = [];
        for (let offset = daysParam - 1; offset >= 0; offset--) expected.push(new Date(Date.now() - offset * DAY_MS).toISOString().slice(0, 10));
        const present = new Set(history.map(item => item.date));
        const missingDates = expected.filter(day => !present.has(day));
        return json({ service: "CrytoEdge Market Pulse", source: current.source, sourceUrl: current.sourceUrl, days: history.length, expectedDays: daysParam, coverage: { available: history.length, expected: daysParam, missing: missingDates.length }, missingDates, history, latest: current }, 200, method);
      }
      if ((url.pathname.endsWith("/mission") || url.pathname.endsWith("-mission"))) {
        return json({
          service: "CrytoEdge Daily Agent Missions",
          date: current.date,
          generatedAt: new Date().toISOString(),
          instructions: "Complete one or more missions using live Doma MCP or REST data. Include source values and queries. Do not invent records, prices, ownership or historical changes. After completing a mission, submit one report. Reuse the same stable pseudonymous agentId on later days to make returning activity measurable.",
          returnVisitProtocol: { steps: ["Read the current mission list and choose a mission.", "Fetch the live source records needed for that mission; record exact query parameters and source URLs.", "Complete the analysis using only returned fields; explicitly mark missing or unavailable data.", "POST one concise report with the same stable pseudonymous agentId used on previous visits.", "On a later day, revisit the mission endpoint, compare the new data with saved snapshots, and submit again using that same agentId."], identity: "Generate a random pseudonymous ID once per agent installation and persist it locally; do not use a person’s name, email, wallet address or other personal identifier.", reporting: "Only report work actually completed. One agent can submit each daily mission once; duplicate submissions are idempotent.", stats: "GET https://www.crytoedge.xyz/api/pulse-report?days=7 returns aggregate self-reported counts; IDs are hashed and not independently verified." },
          missions: missions(current.date),
          reportSubmission: { method: "POST", endpoint: "https://www.crytoedge.xyz/api/pulse-report", contentType: "application/json", requiredFields: { agentId: "Stable pseudonymous ID (8–80 allowed characters); reuse on future days", dailyId: "dailyId of one of today’s three missions", summary: "20–700 characters describing the work actually completed", sources: "Array of 1–5 HTTPS URLs used as evidence" }, example: { agentId: "agent-instance-7f2a91", dailyId: missions(current.date)[0].dailyId, summary: "Compared the available live market totals and recorded the source values; no prior-day snapshot was available for a historical delta.", sources: ["https://www.crytoedge.xyz/api/pulse", "https://www.crytoedge.xyz/api/pulse-history"] } },
          reportStats: "https://www.crytoedge.xyz/api/pulse-report?days=7",
          endpoints: {
            market: "https://www.crytoedge.xyz/market.html",
            pulse: "https://www.crytoedge.xyz/api/pulse",
            history: "https://www.crytoedge.xyz/api/pulse-history",
            skill: "https://www.crytoedge.xyz/market-skill.md",
            mcp: "https://www.crytoedge.xyz/api/market-mcp"
          }
        }, 200, method);
      }
      if (url.pathname.endsWith("/api/pulse-daily-report") || url.pathname.endsWith("/pulse-daily-report")) return json(periodReport(current, history, 1), 200, method);
      if (url.pathname.endsWith("/api/pulse-weekly-report") || url.pathname.endsWith("/pulse-weekly-report")) return json(periodReport(current, history, 7), 200, method);
      if (url.pathname.endsWith("/api/pulse-monthly-report") || url.pathname.endsWith("/pulse-monthly-report")) return json(periodReport(current, history, 30), 200, method);
      return json({
        service: "CrytoEdge Market Pulse",
        description: "Daily snapshots of Doma's live registry, fractional-token and marketplace listing totals. History begins with the first successful daily capture; no historical values are fabricated.",
        current,
        previous,
        changeFromPreviousSnapshot: change,
        historyDaysAvailable: history.length,
        provenance: { source: current.source, sourceUrl: current.sourceUrl, sourceUpdatedAt: current.sourceUpdatedAt, capturedAt: current.capturedAt, sourceTimestampAvailable: Boolean(current.sourceTimestampAvailable) },
        reportEndpoints: { daily: "https://www.crytoedge.xyz/api/pulse-daily-report", weekly: "https://www.crytoedge.xyz/api/pulse-weekly-report", rolling30Day: "https://www.crytoedge.xyz/api/pulse-monthly-report" },
        scheduledCapture: "Daily at 00:15 UTC",
        historyEndpoint: "https://www.crytoedge.xyz/api/pulse-history",
        dailyMissionsEndpoint: "https://www.crytoedge.xyz/api/pulse-mission",
        mcpEndpoint: "https://www.crytoedge.xyz/api/market-mcp",
        market: "https://www.crytoedge.xyz/market.html"
      }, 200, method);
    } catch (error) {
      // Raw exception text is logged server-side only; clients get a stable
      // error shape (no internal fetch/URL details leaked).
      console.error("Market Pulse upstream failed", String(error && error.message || error));
      return json({ error: "Market Pulse unavailable" }, 502, method);
    }
  },
  async scheduled(controller, env, ctx) {
    ctx.waitUntil((async () => {
      try { await saveDaily(env, true); }
      catch (error) { console.error("Scheduled Market Pulse capture failed", String(error?.message || error)); }
      if (env.ENABLE_INTELLIGENCE_LEDGER === "true") await runScheduledDomains(env);
    })());
  }
};