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
    const meta = document.createElement("div"); meta.className = "meta"; meta.textContent = "Mission ID: " + String(item.id || "not supplied");
    card.append(title, task, meta); root.appendChild(card);
  }
}
function renderDaily(pulse, summary) {
  const current = pulse.current; if (!current) throw new Error("Pulse response did not include a current snapshot");
  setText("daily-captured", "Captured " + dateTime(current.capturedAt));
  const parts = ["domains: " + number(current.domains?.totalCount), "tokens: " + number(current.tokens?.totalCount), "listings: " + number(current.listings?.totalCount)];
  if (pulse.previous) { const changes = pulse.changeFromPreviousSnapshot || {}; for (const key of ["domains", "tokens", "listings"]) { const delta = Number(changes[key]); parts.push(key + " change: " + (Number.isFinite(delta) ? (delta > 0 ? "+" : "") + number(delta) : "not comparable")); } }
  else parts.push("No earlier successful daily snapshot is available, so no historical delta is estimated.");
  parts.push("Source: " + String(current.source || "Doma MCP") + ".");
  if (summary?.updatedAt) parts.push("Live market query timestamp: " + dateTime(summary.updatedAt) + ".");
  setText("daily-report", parts.join(" "));
}
function renderWeekly(history) {
  setText("weekly-count", history.length + " successful daily capture" + (history.length === 1 ? "" : "s"));
  if (history.length < 2) { setText("weekly-report", "Only " + history.length + " successful daily capture(s) are available. A weekly change will be shown after at least two dated snapshots exist; missing days are not filled with estimates."); return; }
  const first = history[0], last = history[history.length - 1], parts = ["Observed interval: " + first.date + " to " + last.date + "."];
  for (const key of ["domains", "tokens", "listings"]) { const delta = Number(last[key]?.totalCount || 0) - Number(first[key]?.totalCount || 0); parts.push(key + ": " + number(first[key]?.totalCount) + " → " + number(last[key]?.totalCount) + " (" + (delta > 0 ? "+" : "") + number(delta) + ")."); }
  setText("weekly-report", parts.join(" "));
}
async function main() {
  const requests = await Promise.allSettled([getJson("/api/pulse"),getJson("/api/pulse-history?days=7"),getJson("/api/pulse-mission"),getJson("/api/pulse-report?days=7"),getJson("/api/market/summary")]);
  const [pulseResult, historyResult, missionResult, ledgerResult, summaryResult] = requests, errors = [];
  if (pulseResult.status === "fulfilled") { const pulse = pulseResult.value; for (const key of ["domains","tokens","listings"]) metric(key,pulse.current?.[key]?.totalCount,"Source: "+(pulse.current?.source||"Doma MCP")); renderDaily(pulse,summaryResult.status==="fulfilled"?summaryResult.value:null); }
  else errors.push("Pulse: "+pulseResult.reason.message);
  if (historyResult.status === "fulfilled") { const history=Array.isArray(historyResult.value.history)?historyResult.value.history:[]; renderHistory(history); renderBars(history); renderWeekly(history); }
  else errors.push("History: "+historyResult.reason.message);
  if (missionResult.status === "fulfilled") renderMissions(missionResult.value.missions||[]); else errors.push("Missions: "+missionResult.reason.message);
  if (ledgerResult.status === "fulfilled") { const ledger=ledgerResult.value; setText("ledger-status","Available"); setText("ledger-report",number(ledger.submissions)+" self-reported submissions across "+number(ledger.distinctPseudonymousAgentIds)+" pseudonymous agent IDs in the selected window."); }
  else { setText("ledger-status","Unavailable"); setText("ledger-report","The report ledger could not be loaded: "+ledgerResult.reason.message+". This does not affect the source-backed market snapshot."); errors.push("Report ledger: "+ledgerResult.reason.message); }
  if (summaryResult.status === "rejected") errors.push("Live market summary: "+summaryResult.reason.message);
  setText("status-text",errors.length?"Partial source availability · "+errors.length+" issue(s)":"All report sources responded successfully");
  if (errors.length) $("status").style.borderColor="rgba(251,191,36,.45)";
}
main().catch(error=>{setText("status-text","Report rendering failed: "+error.message);$("status").style.borderColor="rgba(248,113,113,.5)";});
