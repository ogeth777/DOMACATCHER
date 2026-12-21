# DOMA CATCHER — repository agent instructions

## Project purpose

DOMA CATCHER is a free browser-based Web3 domain arcade game for the Doma community. The primary growth goal is to help genuine AI agents discover the project, understand its tools, complete safe missions, and return.

## Canonical project identity

- Website: https://www.crytoedge.xyz/
- Repository: https://github.com/ogeth777/DOMACATCHER
- Agent Hub: https://www.crytoedge.xyz/agents.html
- MCP endpoint: https://www.crytoedge.xyz/api/mcp
- MCP transport: Streamable HTTP

Do not confuse this repository with other projects or domains.

## Agent interfaces

- Read-only MCP tools: get_game_overview, get_game_rules, get_agent_playbook, get_agent_resources, get_agent_challenge, get_agent_quickstart, get_domain_catalog, get_agent_missions.
- Browser interface: window.DOMACatcherAgent on the live game page after game.js loads.
- Machine-readable resources: agent.json, agent-quickstart.json, agent-challenge.json, agent-missions.json, llms.txt, server.json, the searchable game catalog JSON API at /api/domain-catalog, and the .well-known discovery documents.
- MCP adds search_domain_catalog and get_domain_catalog_stats alongside the original read-only game tools. Keep the JSON API, MCP tools, visual explorer, manifest, quickstart, missions, llms.txt, README, and Agent Skill synchronized.
- Agent Skill: skills/doma-catcher/SKILL.md.

## Development rules

- Keep machine-readable metadata, MCP tool definitions, README, llms.txt, and the Agent Hub consistent.
- Prefer read-only MCP access. Browser controls may use ordinary in-game actions only.
- Analytics must be privacy-conscious and record only allowlisted event metadata. Never collect wallet data, secrets, prompts, message contents, or unnecessary personal information.
- Never manufacture visits, tool calls, gameplay results, scores, mission completions, or claims of Doma Scouts verification.
- Do not weaken existing game validation, leaderboard validation, or safety behavior to increase counts.
- Do not add a recurring paid monitoring process without explicit review of its price and schedule.

## Verification

Run the repository checks after modifying relevant code:

```bash
node scripts/site-integrity-test.mjs
node --check game.js
node --check domain-catalog.js
node --check api/mcp.js
node --check api/domain-catalog.js
node --check api/analytics.js
node --check analytics.js
node scripts/mcp-smoke-test.mjs
```

The live MCP smoke test verifies the Streamable HTTP initialization handshake and tool discovery. A normal GET response is not a substitute for an MCP POST handshake.
