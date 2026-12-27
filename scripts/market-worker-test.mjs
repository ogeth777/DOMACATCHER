import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const [worker, html, css, client, agentText, serverText, skill] = await Promise.all([
  read("market-worker/worker.js"),
  read("market-worker/assets/market"),
  read("market-worker/assets/market.css"),
  read("market-worker/assets/market.js"),
  read("market-worker/assets/market-agent.json"),
  read("market-worker/assets/market-server.json"),
  read("market-worker/assets/market-skill.md")
]);
const agent = JSON.parse(agentText);
const server = JSON.parse(serverText);

assert(worker.includes("https://mcp.doma.xyz/mcp"), "Worker must use the official Doma MCP endpoint.");
for (const tool of ["search_doma_domains", "list_doma_fractional_tokens", "list_doma_marketplace_listings", "get_doma_market_overview"]) {
  assert(worker.includes(tool), "Missing read-only MCP tool: " + tool);
  assert(agent.mcp.tools.includes(tool), "Agent manifest is missing tool: " + tool);
}
for (const forbidden of ["marketplace.buy.v1", "tokens.swap.v1", "bridge.execute.v1", "wallet.sign", "transaction.send", "orders.create.v1"]) {
  assert(!worker.includes(forbidden), "A transaction-capable upstream tool must never be exposed: " + forbidden);
}
assert(worker.includes("readOnlyHint: true"), "MCP tools must be marked read-only.");
assert(worker.includes("transactionsSupported: false"), "The public API must explicitly disable transactions.");
assert(html.includes("CrytoEdge Market") && html.includes('href="/market.css"') && html.includes('src="/market.js"'), "Market page shell is incomplete.");
assert(html.includes('data-tab="upcoming"') && html.includes('data-tab="bonding"') && html.includes('data-tab="graduated"'), "Launchpad categories are missing.");
assert(!/36,817|30,710|551|271/.test(html), "Live counts must not be hardcoded into the page.");
assert(css.includes("prefers-reduced-motion") && css.includes("@media"), "Responsive and reduced-motion styles are required.");
assert(client.includes("PAGE_SIZE = 50") && client.includes("/api/market"), "Client must use 50-record pagination and the live market API.");
assert(agent.dataScopes?.domainRegistry === "all indexed networks", "Domain registry scope must be explicit.");
assert(agent.dataScopes?.fractionalTokens === "Doma Mainnet (eip155:97477)", "Fractional-token scope must be mainnet-filtered.");
assert(agent.access.authenticationRequired === false && agent.access.walletRequired === false, "The read-only market must not require authentication or a wallet.");
assert(agent.access.transactionsSupported === false && agent.mcp.readOnly === true, "The machine-readable agent manifest must remain read-only.");
assert(server.remotes?.[0]?.url === "https://www.crytoedge.xyz/api/market-mcp", "MCP server manifest endpoint is incorrect.");
assert(skill.includes("read-only") && skill.includes("api/market-mcp"), "Agent Skill must document the read-only MCP endpoint.");
console.log("CrytoEdge Doma Market source checks passed.");
