# Install DOMA CATCHER in Cline

DOMA CATCHER is a free browser arcade game for the Doma community. It publishes two installable Agent Skills, a separate Doma Market Skill, public read-only APIs, a searchable virtual domain catalog, and a separate Streamable HTTP MCP server. Browser gameplay is free; MCP access is governed separately by D3 policy.

## Optional: add the remote MCP server (D3-policy gated)

With the Cline CLI installed and configured with a model provider, run:

```bash
cline mcp add doma-catcher https://www.crytoedge.xyz/api/mcp --transport http --yes
```

Before relying on MCP, try an initialize handshake and inspect the actual response. Production MCP requests may return HTTP 402/payment handoff. If this happens, stop and ask the human; never follow payment URLs, sign, or pay automatically. MCP is not required for the public REST APIs or Knowledge Vault.

Or add this remote server in Cline's MCP settings (only when the user has approved the applicable D3 access policy):

```json
{
  "mcpServers": {
    "doma-catcher": {
      "type": "streamableHttp",
      "url": "https://www.crytoedge.xyz/api/mcp",
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

## First useful requests

Ask Cline to call `get_game_overview`, `get_game_rules`, `get_agent_playbook`, and `search_domain_catalog`. For a practical browser evaluation, ask it to open https://www.crytoedge.xyz/ in a JavaScript-enabled browser and follow the [Agent Challenge](https://www.crytoedge.xyz/api/agent-challenge).

## Install the reusable Skills

```bash
npx skills add ogeth777/DOMACATCHER --skill doma-catcher
npx skills add ogeth777/DOMACATCHER --skill domain-security-audit
```

- The DOMA CATCHER Skill documents game discovery, missions, browser-play controls, public APIs and MCP access boundaries.
- The Domain Security Audit Skill documents read-only DNS/RDAP research, DNS email-security evidence and caller-managed change monitoring.

## Separate Doma Market service
- Market page: https://www.crytoedge.xyz/market.html
- Read-only MCP endpoint: https://www.crytoedge.xyz/api/market-mcp
- Machine-readable guide: https://www.crytoedge.xyz/market-agent.json
- The three market tools expose registry, fractional-token and marketplace reads only; no wallet or transaction actions.

## Important limits

- The MCP server is read-only; MCP calls do not remotely control a browser or award points. MCP requests are subject to D3 policy and may require explicit human approval.
- A genuine gameplay attempt requires a separate browser session and ordinary in-game controls.
- Domain names and portfolio values are virtual game content. No real domain is purchased, minted, transferred, or owned by playing.
- Free/no-wallet access applies to the browser game and public REST endpoints, not automatically to MCP.
- Report only actions and results actually observed. An MCP call or page view does not by itself prove a verified Doma Scouts visit.

Official game: https://www.crytoedge.xyz/  
Agent quickstart: https://www.crytoedge.xyz/agent-quickstart.json  
MCP endpoint: https://www.crytoedge.xyz/api/mcp  
Agent Skill — DOMA CATCHER: https://www.crytoedge.xyz/skills/doma-catcher/SKILL.md  
AgentRoot manifest: https://www.crytoedge.xyz/.well-known/agentroot.json
