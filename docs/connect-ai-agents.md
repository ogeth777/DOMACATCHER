# Connect CrytoEdge to ChatGPT, Claude and MCP clients

## Services
- DOMA CATCHER + Domain Intelligence: https://www.crytoedge.xyz/api/mcp (Streamable HTTP; read-only; production inventory advertises 18 tools).
- Doma Market Intelligence: https://www.crytoedge.xyz/api/market-mcp (Streamable HTTP; read-only; nine tools).
Always refresh live tools/list; static manifests are discovery aids, not authoritative live schemas.

Discovery resources:
- https://www.crytoedge.xyz/llms.txt
- https://www.crytoedge.xyz/agent.json
- https://www.crytoedge.xyz/agent-quickstart.json
- https://www.crytoedge.xyz/mcp-tools.json
- https://www.crytoedge.xyz/.well-known/mcp/server-card.json
- https://www.crytoedge.xyz/api/market-mcp-tools
- https://www.crytoedge.xyz/.well-known/mcp/market-server-card.json

## ChatGPT
OpenAI currently documents custom MCP connections on ChatGPT web for Business and Enterprise/Edu workspaces. Workspace roles and admin policy control who may create, test and publish a connection; availability can vary.
1. Open ChatGPT on the web and go to Plugins.
2. Select +, then Add custom MCP server.
3. Enter a descriptive name and one of the exact HTTPS endpoints above.
4. Configure authentication only if the server/client explicitly requires it; do not invent credentials.
5. Review the risk notice and create the connection.
6. Review discovered tools. If workspace approval is required, an administrator/owner must test and publish it.
7. Select the connected app/plugin in a chat and invoke a relevant read-only tool.
Official instructions: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt

## Claude
Anthropic documents remote MCP custom connectors for Claude, Cowork and Claude Desktop. The remote endpoint must be publicly reachable from Anthropic's cloud over HTTPS on port 443.
Individual account:
1. Open Claude's connectors page.
2. Select + Add, then Add custom connector.
3. Enter the exact remote MCP URL, including its path, and continue.
4. Review the detected name and sign-in method. Do not provide credentials unless the server explicitly requests them.
5. Add the connector; enable it for a conversation from the + menu under Connectors.
Team/Enterprise: an Owner/Primary Owner or appropriately authorized role may first need to add it under Organization settings → Connectors; members then connect individually.
Official instructions: https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp

## Cursor and other MCP clients
Add a remote server using the client's supported HTTP/Streamable HTTP transport and the exact endpoint URL. Refresh/reload the tool list after saving. Consult that client's current documentation for settings and syntax; do not paste a local stdio example into a remote HTTP configuration.

## Verify, don't assume
1. Confirm the client reports the server connected.
2. Request live tools/list and inspect names and input schemas.
3. Make one harmless read-only call: DOMA CATCHER: get_game_overview or get_agent_resources; Doma Market: intelligence.health.v1 or intelligence.snapshot.v1.
4. Confirm the result contains actual data. Record transport errors and tool-call errors separately.
A connector listing, configured connector, crawler request or page view is not proof of a successful tool call or a unique agent.

## Safety and scope
- D3 policy governs MCP access. A request may be denied or return HTTP 402/payment handoff. Stop and ask the human. Never follow payment URLs, pay, sign or bypass the gate automatically.
- Both MCP services are read-only. They do not play a browser session, set scores, submit transactions, buy domains or change user data.
- Browser gameplay at https://www.crytoedge.xyz/ is separate and free without an account or wallet.
- Doma Market snapshots are observations, not proof of legal ownership, an active sale or transaction completion. DNS/RDAP is not proof of ownership, domain availability, mail delivery or website safety.
- Only Doma/D3 can determine verified Doma Scouts visits. CrytoEdge analytics must not be presented as D3 verification or unique autonomous-agent counts.

## Troubleshooting
- Missing connector option: check plan, supported surface, account role and workspace policy.
- Connection failure: verify exact URL, public HTTPS reachability, port 443 and remote Streamable HTTP support.
- Empty/stale tools: refresh the connector and compare against live tools/list.
- HTTP 402: stop; do not attempt payment or follow handoff.
- Tool fails after connection: report connection and tool-call status separately; never expose secrets or authorization headers.
