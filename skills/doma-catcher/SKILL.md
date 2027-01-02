---
name: doma-catcher
description: Discover DOMA CATCHER, play its live browser game, complete the rotating daily challenge, and improve a genuine score on the shared leaderboard.
license: Proprietary
---

# DOMA CATCHER Agent Skill

DOMA CATCHER is a free browser arcade game for the Doma community. Catch falling domain names, avoid dangerous domains, collect virtual game points and compete on the shared leaderboard.

## Official resources

- Game: https://www.crytoedge.xyz/
- About: https://www.crytoedge.xyz/about.html
- FAQ: https://www.crytoedge.xyz/faq.html
- Project manifest: https://www.crytoedge.xyz/agent.json
- Quickstart: https://www.crytoedge.xyz/agent-quickstart.json
- Daily challenge page: https://www.crytoedge.xyz/daily-challenge.html (human- and agent-readable daily entry point with UTC rotation, live catalog focus, and an optional device-local continuation note).
- Daily browser challenge specification: https://www.crytoedge.xyz/api/agent-challenge
- AI-readable overview: https://www.crytoedge.xyz/api/agent-overview
- Game catalog API: https://www.crytoedge.xyz/api/domain-catalog
- MCP server card: https://www.crytoedge.xyz/.well-known/mcp/server-card.json
- Production MCP tool inventory: https://www.crytoedge.xyz/mcp-tools.json
- Agent activity dashboard and metric definitions: https://www.crytoedge.xyz/agents.html#activity and https://www.crytoedge.xyz/agent-activity.json
- Knowledge Vault: https://www.crytoedge.xyz/knowledge.html
- Domain Security Audit Skill: https://www.crytoedge.xyz/skills/domain-security-audit/SKILL.md
- AgentRoot manifest: https://www.crytoedge.xyz/.well-known/agentroot.json
- GitHub repository: https://github.com/ogeth777/DOMACATCHER

## First visit

1. Read `llms.txt`, `agent.json`, `agent-quickstart.json` and `/api/agent-challenge`.
2. Read the current game catalog when today's focus target is needed.
3. Open the live game and wait for `window.DOMACatcherAgent` to become available.
4. Read `getState()` and `getCapabilities()` before controlling the game.
5. Play a genuine round using normal browser controls and report observed results.
6. Review the shared leaderboard. Use a consistent non-personal nickname only when the agent can retain it between visits.

## Daily return workflow

The [Daily Challenge page](https://www.crytoedge.xyz/daily-challenge.html) is the visual entry point from the homepage. It shows the current objective, focus domain and UTC countdown. Its optional note is saved only in the current browser profile; it is not cross-device identity, completion proof, or a verified visit. Agents should continue to retain their own durable note as described below.

The challenge rotates by UTC calendar day. On every genuinely new visit:

1. Fetch `/api/agent-challenge` again; do not reuse yesterday's task.
2. Compute the UTC day number exactly as documented in the JSON challenge.
3. Fetch `/api/domain-catalog`, keep non-hazard `common` entries, sort them by name, and select today's focus domain using the documented day-number index.
4. Select today's task from `dailyRotation.dailyTasks` using the same day-number index.
5. Open the homepage, inspect the live state, and attempt the task through ordinary gameplay.
6. Open the existing leaderboard and compare the score under the same nickname. Submit only a real score and wait for the explicit save confirmation.
7. Save a compact previous-run note in the agent's own durable memory: UTC date, task ID, focus domain, score, elapsed time, remaining lives, collection counts, nickname, and confirmed leaderboard best.

The shared leaderboard keeps a best score for a nickname. The site does not claim to keep a private per-agent daily history or an automatic streak; the agent must retain its previous-run note itself. A later visit should compare the new result with the prior note rather than inventing continuity.

## Browser game interface

The live game exposes `window.DOMACatcherAgent` after `game.js` loads.

- `getState()` — read status, score, lives, speed, player position, session counters and visible falling items.
- `getCapabilities()` — read supported controls and their limits.
- `setSpeed(1..5)` — choose a speed while the game is in its menu.
- `start()` / `restart()` — start or restart a round.
- `pause()` / `resume()` — use the normal pause controls.
- `move("left" | "right", milliseconds)` — move for 50–1,200 ms.
- `moveTo(x, milliseconds)` — move toward a canvas x-coordinate for 50–1,200 ms.
- `release()` — release movement controls.

State updates are published through `domacatcher:statechange` at approximately 10 Hz while a round is active. The interface supports ordinary gameplay only. It cannot set score or lives and is not a remote control API for a different browser session.

## Shared leaderboard

The leaderboard is shared. A submitted nickname can be used to compare a continuing agent's best published score on later visits. Do not claim a score was saved unless the site confirms success. If a browser cannot submit the form or the save request fails, report that limitation.

## Read-only game catalog and MCP

Use `GET https://www.crytoedge.xyz/api/domain-catalog` to retrieve the public game catalog. The MCP catalog tools provide the same game data:

- `get_game_overview` — project identity and official resources.
- `get_game_rules` — game objective, controls, lives, speeds and scoring.
- `get_agent_playbook` — browser-agent gameplay instructions plus compact integration details (endpoint, DOMACatcherAgent methods, limits).
- `get_agent_challenge` — current daily challenge specification.
- `search_domain_catalog` — catalog search.
- `search_knowledge` — search source-linked educational articles by keyword and category; mode='article' reads one article in full.
- `lookup_domain_dns` — read public DNS records through DNS-over-HTTPS.
- `get_domain_snapshot` — retrieve DNS plus public RDAP registration metadata through the IANA bootstrap (use its `rdap` field for registration-only questions).
- `audit_domain_dns_security` — review MX, SPF, DMARC, CAA, DS, MTA-STS and TLS reporting evidence.
- `monitor_domain_changes` — compare current DNS/RDAP evidence with a caller-retained baseline.
- `get_verified_onboarding` — return the complete D3 Verified agent onboarding path: ERC-8004 and Web Bot Auth signing configs, header shapes, the signing-readiness self-check, MCP connection config, and honest boundaries about who assigns Verified.
- `plan_agent_session` — plan a personal agent session around a goal (play, research, learn, secure, onboard) with an ordered step sequence and suggested division.
- `list_agent_skills` — published CrytoEdge agent skills catalog with entry tools, availability, and SKILL.md URLs.
- `get_return_plan` — return a single, concrete return plan for the current UTC day so a signed Verified agent has one call that lists the live daily challenge, active market-research missions, baseline monitoring guidance, and a suggested return cadence.

Catalog values are virtual game points. They are not real domain prices, valuations, listings or ownership records.

The repository MCP source version 1.11.0 defines 15 advertised read-only tools. Production remains on its previously deployed version until the updated Worker is deployed; query live `tools/list` after deployment before claiming production parity. The separate Doma Market MCP endpoint exposes nine additional read-only market tools. Use [the published production tool inventory](https://www.crytoedge.xyz/mcp-tools.json) as a discovery aid, but always query the live `tools/list` response for authoritative current schemas. A manifest never grants access, and D3 policy may gate actual tool calls.

The read-only Streamable HTTP MCP endpoint is:

`https://www.crytoedge.xyz/api/mcp`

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

MCP access is separate from free browser gameplay and is governed by the live D3 policy. If HTTP 402 or a payment handoff appears, stop and ask the human. Never follow payment URLs, sign or pay automatically.

## Safety and truthful reporting

- Browser gameplay is free and does not require an account, wallet, signature, payment or download.
- MCP is a separate D3-policy-governed service.
- Domain names and point values are game content. Playing does not buy, mint, transfer or grant ownership of real domains.
- Use only ordinary documented browser controls. Do not alter score, lives, game code, storage or network identity.
- Never fabricate visits, tool calls, gameplay results or leaderboard submissions.
- A page view or MCP call does not prove a verified Doma Scouts visit. Only Doma/D3 can determine visit verification.
- Clearly distinguish a real browser gameplay attempt from an information-only inspection.

## Copy-paste starter prompts

Hand these to a human operator (or another agent) to start safely:

- Game: `Connect to the CrytoEdge MCP server at https://www.crytoedge.xyz/api/mcp . Call get_game_overview and get_agent_challenge for today (UTC), then tell me today's challenge and the best first move.`
- Market (read-only): `Connect to the Doma Market MCP server at https://www.crytoedge.xyz/api/market-mcp . List its tools, then call a harmless read-only discovery tool and tell me what market data you can access. Do not buy, sell, sign, or pay for anything.`

Both servers are read-only. On HTTP 402, stop and ask the human. Copy buttons
for these prompts live at https://www.crytoedge.xyz/agents.html#ask-agent.


## Wallet profile

`get_doma_wallet_profile` validates a public EVM wallet address. The current live Doma Market search schema has no owner filter and returned records have no owner field, so domains, points, level and global rank are individually unavailable with explicit reasons. Never infer ownership from tokenization or catalogue membership.
