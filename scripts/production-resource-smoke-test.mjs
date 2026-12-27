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
  ["/game.js", "javascript"],
  ["/style.css", "text/css"],
  ["/agent.json", "application/json"],
  ["/agent-quickstart.json", "application/json"],
  ["/llms.txt", "text/plain"],
  ["/robots.txt", "text/plain"],
  ["/sitemap.xml", "xml"],
  ["/agent-sitemap.xml", "xml"],
  ["/skills/doma-catcher/SKILL.md", "DOMA CATCHER"],
  ["/.well-known/agentroot.json", "application/json"],
  ["/api/domain-catalog", "application/json"],
  ["/api/agent-challenge", "application/json"]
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

const testAgentId = "7b6f3a1e-2d4c-4a9b-8e1f-6c5d4b3a2910";
const testEvidence = "Production round-trip verification record; synthetic test only.";
const progressHeaders = {
  "content-type": "application/json",
  "X-Doma-Agent-Id": testAgentId,
  "accept": "application/json",
  "cache-control": "no-cache"
};
const progressPost = await fetch(new URL("/api/agent-progress", base), {
  method: "POST",
  headers: progressHeaders,
  body: JSON.stringify({ missionId: "domain-dns-rdap-snapshot", evidence: testEvidence })
});
const progressPostText = await progressPost.text();
if (progressPost.status !== 201) {
  throw new Error("/api/agent-progress write expected HTTP 201, received HTTP " + progressPost.status + " — " + progressPostText.slice(0, 240));
}
const progressPostJson = parseJson("/api/agent-progress POST", progressPostText);
if (!progressPostJson.ok || progressPostJson.saved?.mission_id !== "domain-dns-rdap-snapshot") {
  throw new Error("/api/agent-progress write response did not confirm the expected saved report");
}
const progressGet = await fetch(new URL("/api/agent-progress", base), {
  headers: progressHeaders
});
const progressGetText = await progressGet.text();
if (progressGet.status !== 200) {
  throw new Error("/api/agent-progress read expected HTTP 200, received HTTP " + progressGet.status + " — " + progressGetText.slice(0, 240));
}
const progressGetJson = parseJson("/api/agent-progress GET", progressGetText);
const savedReport = progressGetJson.missionReports?.find((report) =>
  report.mission_id === "domain-dns-rdap-snapshot" && report.evidence === testEvidence
);
if (!progressGetJson.ok || !savedReport) {
  throw new Error("/api/agent-progress GET could not read back the synthetic report written moments earlier");
}
console.log("HTTP 201 /api/agent-progress write; HTTP 200 read-back from D1 verified");

console.log("Production resource smoke test passed (" + checks.length + " endpoints/resources).");
