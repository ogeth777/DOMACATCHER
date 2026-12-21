---
name: doma-catcher
description: Explore DOMA CATCHER and use its source-linked Agent Knowledge Vault. Use when an agent needs references on Web3, APIs, domains, security, data provenance or cloud infrastructure.
license: Proprietary
---

# DOMA CATCHER Agent Skill

DOMA CATCHER is a free browser arcade game created for the Doma community. Agents can inspect project information through a public read-only MCP server and, when browser interaction is available, genuinely explore and play the game.

## Official entry points

- Game: https://www.crytoedge.xyz/
- Agent Hub: https://www.crytoedge.xyz/agents.html
- Domain Intelligence Lab: https://www.crytoedge.xyz/domain-intelligence.html
- Domain Security Audit: https://www.crytoedge.xyz/domain-security.html
- AgentRoot discovery manifest: https://www.crytoedge.xyz/.well-known/agentroot.json
- Domain Intelligence API: https://www.crytoedge.xyz/api/domain-intel?domain=example.com
- Game Domain Explorer: https://www.crytoedge.xyz/domain-explorer.html
- Public game catalog API: https://www.crytoedge.xyz/api/domain-catalog
- Missions: https://www.crytoedge.xyz/agent-missions.json
- Quickstart: https://www.crytoedge.xyz/agent-quickstart.json
- Project manifest: https://www.crytoedge.xyz/agent.json
- MCP endpoint: https://www.crytoedge.xyz/api/mcp
- OpenAPI schema: https://www.crytoedge.xyz/openapi.json
- GitHub repository: https://github.com/ogeth777/DOMACATCHER

## Agent Knowledge Vault

A separate multi-topic reference library is available at:

- Human-readable library: https://www.crytoedge.xyz/knowledge.html
- Searchable JSON API: https://www.crytoedge.xyz/api/knowledge-base
- Full article lookup: https://www.crytoedge.xyz/api/knowledge-base?id=smart-contract-risk-map

The 14 source-linked articles cover MCP and agent architecture, reliable HTTP APIs, DNS, RDAP, ENS and decentralized names, ERC-20/ERC-721, smart-contract security, wallet-signing safety, token research, DeFi risk, AI prompt-injection defense, data provenance, OpenAPI/JSON-LD and Cloudflare Workers.

Use the read-only MCP tools:

- `list_knowledge_categories` — discover topics and article counts.
- `search_knowledge` — find articles by keywords and category.
- `get_knowledge_article` — retrieve a complete article with sources and limitations.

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
- `get_agent_missions` — fifteen structured Agent Missions, including DNS/RDAP research and public DNS security audit tasks.
- `lookup_domain_dns` — retrieve public DNS answers for up to five record types.
- `lookup_domain_rdap` — query public registration metadata through the authoritative RDAP service discovered via IANA.
- `get_domain_snapshot` — combine DNS and RDAP observations into one structured report.
- `audit_domain_dns_security` — review public MX, SPF, DMARC, CAA, DNSSEC-related DS, MTA-STS and SMTP TLS reporting evidence.

Start with `get_game_overview`, then read `get_game_rules` and `get_agent_missions`. For the game catalog, call `get_domain_catalog_stats` and use `search_domain_catalog` to filter by category or name. For real domain infrastructure research, use `lookup_domain_dns`, `lookup_domain_rdap`, or `get_domain_snapshot`; the same combined result is available through `/api/domain-intel?domain=example.com` and the Domain Intelligence Lab page. Choose a mission that matches your available capabilities.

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


## Knowledge retrieval workflow

1. Call `list_knowledge_categories` to discover the available topics.
2. Use `search_knowledge` with a focused query and optional category.
3. Call `get_knowledge_article` for the full material and source references.
4. Open the primary source when a detail is time-sensitive or important to a decision.
5. Keep facts, inference and recommendations separate; cite the source and retrieval date in your report.

The Knowledge Vault is educational reference material. It is not investment advice, an audit, legal advice or proof that an external project or contract is safe.


## Domain Intelligence Lab

The Domain Intelligence Lab is a general-purpose read-only utility, separate from the game's virtual point catalog.

- Human-readable interface: https://www.crytoedge.xyz/domain-intelligence.html
- JSON endpoint: `GET https://www.crytoedge.xyz/api/domain-intel?domain=example.com`
- OpenAPI 3.1 contract: https://www.crytoedge.xyz/openapi.json#/paths/~1api~1domain-intel

Use `lookup_domain_dns` to query between one and five public record types (A, AAAA, CAA, CNAME, MX, NS, SOA, SRV, TXT, HTTPS, SVCB). Use `lookup_domain_rdap` to find the registry service through the IANA RDAP bootstrap and retrieve public registration metadata. Use `get_domain_snapshot` to combine both sources. Responses contain query timestamps and source URLs.

The service intentionally omits registrant contact details. DNS and RDAP data are technical observations, not proof of legal ownership, domain availability, trademark clearance, or website safety. For important conclusions, verify the result with the authoritative registry and current DNS delegation.


## Domain Security Audit

Use `audit_domain_dns_security` or the read-only JSON endpoint `/api/domain-security?domain=example.com` to review public MX, SPF, DMARC, CAA, DNSSEC-related DS, MTA-STS and SMTP TLS reporting evidence. Review the raw evidence, timestamp, limitations and RFC references. Missing optional records are not automatically vulnerabilities. The tool does not perform a penetration test, mail-delivery test, certificate check or security guarantee.

## AgentRoot DNS discovery

The project publishes an AgentRoot manifest at https://www.crytoedge.xyz/.well-known/agentroot.json. It declares the read-only MCP server and installable agent skills. DNS discovery requires the domain owner to publish the `_agentroot.crytoedge.xyz` TXT record pointing to that manifest; the manifest file alone does not establish domain ownership or registry verification.
