const $ = (id) => document.getElementById(id);
const number = (value) => Number.isFinite(Number(value)) ? new Intl.NumberFormat("en-US").format(Number(value)) : "—";
const dateTime = (value) => { const date = new Date(value); return Number.isFinite(date.getTime()) ? date.toLocaleString() : "Timestamp unavailable"; };
async function getJson(path) {
  const response = await fetch(path, { headers: { accept: "application/json" }, cache: "no-store" });
  const body = await response.text(); let data;
  try { data = JSON.parse(body); } catch { throw new Error(path + " returned invalid JSON (HTTP " + response.status + ")"); }
  if (!response.ok) throw new Error(path + " returned HTTP " + response.status + ": " + (data.error || "request failed"));
  return data;
}
function setText(id, value) { const node = $(id); if (node) node.textContent = String(value ?? ""); }
function metric(name, value, note) { setText(name + "-total", number(value)); setText(name + "-note", note); }
function appendCell(row, value) { const cell = document.createElement("td"); cell.textContent = String(value ?? ""); row.appendChild(cell); }
function renderHistory(history) {
  const rows = $("history-rows"); rows.replaceChildren();
  if (!history.length) { const row = document.createElement("tr"); const cell = document.createElement("td"); cell.colSpan = 4; cell.textContent = "No successful daily captures yet"; row.appendChild(cell); rows.appendChild(row); return; }
  for (const snapshot of history.slice().reverse()) { const row = document.createElement("tr"); appendCell(row, snapshot.date); appendCell(row, number(snapshot.domains?.totalCount)); appendCell(row, number(snapshot.tokens?.totalCount)); appendCell(row, number(snapshot.listings?.totalCount)); rows.appendChild(row); }
}
function renderBars(history) {
  const root = $("weekly-bars"); root.replaceChildren(); if (!history.length) return;
  const last = history[history.length - 1];
  for (const key of ["domains", "tokens", "listings"]) {
    const value = Number(last[key]?.totalCount || 0), max = Math.max(1, ...history.map(item => Number(item[key]?.totalCount || 0)));
    const row = document.createElement("div"); row.className = "bar-row";
    const label = document.createElement("span"); label.textContent = key[0].toUpperCase() + key.slice(1);
    const track = document.createElement("div"); track.className = "bar-track";
    const fill = document.createElement("div"); fill.className = "bar-fill"; fill.style.width = Math.max(1, value / max * 100) + "%"; track.appendChild(fill);
    const amount = document.createElement("span"); amount.className = "bar-value"; amount.textContent = number(value);
    row.append(label, track, amount); root.appendChild(row);
  }
}
function renderMissions(items) {
  const root = $("missions"); root.replaceChildren();
  if (!items.length) { const card = document.createElement("article"); card.className = "mission"; const p = document.createElement("p"); p.textContent = "No daily missions were returned by the source."; card.appendChild(p); root.appendChild(card); return; }
  for (const item of items) {
    const card = document.createElement("article"); card.className = "mission";
    const title = document.createElement("h3"); title.textContent = String(item.title || item.id || "Research mission");
    const task = document.createElement("p"); task.textContent = String(item.task || "Open the mission endpoint for the full task.");
    const meta = document.createElement("div"); meta.className = "meta"; meta.textContent = "Mission ID: " + String(item.dailyId || item.id || "not supplied");
    card.append(title, task, meta); root.appendChild(card);
  }
}
function formatDelta(value) { const n = Number(value); return Number.isFinite(n) ? (n > 0 ? "+" : "") + number(n) : "not available"; }
function renderDaily(pulse, summary) {
  const current = pulse.current; if (!current) throw new Error("Pulse response did not include a current snapshot");
  setText("daily-captured", "Captured " + dateTime(current.capturedAt));
  const parts = ["Domains: " + number(current.domains?.totalCount), "tokens: " + number(current.tokens?.totalCount), "listings: " + number(current.listings?.totalCount)];
  const changes = pulse.changeFromPreviousSnapshot;
  if (pulse.previous && changes) for (const key of ["domains", "tokens", "listings"]) parts.push(key + " change: " + formatDelta(changes[key]));
  else parts.push("No earlier successful daily snapshot is available, so no historical delta is estimated.");
  parts.push("Source: " + String(current.source || "Doma MCP") + ".");
  parts.push("Source updated: " + (current.sourceUpdatedAt ? dateTime(current.sourceUpdatedAt) : "timestamp not supplied") + ".");
  if (summary?.updatedAt) parts.push("Live market query timestamp: " + dateTime(summary.updatedAt) + ".");
  setText("daily-report", parts.join(" "));
}
function renderPeriodReport(id, report, label) {
  if (!report) { setText(id, label + " report is currently unavailable."); return; }
  const coverage = report.coverage || {}, first = report.firstAvailable, last = report.lastAvailable;
  const parts = ["Observed interval: " + (report.period?.start || "unknown") + " to " + (report.period?.end || "unknown") + ".", "Coverage: " + number(coverage.availableDays) + "/" + number(coverage.expectedDays) + " daily captures."];
  if (report.changeAcrossAvailableSnapshots && first && last) {
    for (const key of ["domains", "tokens", "listings"]) parts.push(key + ": " + number(first[key]?.totalCount) + " → " + number(last[key]?.totalCount) + " (" + formatDelta(report.changeAcrossAvailableSnapshots[key]) + ").");
  } else parts.push("Not enough distinct snapshots exist to calculate a historical change.");
  if (coverage.missingDays > 0) parts.push(number(coverage.missingDays) + " day(s) are missing; no values have been estimated.");
  if (report.source) parts.push("Source capture: " + dateTime(report.source.capturedAt) + "; upstream update: " + (report.source.updatedAt ? dateTime(report.source.updatedAt) : "unknown") + ".");
  setText(id, parts.join(" "));
}
async function main() {
  const requests = await Promise.allSettled([
    getJson("/api/pulse"), getJson("/api/pulse-history?days=30"), getJson("/api/pulse-mission"),
    getJson("/api/pulse-report?days=7"), getJson("/api/market/summary"),
    getJson("/api/pulse-weekly-report?days=7"), getJson("/api/pulse-monthly-report?days=30"),
    getJson("/api/pulse-daily-report?days=2")
  ]);
  const [pulseResult, historyResult, missionResult, ledgerResult, summaryResult, weeklyResult, monthlyResult, dailyResult] = requests;
  const errors = [];
  if (pulseResult.status === "fulfilled") {
    const pulse = pulseResult.value;
    for (const key of ["domains", "tokens", "listings"]) metric(key, pulse.current?.[key]?.totalCount, "Source: " + (pulse.current?.source || "Doma MCP"));
    renderDaily(pulse, summaryResult.status === "fulfilled" ? summaryResult.value : null);
  } else errors.push("Pulse: " + pulseResult.reason.message);
  if (historyResult.status === "fulfilled") {
    const history = historyResult.value, rows = Array.isArray(history.history) ? history.history : [];
    renderHistory(rows); renderBars(rows);
    setText("history-count", rows.length + " successful daily capture" + (rows.length === 1 ? "" : "s"));
    if (history.coverage) setText("history-coverage", "Coverage: " + number(history.coverage.available) + "/" + number(history.coverage.expected) + " days · " + number(history.coverage.missing) + " missing");
  } else errors.push("History: " + historyResult.reason.message);
  if (weeklyResult.status === "fulfilled") renderPeriodReport("weekly-report", weeklyResult.value, "Weekly");
  else { setText("weekly-report", "Weekly report unavailable: " + weeklyResult.reason.message); errors.push("Weekly report: " + weeklyResult.reason.message); }
  if (monthlyResult.status === "fulfilled") renderPeriodReport("monthly-report", monthlyResult.value, "Rolling 30-day");
  else { setText("monthly-report", "30-day report unavailable: " + monthlyResult.reason.message); errors.push("30-day report: " + monthlyResult.reason.message); }
  if (dailyResult.status === "fulfilled") {
    const report = dailyResult.value;
    setText("daily-provenance", "Daily report status: " + String(report.status || "unknown") + " · upstream timestamp " + (report.source?.timestampAvailable ? "available" : "not supplied"));
  } else { setText("daily-provenance", "Daily report metadata unavailable."); errors.push("Daily report: " + dailyResult.reason.message); }
  if (missionResult.status === "fulfilled") renderMissions(missionResult.value.missions || []);
  else errors.push("Missions: " + missionResult.reason.message);
  if (ledgerResult.status === "fulfilled") {
    const ledger = ledgerResult.value; setText("ledger-status", "Available");
    setText("ledger-report", number(ledger.submissions) + " self-reported submissions across " + number(ledger.distinctPseudonymousAgentIds) + " pseudonymous agent IDs in the selected window.");
  } else { setText("ledger-status", "Unavailable"); setText("ledger-report", "The report ledger could not be loaded: " + ledgerResult.reason.message + ". This does not affect the source-backed market snapshot."); errors.push("Report ledger: " + ledgerResult.reason.message); }
  if (summaryResult.status === "rejected") errors.push("Live market summary: " + summaryResult.reason.message);
  setText("status-text", errors.length ? "Partial source availability · " + errors.length + " issue(s)" : "All report sources responded successfully");
  if (errors.length) $("status").style.borderColor = "rgba(251,191,36,.45)";
}
main().catch(error => { setText("status-text", "Report rendering failed: " + error.message); $("status").style.borderColor = "rgba(248,113,113,.5)"; });
