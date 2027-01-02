# Connect CrytoEdge to ChatGPT, Claude and MCP clients

Machine-readable connection catalog: [agent-connect.json](../agent-connect.json). Always refresh live `tools/list` after connecting; static manifests are discovery aids, not authoritative live schemas. A human-readable catalog of all 24 live read-only MCP tools across the two services is available at [mcp-tools.html](https://www.crytoedge.xyz/mcp-tools.html).

## Services

| Service | Endpoint | Transport | Tools | Status |
| --- | --- | --- | --- | --- |
| DOMA CATCHER + Domain Intelligence | https://www.crytoedge.xyz/api/mcp | Streamable HTTP | 15 | D3 policy-gated |
| Doma Market Intelligence | https://www.crytoedge.xyz/api/market-mcp | Streamable HTTP | 9 | D3 policy-gated |
| CrytoEdge Intelligence MCP + Ledger | https://www.crytoedge.xyz/api/intelligence-mcp | Streamable HTTP | 0 reachable (9 planned) | STAGED: endpoint returns HTTP 404; separate Worker/routes required. Stored history and Evidence also require `INTEL_DB` + `ENABLE_INTELLIGENCE_LEDGER=true`. |

The two live services are read-only. The Intelligence MCP is not yet reachable and is intentionally excluded from all ready-to-connect client configs below. The staged design is also read-only. The two live endpoints do not require CrytoEdge-issued credentials. Do not invent an API key, bearer token or authorization header: the endpoints do not define one.

## No MCP client yet? Copy-paste prompts

You do not need a configured MCP client to try CrytoEdge. Copy one of these
prompts into ChatGPT, Claude, Cursor or any MCP-capable agent and it will
connect and run a safe, read-only task:

- **DOMA CATCHER daily challenge:** `Connect to the CrytoEdge MCP server at https://www.crytoedge.xyz/api/mcp . Call get_game_overview and get_agent_challenge for today (UTC), then tell me today's challenge and the best first move.`
- **Doma Market discovery (read-only):** `Connect to the Doma Market MCP server at https://www.crytoedge.xyz/api/market-mcp . List its tools, then call a harmless read-only discovery tool and tell me what market data you can access. Do not buy, sell, sign, or pay for anything.`

All tools on both servers are read-only. If a server returns HTTP 402, the
agent must stop and tell the human — never pay, sign, or follow payment
links. Interactive copy buttons for both prompts live on the
[Agent Hub](https://www.crytoedge.xyz/agents.html#ask-agent).

## Copy-ready client configurations

The exact configs below are also published in `agent-connect.json` and embedded in the [Agent Hub](https://www.crytoedge.xyz/agents.html#connect). Confirm the current syntax in the client's own documentation before saving.

### Claude Desktop
File: `~/Library/Application Support/Claude/claude_desktop_config.json`
```json
{
  "mcpServers": {
    "crytoedge-doma-catcher": {
      "type": "streamableHttp",
      "url": "https://www.crytoedge.xyz/api/mcp"
    },
    "crytoedge-doma-market": {
      "type": "streamableHttp",
      "url": "https://www.crytoedge.xyz/api/market-mcp"
    }
  }
}
```
> **Staged:** the `crytoedge-intelligence` entry is **not yet available in Production**. The endpoint returns HTTP 404 because it is not yet served by a deployed Worker; a separate stateless Intelligence MCP Worker must be deployed before the URL is reachable. Separately, even after deployment, stored history and Evidence require the `INTEL_DB` binding and `ENABLE_INTELLIGENCE_LEDGER=true`; until then ledger-backed calls return an explicit unavailable response. The `crytoedge-doma-catcher` and `crytoedge-doma-market` entries are available now. Do not treat the Intelligence entry as a live service.

Official instructions: https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp

### Claude Code
File: `.mcp.json` (project) or `claude mcp add` (user)
```bash
claude mcp add --transport http crytoedge-doma-catcher https://www.crytoedge.xyz/api/mcp
```
```json
{
  "mcpServers": {
    "crytoedge-doma-catcher": {
      "type": "http",
      "url": "https://www.crytoedge.xyz/api/mcp"
    },
    "crytoedge-doma-market": {
      "type": "http",
      "url": "https://www.crytoedge.xyz/api/market-mcp"
    }
  }
}
```
> **Staged:** the `crytoedge-intelligence` entry is **not yet available in Production**. The endpoint returns HTTP 404 because it is not yet served by a deployed Worker; a separate stateless Intelligence MCP Worker must be deployed before the URL is reachable. Separately, even after deployment, stored history and Evidence require the `INTEL_DB` binding and `ENABLE_INTELLIGENCE_LEDGER=true`; until then ledger-backed calls return an explicit unavailable response. The `crytoedge-doma-catcher` and `crytoedge-doma-market` entries are available now. Do not treat the Intelligence entry as a live service.

Official instructions: https://docs.claude.com/en/docs/claude-code/mcp

### Cursor
File: `.cursor/mcp.json`
```json
{
  "mcpServers": {
    "crytoedge-doma-catcher": {
      "url": "https://www.crytoedge.xyz/api/mcp"
    },
    "crytoedge-doma-market": {
      "url": "https://www.crytoedge.xyz/api/market-mcp"
    }
  }
}
```
> **Staged:** the `crytoedge-intelligence` entry is **not yet available in Production**. The endpoint returns HTTP 404 because it is not yet served by a deployed Worker; a separate stateless Intelligence MCP Worker must be deployed before the URL is reachable. Separately, even after deployment, stored history and Evidence require the `INTEL_DB` binding and `ENABLE_INTELLIGENCE_LEDGER=true`; until then ledger-backed calls return an explicit unavailable response. The `crytoedge-doma-catcher` and `crytoedge-doma-market` entries are available now. Do not treat the Intelligence entry as a live service.

Official instructions: https://docs.cursor.com/context/mcp

### Cline
File: `cline_mcp_settings.json`
```bash
cline mcp add doma-catcher https://www.crytoedge.xyz/api/mcp --transport http --yes
```
```json
{
  "mcpServers": {
    "crytoedge-doma-catcher": {
      "type": "streamableHttp",
      "url": "https://www.crytoedge.xyz/api/mcp",
      "disabled": false,
      "autoApprove": []
    },
    "crytoedge-doma-market": {
      "type": "streamableHttp",
      "url": "https://www.crytoedge.xyz/api/market-mcp",
      "disabled": false,
      "autoApprove": []
    }
  }
}
```
Official instructions: https://docs.cline.bot/mcp/configuring-mcp-servers

### ChatGPT (custom MCP connector)
OpenAI documents custom MCP connections on ChatGPT web for Business and Enterprise/Edu workspaces. Workspace roles and admin policy control who may create, test and publish a connection; availability can vary.

1. Open ChatGPT on the web and go to Plugins.
2. Select **+**, then **Add custom MCP server**.
3. Enter a descriptive name and `https://www.crytoedge.xyz/api/mcp`.
4. Configure authentication only if the server explicitly requires it. CrytoEdge does not define one.
5. Review the risk notice and create the connection.
6. Review discovered tools. If workspace approval is required, an administrator/owner must test and publish it.
7. Select the connected app/plugin in a chat and invoke a read-only tool.

Official instructions: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt

### Windsurf
File: `.windsurf/mcp.json`
```json
{
  "mcpServers": {
    "crytoedge-doma-catcher": {
      "type": "streamableHttp",
      "url": "https://www.crytoedge.xyz/api/mcp"
    },
    "crytoedge-doma-market": {
      "type": "streamableHttp",
      "url": "https://www.crytoedge.xyz/api/market-mcp"
    }
  }
}
```
Official instructions: https://docs.windsurf.com/windsurf/cascade/mcp

### VS Code
File: `.vscode/mcp.json`
```json
{
  "mcpServers": {
    "crytoedge-doma-catcher": {
      "type": "http",
      "url": "https://www.crytoedge.xyz/api/mcp"
    },
    "crytoedge-doma-market": {
      "type": "http",
      "url": "https://www.crytoedge.xyz/api/market-mcp"
    }
  }
}
```
Official instructions: https://code.visualstudio.com/docs/copilot/customization/mcp-servers

### Any Streamable HTTP client
Use transport `streamable-http` (or `http` where that is the client's spelling) with the exact endpoint URL and no credentials.

Official Streamable HTTP transport specification: https://modelcontextprotocol.io/specification/2025-06-18/basic/transports

## Verify, don't assume

1. Confirm the client reports the server connected.
2. Request live `tools/list` and compare names with the published server card or tool manifest.
3. Make one harmless read-only call and confirm the result contains actual data:
   - DOMA CATCHER: `get_game_overview` or `get_agent_playbook`
   - Doma Market: `intelligence.health.v1` or `intelligence.snapshot.v1`
   - Intelligence Ledger: do not connect or call yet. The endpoint is staged and returns HTTP 404 until a separate Worker and routes are deployed; stored history/Evidence also require the D1 Ledger binding and enablement.
4. Record transport errors and tool-call errors separately.
5. A connector listing, configured connector, crawler request or page view is **not** proof of a successful tool call or a unique agent.

## Streamable HTTP handshake

A client sends `POST` with `Content-Type: application/json` and `Accept: application/json, text/event-stream`:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "initialize",
  "params": {
    "protocolVersion": "2025-03-26",
    "capabilities": {},
    "clientInfo": {
      "name": "your-client",
      "version": "1.0.0"
    }
  }
}
```

The server responds with `serverInfo`, a negotiated `protocolVersion` and `capabilities`. The SDK supports `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05` and `2024-10-07`. Send `notifications/initialized` next, then `tools/list`. An optional `MCP-Session-Id` header is accepted; requests without it still work.

## Troubleshooting

- **HTTP 402 / payment handoff** — D3 policy gated the request. Stop and ask the human. Never follow `payUrl`, `fetchUrl` or a `d3pay_handoff` link, sign, pay or retry as another client.
- **HTTP 401 / 403** — authorization required by policy. Do not invent credentials or headers.
- **Connection succeeds, tool list empty or stale** — refresh the connector and compare against live `tools/list` and the server card.
- **Intelligence MCP returns HTTP 404** — expected while staged. Do not add `/api/intelligence-mcp` to a client config or test it as a live server. It first needs a separate stateless Worker and exact + wildcard Worker Routes. Stored history and Evidence then require `INTEL_DB` and `ENABLE_INTELLIGENCE_LEDGER=true`. Use the two ready-to-connect services for now.
- **Ledger history / Evidence unavailable** — not enabled in Production. Do not interpret an unavailable response as an empty history. Live DNS/RDAP research and caller-managed baseline comparisons remain available through the primary MCP and `/api/domain-intel` / `/api/domain-security`.
- **Connector option missing** — check plan, supported surface, account role and workspace policy.
- **Unsupported or failed protocol version** — the server supports MCP protocol versions 2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05 and 2024-10-07 over Streamable HTTP. Update the client or pin a supported `mcp-protocol-version` header, and confirm the endpoint is reachable over HTTPS.
- **Tool call fails after connecting** — report connection status and tool-call status separately; never expose secrets or authorization headers.

## Safety and scope

- D3 policy governs MCP access. Requests may be allowed or may return HTTP 402/payment handoff.
- All MCP services are read-only. They do not play a browser session, set scores, submit transactions, buy domains or change user data.
- Browser gameplay at https://www.crytoedge.xyz/ is separate and free without an account or wallet.
- Market snapshots are observations, not proof of legal ownership, an active sale or a completed transaction. DNS/RDAP is not proof of ownership, availability, mail delivery or website safety.
- Only Doma/D3 can determine verified Doma Scouts visits. Never present CrytoEdge analytics as D3 verification or as unique autonomous-agent counts.


## D3 Verified identity and request signing

D3 labels a request **Verified** when it can prove the agent's identity through a valid Web Bot Auth (RFC 9421) signature, an ERC-8004 wallet signature, or an operator-published IP range accepted by D3. A User-Agent name or ERC-8004 registration alone is not proof. For signed MCP traffic, use the canonical host `www.crytoedge.xyz`, attach fresh identity-signature headers to every HTTP request in the Streamable HTTP session, cover the request authority, and include a matching `content-digest` for POST bodies. ERC-8004 uses `tag="erc8004"`, the registration's CAIP-style `keyid`, and EIP-191 `personal_sign`; allow up to a day for new registrations to sync.

Do not send `x-doma-test-client`: it is reserved for CI and excluded from production agent telemetry. Clients that cannot sign or whose operators publish no verifiable IP ranges may still use the read-only MCP endpoints when D3 policy permits, but should not expect a Verified label. CrytoEdge cannot self-assign the label or make a third-party agent prove its identity. See the [D3 Verified agent request guide](https://www.crytoedge.xyz/d3-verified-agent-requests.md), [D3 identity model](https://ai.d3.com/docs/how-it-works), and [D3 ERC-8004 documentation](https://ai.d3.com/docs/erc8004).
