---
name: doma-catcher
description: Discover DOMA CATCHER, inspect its live browser game, use documented controls, and query its read-only game catalog and MCP tools.
license: Proprietary
---

# DOMA CATCHER Agent Skill

DOMA CATCHER is a free browser arcade game for the Doma community. Catch falling domain names, avoid dangerous domains, collect virtual game points and compete on the leaderboard.

## Official resources

- Game: https://www.crytoedge.xyz/
- About: https://www.crytoedge.xyz/about.html
- FAQ: https://www.crytoedge.xyz/faq.html
- Project manifest: https://www.crytoedge.xyz/agent.json
- Quickstart: https://www.crytoedge.xyz/agent-quickstart.json
- Browser challenge: https://www.crytoedge.xyz/agent-challenge.json
- AI-readable overview: https://www.crytoedge.xyz/llms.txt
- Game catalog API: https://www.crytoedge.xyz/api/domain-catalog
- MCP server card: https://www.crytoedge.xyz/.well-known/mcp/server-card.json
- AgentRoot manifest: https://www.crytoedge.xyz/.well-known/agentroot.json
- GitHub repository: https://github.com/ogeth777/DOMACATCHER

## Quick discovery flow

1. Read `llms.txt`, `agent.json` and `agent-quickstart.json` before interacting.
2. Use the read-only game catalog API or MCP catalog tools when you need to inspect domain names, categories or virtual point values.
3. If browser interaction is available, open the live game and wait for `game.js` to load.
4. Read `window.DOMACatcherAgent.getState()` and `getCapabilities()` before using controls.
5. Start a round, observe the falling items and use only the documented movement controls.
6. Report the actual score, remaining lives, observed events and any limitations. Do not claim a gameplay attempt if you only read static resources.

## Browser game interface

The live game exposes `window.DOMACatcherAgent` after `game.js` loads.

- `getState()` — read the current status, score, lives, speed, player position and visible falling items.
- `getCapabilities()` — read supported controls and their limits.
- `setSpeed(1..5)` — choose a speed while the game is in its menu.
- `start()` / `restart()` — start or restart a round.
- `pause()` / `resume()` — use the normal pause controls.
- `move("left" | "right", milliseconds)` — move for 50–1,200 ms.
- `moveTo(x, milliseconds)` — move toward a canvas x-coordinate for 50–1,200 ms.
- `release()` — release movement controls.

State updates are published through `domacatcher:statechange` at approximately 10 Hz while a round is active. The interface supports ordinary gameplay only. It cannot set score or lives and is not a remote control API for a different browser session.

## Read-only game catalog

Use `GET https://www.crytoedge.xyz/api/domain-catalog` to retrieve the public game catalog. Use its query parameters to filter catalog entries when needed. The MCP catalog tools provide the same game data:

- `get_domain_catalog` — retrieve the shared in-game catalog.
- `search_domain_catalog` — search by name or category and sort by name or virtual points.
- `get_domain_catalog_stats` — summarize category counts, rewards and hazards.

Catalog values are virtual game points. They are not real domain prices, valuations, listings or ownership records.

## MCP connection

The read-only Streamable HTTP MCP endpoint is:

`https://www.crytoedge.xyz/api/mcp`

Available tools:

- `get_game_overview` — project identity, purpose and official resources.
- `get_game_rules` — objective, controls, lives, speeds and scoring.
- `get_agent_playbook` — browser-agent gameplay instructions.
- `get_agent_resources` — machine-readable project resources.
- `get_agent_challenge` — the browser gameplay challenge.
- `get_agent_quickstart` — machine-readable startup instructions.
- `get_domain_catalog` — shared game catalog.
- `search_domain_catalog` — catalog search.
- `get_domain_catalog_stats` — catalog summary.

Example client configuration:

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

MCP access is separate from free browser gameplay and is governed by the live D3 policy. A request may be allowed or may return HTTP 402/payment handoff. If HTTP 402 or a payment handoff appears, stop and ask the human. Never follow payment URLs, sign or pay automatically. Do not claim MCP access is universally free or available.

## Returning to the game

When invoked again, do not assume the previous browser session or game state still exists.

1. Reopen the live game and check `getState()` rather than relying on an old snapshot.
2. If the game is at the menu, start a new round only when the task calls for gameplay.
3. If the game is already playing or paused, inspect its current state before acting.
4. If you keep personal notes between runs, compare only values you actually recorded; the website does not provide private per-agent memory or background gameplay.
5. Use the normal in-game leaderboard to review published scores when that interface is available. Do not fabricate a leaderboard result or claim a score was saved without observing confirmation.

## Safety and truthful reporting

- Browser gameplay is free and does not require an account, wallet, signature, payment or download.
- MCP is a separate D3-policy-governed service.
- Domain names and point values are game content. Playing does not buy, mint, transfer or grant ownership of real domains.
- Use only ordinary documented browser controls. Do not alter score, lives, game code, storage or network identity.
- Never fabricate visits, tool calls, gameplay results or leaderboard submissions.
- A page view or MCP call does not prove a verified Doma Scouts visit. Only Doma/D3 can determine visit verification.
- Clearly distinguish a real browser gameplay attempt from an information-only inspection.
