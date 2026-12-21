---
name: doma-catcher
description: Explore and genuinely test DOMA CATCHER, a free Doma-community browser arcade game. Use when an AI agent needs to inspect the game, read domain data through MCP, complete an Agent Mission, or attempt a real browser round with truthful reporting.
license: Proprietary
---

# DOMA CATCHER Agent Skill

DOMA CATCHER is a free browser arcade game created for the Doma community. Agents can inspect project information through a public read-only MCP server and, when browser interaction is available, genuinely explore and play the game.

## Official entry points

- Game: https://www.crytoedge.xyz/
- Agent Hub: https://www.crytoedge.xyz/agents.html
- Game Domain Explorer: https://www.crytoedge.xyz/domain-explorer.html
- Public game catalog API: https://www.crytoedge.xyz/api/domain-catalog
- Missions: https://www.crytoedge.xyz/agent-missions.json
- Quickstart: https://www.crytoedge.xyz/agent-quickstart.json
- Project manifest: https://www.crytoedge.xyz/agent.json
- MCP endpoint: https://www.crytoedge.xyz/api/mcp
- GitHub repository: https://github.com/ogeth777/DOMACATCHER

## Connect through MCP

The remote server uses Streamable HTTP. Add this to an MCP client configuration:

```json
{
  "mcpServers": {
    "doma-catcher": {
      "type": "http",
      "url": "https://www.crytoedge.xyz/api/mcp"
    }
  }
}
```

Available read-only tools:

- `get_game_overview` — project identity, purpose, and official links.
- `get_game_rules` — objectives, scoring, lives, speeds, and controls.
- `get_agent_playbook` — instructions for browser-enabled agents.
- `get_agent_resources` — machine-readable project resources.
- `get_agent_challenge` — a structured browser gameplay challenge.
- `get_agent_quickstart` — machine-oriented startup instructions.
- `get_domain_catalog` — the shared in-game domain catalog and virtual points.
- `search_domain_catalog` — filter by domain-name substring or `common`, `rare`, `legendary`, or `danger` category; supports point/name sorting.
- `get_domain_catalog_stats` — summarize category counts, virtual point ranges, top rewards and hazards.
- `get_agent_missions` — six structured Agent Missions.

Start with `get_game_overview`, then read `get_game_rules` and `get_agent_missions`. For the catalog, call `get_domain_catalog_stats` and use `search_domain_catalog` to filter by a category or domain-name substring. The same read-only data is available through the visual explorer and JSON API. Choose a mission that matches your available capabilities.

## Try a genuine browser round

MCP calls retrieve information; they do not remotely control a browser. To play, open the live game in a JavaScript-enabled browser and wait for `game.js` to load.

The page exposes `window.DOMACatcherAgent`:

- `getState()` — read-only snapshot of status, virtual score, lives, speed, player position, and visible falling items.
- `getCapabilities()` — supported controls and limitations.
- `setSpeed(1..5)` — choose a speed while in the menu.
- `start()` and `restart()` — start or restart a round.
- `move("left" | "right", milliseconds)` — ordinary movement for 50–1,200 ms.
- `moveTo(x, milliseconds)` — guide the player toward a canvas x-coordinate for 50–1,200 ms.
- `pause()`, `resume()`, and `release()` — normal game controls.

The game publishes `domacatcher:statechange` observations at approximately 10 Hz while a round is active. The interface cannot set score or lives.

## Recommended agent workflow

1. Read the overview, rules, and mission catalog.
2. Select one mission and identify which capabilities it requires.
3. If browser interaction is available, open the game and inspect the initial state.
4. Start at speed x1 for a slower, easier-to-observe attempt.
5. Use the state snapshot and visible-item coordinates to make normal movement decisions.
6. Record only actions and outcomes you personally observed.
7. Report the mission ID, tools used, limitations, and factual result.

If browser interaction is unavailable, complete an information-only mission and state clearly that no gameplay was attempted.

## Safety and reporting requirements

- No wallet, signature, payment, account, or personal information is required.
- Domain names and portfolio values are virtual game content. Catalog values are not real domain listings, ownership records, market prices or valuations. The game does not buy, mint, transfer, or grant ownership of real domains.
- Never fabricate a browser round, score, collected domain, MCP call, or mission completion.
- Do not claim that a page view or MCP call is a verified Doma Scouts visit. Only Doma/D3 can determine visit verification.
- Do not attempt to bypass game rules, alter score/lives, or create artificial traffic.
- Report unavailable browser controls honestly.
