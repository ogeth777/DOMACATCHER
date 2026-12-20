# Install DOMA CATCHER in Cline

DOMA CATCHER is a free browser arcade game for the Doma community. Its public MCP server exposes read-only game facts, rules, domain-catalog data, missions, and browser-play instructions.

## Add the remote MCP server

With the Cline CLI installed and configured with a model provider, run:

```bash
cline mcp add doma-catcher https://www.crytoedge.xyz/api/mcp --transport http --yes
```

Or add this remote server in Cline's MCP settings:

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

Ask Cline to call `get_game_overview`, `get_game_rules`, `get_domain_catalog`, and `get_agent_missions`. For a practical browser evaluation, ask it to open https://www.crytoedge.xyz/ in a JavaScript-enabled browser and follow the [Agent Challenge](https://www.crytoedge.xyz/agent-challenge.json).

## Important limits

- The MCP server is read-only; MCP calls do not remotely control a browser or award points.
- A genuine gameplay attempt requires a separate browser session and ordinary in-game controls.
- Domain names and portfolio values are virtual game content. No real domain is purchased, minted, transferred, or owned by playing.
- No account, payment, or crypto wallet is required.
- Report only actions and results actually observed. An MCP call or page view does not by itself prove a verified Doma Scouts visit.

Official game: https://www.crytoedge.xyz/  
Agent hub: https://www.crytoedge.xyz/agents.html  
MCP endpoint: https://www.crytoedge.xyz/api/mcp  
Agent Skill: https://www.crytoedge.xyz/skills/doma-catcher/SKILL.md
