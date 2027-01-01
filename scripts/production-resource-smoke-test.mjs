const base = "https://www.crytoedge.xyz";

async function get(path, accept = "*/*") {
  const response = await fetch(new URL(path, base), {
    redirect: "follow",
    headers: { accept, "cache-control": "no-cache" }
  });
  const body = await response.text();
  if (!response.ok) throw new Error(path + ": HTTP " + response.status + " — " + body.slice(0, 240));
  return { response, body };
}

function parseJson(path, body) {
  try { return JSON.parse(body); }
  catch (error) { throw new Error(path + ": invalid JSON — " + error.message); }
}

const checks = [
  ["/", "text/html"],
  ["/about.html", "text/html"],
  ["/faq.html", "text/html"],
  ["/daily-challenge.html", "text/html"],
  ["/methodology.html", "text/html"],
  ["/intelligence.html", "text/html"],
  ["/privacy.html", "text/html"],
  ["/terms.html", "text/html"],
  ["/help.html", "text/html"],
  ["/skills/vet-tokenized-domain/SKILL.md", "Vet a tokenized domain"],
  ["/skills/weekly-doma-changes/SKILL.md", "Review weekly Doma changes"],
  ["/skills/check-dns-drift/SKILL.md", "Check DNS drift"],
  ["/game.js", "javascript"],
  ["/style.css", "text/css"],
  ["/agent.json", "application/json"],
  ["/market-agent.json", "application/json"],
  ["/market-server.json", "application/json"],
  ["/.well-known/mcp/market-server-card.json", "application/json"],
  ["/market-skill.md", "CrytoEdge Doma Market Skill"],
  ["/agent-quickstart.json", "application/json"],
  ["/llms.txt", "text/plain"],
  ["/robots.txt", "text/plain"],
  ["/sitemap.xml", "xml"],
  ["/agent-sitemap.xml", "xml"],
  ["/skills/doma-catcher/SKILL.md", "DOMA CATCHER"],
  ["/.well-known/agentroot.json", "application/json"],
  ["/api/domain-catalog", "application/json"],
  ["/api/agent-challenge", "application/json"],
  ["/doma-intelligence.html", "text/html"],
  ["/domain-intelligence.html", "text/html"],
  ["/domain-security.html", "text/html"],
  ["/domain-watchlist.html", "text/html"],
  ["/doma-intelligence.js", "javascript"],
  ["/api/market-mcp-tools", "application/json"],
  ["/api/market-mcp-health", "application/json"]
];

const result = new Map();
for (const [path, expected] of checks) {
  const item = await get(path, expected.includes("json") ? "application/json" : "*/*");
  const type = item.response.headers.get("content-type") || "";
  if (expected === "text/html" && !type.includes("text/html")) throw new Error(path + ": incorrect content type " + type);
  if (expected === "javascript" && !/javascript|ecmascript/.test(type)) throw new Error(path + ": incorrect content type " + type);
  if (expected === "text/css" && !type.includes("text/css")) throw new Error(path + ": incorrect content type " + type);
  if (expected === "application/json" && !type.includes("application/json")) throw new Error(path + ": incorrect content type " + type);
  if (expected === "text/plain" && !type.includes("text/plain")) throw new Error(path + ": incorrect content type " + type);
  if (expected === "xml" && !/xml/.test(type)) throw new Error(path + ": incorrect content type " + type);
  if (expected === "DOMA CATCHER" && !item.body.includes(expected)) throw new Error(path + ": missing DOMA CATCHER marker");
  result.set(path, item);
  console.log("HTTP " + item.response.status + " " + path);
}

const homepage = result.get("/").body;
const aboutPage = result.get("/about.html").body;
const faqPage = result.get("/faq.html").body;
const dailyPage = result.get("/daily-challenge.html").body;
const methodologyPage = result.get("/methodology.html").body;
const intelligencePage = result.get("/intelligence.html").body;
const privacyPage = result.get("/privacy.html").body;
const termsPage = result.get("/terms.html").body;
const supportPage = result.get("/help.html").body;
const marketIntelligencePage = result.get("/doma-intelligence.html").body;
const domainLabPage = result.get("/domain-intelligence.html").body;
const domainSecurityPage = result.get("/domain-security.html").body;
const domainWatchlistPage = result.get("/domain-watchlist.html").body;
const intelligenceScript = result.get("/doma-intelligence.js").body;
for (const marker of ["Doma Market · Source-backed research", "Daily Doma snapshot", "Rolling 7-day market report", "Rolling 30-day research report", "Self-reported mission ledger"]) if (!marketIntelligencePage.includes(marker)) throw new Error("/doma-intelligence.html is missing " + marker);
for (const endpoint of ["/api/pulse", "/api/pulse-history?days=30", "/api/pulse-mission", "/api/pulse-report?days=7", "/api/market/summary", "/api/pulse-daily-report?days=2", "/api/pulse-weekly-report?days=7", "/api/pulse-monthly-report?days=30"]) if (!intelligenceScript.includes(endpoint)) throw new Error("/doma-intelligence.js is missing " + endpoint);
for (const [path, body, markers] of [
  ["/about.html", aboutPage, ["About DOMA CATCHER", "Space Grotesk", "Inter", "/faq.html", "/api/domain-catalog"]],
  ["/faq.html", faqPage, ["DOMA CATCHER FAQ", "Space Grotesk", "Inter", "/about.html", "/daily-challenge.html", "/api/domain-catalog"]],
  ["/daily-challenge.html", dailyPage, ["Today's challenge.", "continuity-note", "/api/agent-challenge", "/api/domain-catalog"]]
]) {
  for (const marker of markers) {
    if (!body.includes(marker)) throw new Error(path + " is missing expected content or navigation: " + marker);
  }
  if (/href="\/domain-explorer\.html(?:#[^"]*)?"/.test(body)) {
    throw new Error(path + " contains a stale link to a removed page");
  }
  if (/href="\/theme\.css"|src="\/theme\.js"/.test(body)) {
    throw new Error(path + " references missing shared theme assets");
  }
}
for (const marker of ["Domain Intelligence Lab","/api/domain-intel","/domain-security.html","/domain-watchlist.html"]) if (!domainLabPage.includes(marker)) throw new Error("Production Domain Intelligence Lab missing " + marker);
for (const marker of ["DNS Security Audit","/api/domain-security","SPF","DMARC"]) if (!domainSecurityPage.includes(marker)) throw new Error("Production DNS Security Audit missing " + marker);
for (const marker of ["Domain Watchlist","exportBaselines","importBaselines","localStorage"]) if (!domainWatchlistPage.includes(marker)) throw new Error("Production Domain Watchlist missing " + marker);
for (const marker of ["Evidence, not guesses.","Explicitly stored observations","Shared scheduled tracking","D3 verified visits","A vanished marketplace listing is not proof of a sale"]) if (!methodologyPage.includes(marker)) throw new Error("Production evidence methodology is missing " + marker);
for (const [path, body, markers] of [
  ["/intelligence.html", intelligencePage, ["Intelligence has moved","/domain-intelligence.html","/intelligence-ledger.html","/agent-status.json"]],
  ["/privacy.html", privacyPage, ["Privacy","not enabled in Production","schema only","Market Pulse","local storage"]],
  ["/terms.html", termsPage, ["Terms and service limitations","read-only","HTTP 402"]],
  ["/help.html", supportPage, ["<h1>Support</h1>","GitHub Issue"]]
]) for (const marker of markers) if (!body.includes(marker)) throw new Error("Production " + path + " is missing " + marker);
for (const path of ["/skills/vet-tokenized-domain/SKILL.md","/skills/weekly-doma-changes/SKILL.md","/skills/check-dns-drift/SKILL.md"]) if (!result.get(path).body.includes("## Workflow") && !result.get(path).body.includes("## Default stateless workflow")) throw new Error(path + " has no usable workflow instructions");
console.log("Staged Intelligence landing page, privacy, terms, support and job-based Skills verified; public Ledger API remains disabled pending D3 policy review.");
console.log("Production evidence methodology verified");
console.log("Production Domain Intelligence, DNS Security and Watchlist pages verified");
console.log("Production About, FAQ and Daily Challenge pages verified");
const navigation = [
  ['DOMA S1', 'https://app.doma.xyz/join/puot3uu3rzm4m'],
  ['FRONTIER EPOCH 1', 'https://frontier.d3.com/r/84xwyxy58ctog'],
  ['X DOMA', 'https://x.com/domaprotocol'],
  ['CREATOR', 'https://x.com/OG_Cryptooo'],
  ['DOMA DISCORD', 'https://discord.gg/doma']
];
if (!homepage.includes('<header class="ce-home"') || !homepage.includes('<nav class="ce-home-nav"')) {
  throw new Error("Production homepage is missing the visible semantic top navigation");
}
for (const [label, href] of navigation) {
  if (!homepage.includes('href="' + href + '"')) throw new Error("Production homepage is missing navigation link " + label);
}
if (!homepage.includes('DOMA S1 <span>JOIN</span>') || !homepage.includes('FRONTIER EPOCH 1 <span>JOIN</span>')) {
  throw new Error("Production campaign links are missing JOIN labels");
}
console.log("Production top navigation and five external links verified");
for (const marker of ['id="game-container"', 'id="startScreen"', 'id="gameCanvas"', 'id="startBtn"', 'DOMA CATCHER']) {
  if (!homepage.includes(marker)) throw new Error("Homepage missing game element: " + marker);
}
const game = result.get("/game.js").body;
for (const marker of ["DOMACatcherAgent", "getState", "getCapabilities", "moveTo", "gameCanvas"]) {
  if (!game.includes(marker)) throw new Error("Production game.js missing interface: " + marker);
}
if (/aiPilot|startAiPilot|stopAiPilot|AI PILOT|LET AI PLAY/i.test(game) || /AI PILOT|LET AI PLAY/i.test(homepage)) {
  throw new Error("Removed AI Pilot mode is still present in the production game assets");
}

const agent = parseJson("/agent.json", result.get("/agent.json").body);
const quickstart = parseJson("/agent-quickstart.json", result.get("/agent-quickstart.json").body);
const catalog = parseJson("/api/domain-catalog", result.get("/api/domain-catalog").body);
const challenge = parseJson("/api/agent-challenge", result.get("/api/agent-challenge").body);
if (agent.name !== "DOMA CATCHER") throw new Error("Agent manifest name mismatch");
if (quickstart.project?.name !== "DOMA CATCHER") throw new Error("Agent quickstart project mismatch");
if (!Array.isArray(quickstart.mcp?.tools) || quickstart.mcp.tools.length < 1) throw new Error("Agent quickstart has no MCP tools");
if (!Array.isArray(catalog.domains) && !Array.isArray(catalog.items) && typeof catalog !== "object") throw new Error("Domain catalog response is invalid");
if (challenge.schemaVersion !== 2 || challenge.challengeEndpoint !== base + "/api/agent-challenge") {
  throw new Error("Live daily challenge endpoint/schema is not current");
}
if (!result.get("/llms.txt").body.includes("/api/agent-challenge")) throw new Error("llms.txt does not advertise the canonical daily challenge API");

const robots = result.get("/robots.txt").body;
if (!robots.includes("Sitemap: https://www.crytoedge.xyz/sitemap.xml") ||
    !robots.includes("Sitemap: https://www.crytoedge.xyz/agent-sitemap.xml")) {
  throw new Error("robots.txt does not advertise both production sitemaps");
}
for (const path of ["/sitemap.xml", "/agent-sitemap.xml"]) {
  if (!result.get(path).body.includes("<urlset")) throw new Error(path + " is not a valid sitemap document");
}
const marketServer = JSON.parse(result.get("/market-server.json").body);
if (marketServer.endpoint !== "https://www.crytoedge.xyz/api/market-mcp" ||
    marketServer.tools?.length !== 9 || marketServer.access?.readOnly !== true) {
  throw new Error("Production Doma Market server manifest is missing the current nine read-only tools");
}
const marketCard = JSON.parse(result.get("/.well-known/mcp/market-server-card.json").body);
if (marketCard.tools?.length !== 9 || marketCard.version !== "1.1.0") {
  throw new Error("Production Doma Market MCP server card is stale or does not expose all nine tools");
}
if (!result.get("/agent-sitemap.xml").body.includes("https://www.crytoedge.xyz/doma-intelligence.html")) {
  throw new Error("Production Agent Sitemap is missing the Doma Intelligence report page");
}
const productionLlms = result.get("/llms.txt").body;
if (!productionLlms.includes("## Doma Intelligence Reports") || !productionLlms.includes("https://www.crytoedge.xyz/doma-intelligence.html")) {
  throw new Error("Production llms.txt is missing the Doma Intelligence reports section");
}



const oversized = await fetch(new URL("/api/agent-progress", base), {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "X-Doma-Agent-Id": "7b6f3a1e-2d4c-4a9b-8e1f-6c5d4b3a2910",
    "accept": "application/json"
  },
  body: JSON.stringify({ missionId: "domain-dns-rdap-snapshot", evidence: "x".repeat(6000) })
});
const oversizedBody = await oversized.text();
if (oversized.status !== 413) {
  throw new Error("/api/agent-progress oversized streaming-body guard expected HTTP 413, received HTTP " + oversized.status + " — " + oversizedBody.slice(0, 240));
}
const oversizedResult = parseJson("/api/agent-progress oversized response", oversizedBody);
if (oversizedResult.maxBytes !== 5000) throw new Error("/api/agent-progress oversized response missing 5000-byte limit");
console.log("HTTP 413 /api/agent-progress oversized request rejected at 5000-byte limit");

// Production smoke tests must never create persistent D1 rows. Verify the
// read path without submitting synthetic progress or changing agent history.
const progressRead = await fetch(new URL("/api/agent-progress", base), {
  headers: {
    "X-Doma-Agent-Id": "7b6f3a1e-2d4c-4a9b-8e1f-6c5d4b3a2910",
    "accept": "application/json",
    "cache-control": "no-cache"
  }
});
const progressReadText = await progressRead.text();
if (progressRead.status === 503) {
  // Agent progress is an auxiliary, D1-backed feature. D1 free-tier quota
  // exhaustion must not block publication of the independent, live MCP
  // servers. Only tolerate the known explicit temporary-unavailable response;
  // every other status/body remains a hard failure.
  let progressUnavailable = false;
  try {
    const unavailable = JSON.parse(progressReadText);
    progressUnavailable = unavailable?.ok === false &&
      unavailable?.error === "Progress temporarily unavailable";
  } catch {}
  if (!progressUnavailable) {
    throw new Error("/api/agent-progress returned unexpected HTTP 503 — " + progressReadText.slice(0, 240));
  }
  console.warn("WARNING: /api/agent-progress is temporarily unavailable (likely D1-backed progress storage/quota). Continuing MCP publication checks; no progress write was attempted.");
} else {
  if (progressRead.status !== 200) {
    throw new Error("/api/agent-progress read expected HTTP 200 or the explicit temporary-unavailable response, received HTTP " + progressRead.status + " — " + progressReadText.slice(0, 240));
  }
  const progressReadJson = parseJson("/api/agent-progress GET", progressReadText);
  if (progressReadJson.ok !== true || !Array.isArray(progressReadJson.missionReports)) {
    throw new Error("/api/agent-progress GET returned an invalid read-only response");
  }
  console.log("HTTP 200 /api/agent-progress read verified without writing to D1");
}


// Read-only production checks for the Doma Market, Market Pulse and Knowledge Vault.
// These checks intentionally validate provenance and schema without writing reports,
// creating synthetic agent identities, or assuming that separately captured totals match.
const marketPaths = [
  ["/api/market/summary", "summary"],
  ["/api/market/domains", "domains"],
  ["/api/market/tokens", "tokens"],
  ["/api/market/listings", "listings"],
  ["/api/pulse", "pulse"],
  ["/api/pulse-history", "history"],
  ["/api/pulse-mission", "missions"],
  ["/api/knowledge-base?q=agent", "knowledge"],
  ["/api/domain-intel?domain=example.com&type=A&type=AAAA&type=MX&type=NS&type=TXT", "domainIntel"],
  ["/api/domain-security?domain=example.com", "domainSecurity"]
];
const marketData = {};
for (const [path, key] of marketPaths) {
  const response = await get(path, "application/json");
  const type = response.response.headers.get("content-type") || "";
  if (!type.includes("application/json")) throw new Error(path + ": expected JSON, received " + type);
  marketData[key] = parseJson(path, response.body);
  console.log("HTTP " + response.response.status + " " + path);
}
const marketMcpManifest = parseJson("/api/market-mcp-tools", result.get("/api/market-mcp-tools").body);
if (marketMcpManifest.version !== "1.1.0" || marketMcpManifest.read_only !== true || marketMcpManifest.tools?.length !== 9) throw new Error("Doma Market MCP manifest is missing the current read-only tool inventory");
const mcpHealth = parseJson("/api/market-mcp-health", result.get("/api/market-mcp-health").body);
if (mcpHealth.server?.version !== "1.1.0" || mcpHealth.intelligenceHealth?.status !== "healthy") throw new Error("Doma Market MCP health endpoint reports an unhealthy upstream or outdated server version");
const mcpHeaders = { "content-type": "application/json", "accept": "application/json, text/event-stream", "mcp-protocol-version": "2025-03-26" };
const marketMcpUrl = new URL("/api/market-mcp", base);
async function marketMcpPost(payload, label) {
  const response = await fetch(marketMcpUrl, {
    method: "POST",
    headers: mcpHeaders,
    body: JSON.stringify(payload)
  });
  const body = await response.text();
  if (response.status !== 200) {
    throw new Error("Doma Market MCP " + label + " expected HTTP 200, received HTTP " + response.status + " — " + body.slice(0, 240));
  }
  return parseJson("Doma Market MCP " + label, body);
}
const marketInitialize = await marketMcpPost({
  jsonrpc: "2.0",
  id: 99,
  method: "initialize",
  params: {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "crytoedge-production-smoke-test", version: "1.0.0" }
  }
}, "initialize");
if (marketInitialize.error || marketInitialize.result?.protocolVersion !== "2025-03-26" ||
    marketInitialize.result?.serverInfo?.version !== "1.1.0" ||
    !marketInitialize.result?.serverInfo?.name) {
  throw new Error("Doma Market MCP initialize returned an invalid protocol/server identity: " + JSON.stringify(marketInitialize).slice(0, 300));
}
console.log("HTTP 200 Doma Market MCP initialize · " + marketInitialize.result.serverInfo.name + " " + marketInitialize.result.serverInfo.version);
const mcpList = await marketMcpPost({
  jsonrpc: "2.0",
  id: 100,
  method: "tools/list",
  params: {}
}, "tools/list");
const mcpToolNames = new Set((mcpList.result?.tools || []).map(tool => tool.name));
if (mcpToolNames.size !== 9) throw new Error("Live Doma Market MCP tools/list expected nine unique tools, received " + mcpToolNames.size);
for (const name of marketMcpManifest.tools.map(tool => tool.name)) if (!mcpToolNames.has(name)) throw new Error("Live Doma Market MCP tools/list is missing " + name);
async function callMarketMcpTool(name, args = {}) {
  const response = await fetch(new URL("/api/market-mcp", base), { method: "POST", headers: mcpHeaders, body: JSON.stringify({ jsonrpc: "2.0", id: 101, method: "tools/call", params: { name, arguments: args } }) });
  const result = parseJson("/api/market-mcp tools/call " + name, await response.text());
  if (!response.ok || result.result?.isError || result.error) throw new Error("Doma Market MCP tool failed: " + name + " — " + JSON.stringify(result).slice(0, 300));
  const value = result.result?.structuredContent;
  if (value) return value;
  const textContent = result.result?.content?.find(item => item.type === "text")?.text;
  if (!textContent) throw new Error("Doma Market MCP tool returned no structured content: " + name);
  return JSON.parse(textContent);
}
const mcpSnapshot = await callMarketMcpTool("intelligence.snapshot.v1");
const mcpHistory = await callMarketMcpTool("intelligence.history.v1", { days: 7 });
const mcpDaily = await callMarketMcpTool("intelligence.daily-report.v1");
const mcpWeekly = await callMarketMcpTool("intelligence.weekly-report.v1");
const mcpMonthly = await callMarketMcpTool("intelligence.rolling-30-day-report.v1");
if (mcpSnapshot.service !== "CrytoEdge Market Pulse" || !mcpSnapshot.current?.capturedAt) throw new Error("MCP snapshot tool returned invalid provenance");
if (!Array.isArray(mcpHistory.history) || !Array.isArray(mcpHistory.missingDates)) throw new Error("MCP history tool returned an invalid coverage structure");
for (const [report, type] of [[mcpDaily, "daily"], [mcpWeekly, "weekly"], [mcpMonthly, "rolling_30_day"]]) if (report.reportType !== type || !report.source?.capturedAt || !report.coverage) throw new Error("MCP report tool returned invalid " + type + " report");
console.log("Doma Market MCP 1.1 verified: nine tools listed, five intelligence tools executed, live health healthy");
const summary = marketData.summary;
for (const key of ["domains", "tokens", "listings"]) {
  const section = summary[key];
  if (!section || !Array.isArray(section.items) || !Number.isFinite(section.totalCount) ||
      !Number.isFinite(section.currentPage) || !Number.isFinite(section.totalPages)) {
    throw new Error("/api/market/summary has an invalid " + key + " section");
  }
  if (section.totalCount < 0 || section.currentPage < 1 || section.totalPages < 1) {
    throw new Error("/api/market/summary has invalid " + key + " pagination values");
  }
  if (section.items.length && section.items.length > section.totalCount) {
    throw new Error("/api/market/summary " + key + " page exceeds its total count");
  }
}
if (summary.source !== "Doma MCP" || !summary.updatedAt || !Number.isFinite(Date.parse(summary.updatedAt))) {
  throw new Error("/api/market/summary is missing Doma provenance or a valid update timestamp");
}
for (const key of ["domains", "tokens", "listings"]) {
  const page = marketData[key];
  if (!Array.isArray(page.items) || !Number.isFinite(page.totalCount) ||
      !Number.isFinite(page.currentPage) || !Number.isFinite(page.totalPages)) {
    throw new Error("/api/market/" + key + " has an invalid paginated response");
  }
}
const pulse = marketData.pulse;
if (pulse.service !== "CrytoEdge Market Pulse" || pulse.current?.source !== "Doma MCP" ||
    !pulse.current?.capturedAt || !Number.isFinite(Date.parse(pulse.current.capturedAt))) {
  throw new Error("/api/pulse is missing its source or capture timestamp");
}
for (const key of ["domains", "tokens", "listings"]) {
  if (!Number.isFinite(pulse.current[key]?.totalCount) || pulse.current[key].totalCount < 0) {
    throw new Error("/api/pulse has an invalid current " + key + " count");
  }
}
const history = marketData.history;
if (!Array.isArray(history.history) || !Number.isFinite(history.days) || history.days !== history.history.length) {
  throw new Error("/api/pulse-history has an invalid history array or day count");
}
for (const snapshot of history.history) {
  if (!snapshot.date || snapshot.source !== "Doma MCP" || !snapshot.capturedAt ||
      !Number.isFinite(Date.parse(snapshot.capturedAt))) {
    throw new Error("/api/pulse-history contains a snapshot without provenance or timestamp");
  }
}
const missions = marketData.missions;
if (!Array.isArray(missions.missions) || missions.missions.length < 1 ||
    !missions.reportSubmission?.endpoint?.endsWith("/api/pulse-report")) {
  throw new Error("/api/pulse-mission is missing missions or its report endpoint");
}

const reportStatsResponse = await fetch(new URL("/api/pulse-report?days=7", base), {
  headers: { "accept": "application/json", "cache-control": "no-cache" }
});
if (reportStatsResponse.status !== 200) {
  const body = await reportStatsResponse.text();
  throw new Error("/api/pulse-report must be routed to the Market Pulse Worker and return HTTP 200; received HTTP " + reportStatsResponse.status + " — " + body.slice(0, 240));
}
const reportStats = parseJson("/api/pulse-report stats", await reportStatsResponse.text());
if (reportStats.service !== "CrytoEdge Self-Reported Mission Ledger" ||
    !Number.isFinite(reportStats.submissions) ||
    !Number.isFinite(reportStats.distinctPseudonymousAgentIds)) throw new Error("/api/pulse-report stats returned an invalid success response");
console.log("HTTP 200 /api/pulse-report aggregate stats verified");

for (const [path, days, type] of [
  ["/api/pulse-daily-report?days=2", 1, "daily"],
  ["/api/pulse-weekly-report?days=7", 7, "weekly"],
  ["/api/pulse-monthly-report?days=30", 30, "rolling_30_day"]
]) {
  const response = await get(path, "application/json");
  const report = parseJson(path, response.body);
  if (report.service !== "CrytoEdge Doma Market Intelligence" || report.reportType !== type ||
      report.period?.days !== days || !report.source?.url || !report.source?.capturedAt ||
      !Number.isFinite(Date.parse(report.generatedAt)) ||
      !Number.isFinite(report.coverage?.availableDays) ||
      !Number.isFinite(report.coverage?.expectedDays) || !Array.isArray(report.missingDates)) {
    throw new Error(path + " returned an invalid provenance or coverage-aware report");
  }
  console.log("HTTP 200 " + path + " · " + report.status);
}
const knowledge = marketData.knowledge;
if (knowledge.ok !== true || !Array.isArray(knowledge.articles) ||
    !Number.isFinite(knowledge.totalArticles)) {
  throw new Error("/api/knowledge-base returned an invalid article catalogue");
}
const domainIntel = marketData.domainIntel;
if (domainIntel.ok !== true || domainIntel.domain !== "example.com" || !Number.isFinite(Date.parse(domainIntel.queriedAt)) || !Array.isArray(domainIntel.dns?.recordSets) || !domainIntel.dns?.resolver || !domainIntel.rdap) throw new Error("/api/domain-intel returned an invalid DNS/RDAP snapshot or missing provenance");
const domainSecurity = marketData.domainSecurity;
if (domainSecurity.ok !== true || domainSecurity.domain !== "example.com" || !Number.isFinite(Date.parse(domainSecurity.checkedAt)) || !Array.isArray(domainSecurity.findings) || !domainSecurity.evidence || !Array.isArray(domainSecurity.sources) || !domainSecurity.sources.length) throw new Error("/api/domain-security returned incomplete security evidence or missing provenance");
console.log("Production DNS/RDAP and DNS security evidence APIs verified with timestamps and sources");
console.log("Production Doma Market, Pulse provenance/history, missions and Knowledge Vault schemas verified read-only");

console.log("Production resource smoke test passed (" + checks.length + " endpoints/resources plus Doma Market/Pulse/Knowledge Vault APIs).");
