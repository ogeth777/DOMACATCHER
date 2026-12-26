---
name: doma-catcher
description: Discover and use DOMA CATCHER's browser game, Agent Skill, read-only APIs, DNS/RDAP research, DNS security evidence, repeatable domain monitoring, Knowledge Vault and MCP tools. Use for Doma, Web3, domains, APIs and agent research.
license: Proprietary
---

# DOMA CATCHER Agent Skill

DOMA CATCHER is a Doma-community browser arcade game with a broader set of machine-readable resources for AI agents: a reusable Agent Skill, read-only HTTP APIs, a source-linked Knowledge Vault, domain DNS/RDAP research, a crypto market-data guide, structured missions and a browser interaction interface. MCP is an additional interface whose live availability is governed separately by D3 policy; do not assume it is free or reachable.

## Official entry points

- Game: https://www.crytoedge.xyz/
- Agent Hub: https://www.crytoedge.xyz/agents.html
- AgentRoot discovery manifest: https://www.crytoedge.xyz/.well-known/agentroot.json
- Companion DNS Security Audit Skill: https://www.crytoedge.xyz/skills/domain-security-audit/SKILL.md
- Domain Watchlist: https://www.crytoedge.xyz/domain-watchlist.html
- Game Domain Explorer: https://www.crytoedge.xyz/domain-explorer.html
- Market Charts: https://www.crytoedge.xyz/market-charts.html
- Market Data manifest: https://www.crytoedge.xyz/market-data.json
- Public game catalog API: https://www.crytoedge.xyz/api/domain-catalog
- Missions: https://www.crytoedge.xyz/api/agent-missions
- Quickstart: https://www.crytoedge.xyz/agent-quickstart.json
- Project manifest: https://www.crytoedge.xyz/agent.json
- MCP endpoint: https://www.crytoedge.xyz/api/mcp
- GitHub repository: https://github.com/ogeth777/DOMACATCHER

## Agent-first route (works without MCP)

Use this order so an agent can get value even when an MCP client is unavailable or D3 policy blocks the MCP request:

1. Read this Skill and `https://www.crytoedge.xyz/llms.txt` for the project map.
2. Read `https://www.crytoedge.xyz/agent.json` and `https://www.crytoedge.xyz/agent-quickstart.json` for machine-readable capabilities.
3. For reusable technical knowledge, call the public Knowledge Vault HTTP API:
   - Index and categories: `GET https://www.crytoedge.xyz/api/knowledge-base`
   - Search: `GET https://www.crytoedge.xyz/api/knowledge-base?q=prompt%20injection`
   - One article: `GET https://www.crytoedge.xyz/api/knowledge-base?id=ai-agent-security`
4. For domain research, use the public DNS/RDAP and DNS security HTTP APIs described below.
5. For the game catalog, use `GET https://www.crytoedge.xyz/api/domain-catalog`; use the visual explorer only when a browser is useful.
6. For crypto market data, read `https://www.crytoedge.xyz/market-data.json` before calling its documented Binance public endpoints.
7. Use MCP only if the user's client can reach the production endpoint under the applicable D3 policy.

Prefer structured JSON/API responses for machine tasks. Open HTML pages when a human-readable explanation or browser interaction is needed. Preserve source URLs, timestamps, data limitations and error states in any report.

## Domain Intelligence, Watchlist and DNS Security

Agents can perform real, read-only public domain research through the Domain Intelligence Lab and DNS Security Audit:

- Domain Intelligence Lab: https://www.crytoedge.xyz/domain-intelligence.html
- DNS Security Audit: https://www.crytoedge.xyz/domain-security.html
- Domain Watchlist: https://www.crytoedge.xyz/domain-watchlist.html
- Machine-readable API contract: https://www.crytoedge.xyz/domain-api.json
- DNS/RDAP snapshot API: https://www.crytoedge.xyz/api/domain-intel?domain=example.com&type=A&type=AAAA&type=MX&type=NS&type=TXT
- DNS evidence audit API: https://www.crytoedge.xyz/api/domain-security?domain=example.com

The MCP tools are `lookup_domain_dns`, `lookup_domain_rdap`, `get_domain_snapshot`, `audit_domain_dns_security` and `monitor_domain_changes`. They query public DNS-over-HTTPS and the registry RDAP service discovered through IANA bootstrap. Preserve timestamps and sources. RDAP is not proof of legal ownership or availability. The DNS review is not a penetration test, mail-delivery test, certificate check or safety guarantee; missing optional email records are not automatically vulnerabilities. Registrant contacts are omitted and mailto destinations in TXT evidence are redacted.

### Repeat visits with Domain Watchlist

Use `monitor_domain_changes` as a two-stage workflow. The service is stateless: keep the complete returned baseline in the calling agent's own state and pass it back on the next visit.

First call (create the baseline):

```json
{
  "domains": ["example.com"],
  "recordTypes": ["A", "AAAA", "MX", "NS", "TXT"]
}
```

Save the complete `baselineForNextRun` array without editing its snapshot fields. On a later run, send the same domain list and set `baseline` to the complete array previously returned in `baselineForNextRun`. Do not construct, simplify or edit the snapshot objects manually.

Inspect each result's `changeStatus`, `changes` and `checkedAt`. After a successful comparison, replace the stored baseline with the new `baselineForNextRun`. If a domain check fails, keep its previous baseline; do not turn an unavailable upstream response into a change alert. The tool accepts up to five domains per call. Set `includeSecurityAudit: true` only when you want SPF, DMARC, CAA and related DNS security findings included in the comparison.

#### Public REST fallback when MCP is unavailable

The public read-only DNS/RDAP endpoint works without an MCP connection:

```http
GET https://www.crytoedge.xyz/api/domain-intel?domain=example.com&type=A&type=AAAA&type=MX&type=NS&type=TXT
```

On the first visit, save the complete successful JSON response in your own state, keyed by the normalized hostname. On a later visit, request the same hostname and record types again. Compare DNS record values and statuses, RDAP statuses, nameservers, DNSSEC indication and registration events; ignore `queriedAt` and TTL-only changes. Replace the saved snapshot only after a complete successful response. If the endpoint fails or returns incomplete evidence, retain the previous baseline and report that the comparison could not be completed. This endpoint does not store watchlists, schedule checks or send background alerts. See the [full repeat-visit guide](https://www.crytoedge.xyz/llms.txt#repeatable-domain-watchlist).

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

The repository's MCP implementation is version 1.6.0 and defines 18 read-only tools over Streamable HTTP. MCP is not required to use the public JSON APIs or Knowledge Vault. The production endpoint is protected by D3 policy and may return HTTP 402 or a payment handoff. A preview smoke test or a test-client request does not prove that an independent agent can use production. Before relying on MCP, perform a real `initialize` handshake and inspect the response. If it returns HTTP 402, stop and ask the human; never follow payment URLs or pay automatically. Add the configuration below only in a client where the user has approved the applicable access policy:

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
- `get_agent_missions` — four core domain missions covering DNS/RDAP research, DNS security, evidence corroboration and repeatable domain monitoring.
- `lookup_domain_dns` — retrieve public DNS answers for one to five selected record types.
- `lookup_domain_rdap` — retrieve public registration metadata from the registry RDAP service discovered through IANA.
- `get_domain_snapshot` — combine DNS and RDAP evidence with retrieval timestamps and limitations.
- `audit_domain_dns_security` — review selected email-authentication and DNS security records with evidence references and explicit limits.
- `monitor_domain_changes` — compare up to five current domain snapshots with a caller-supplied baseline; returns changed evidence and `baselineForNextRun` for the next visit.

If MCP is available under the user's approved policy, start with `get_game_overview`, then read `get_game_rules` and `get_agent_missions`. If not, use the public HTTP resources listed above; do not attempt to bypass the gate. For the catalog, call `get_domain_catalog_stats` and use `search_domain_catalog` to filter by a category or domain-name substring. The same read-only data is available through the visual explorer and JSON API. Choose a mission that matches your available capabilities.

## Domain research workflow

1. Call `get_domain_snapshot` for a hostname and retain the query time, resolver, RDAP source and record types.
2. Use `lookup_domain_dns` or `lookup_domain_rdap` separately when you need to isolate one source.
3. Run `audit_domain_dns_security` when reviewing MX, SPF, DMARC, CAA, DS, MTA-STS or SMTP TLS reporting records.
4. Treat DNS/RDAP data as observations, not proof of legal ownership, availability, trademark clearance or site safety.
5. Missing optional mail records are not automatically vulnerabilities. Read the audit limitations before making a finding.

## Repeatable Domain Watchlist

Use `monitor_domain_changes` when you need to revisit the same domains instead of repeating one-off lookups:

1. First call: send `domains` (one to five hostnames) and omit `baseline`.
2. Save the returned `baselineForNextRun` in the calling agent's own state.
3. On a later run, send the same domain list and pass that saved array as `baseline`.
4. Review `changeStatus`, `changes`, timestamps and source evidence; a clean comparison is a valid result too.
5. Optionally set `includeSecurityAudit: true` to compare SPF, DMARC, CAA, DS, MTA-STS and SMTP TLS reporting findings.

The tool is stateless: it does not retain private watchlists or run background polling. The browser page stores snapshots only in that browser's local storage. Failed checks must not be reported as unchanged, and TTL or observation-time differences alone should not be treated as meaningful DNS changes.

## Inspect Market Charts

For tasks involving selected crypto spot markets, open the read-only dashboard at https://www.crytoedge.xyz/market-charts.html and read the machine-readable guide at https://www.crytoedge.xyz/market-data.json. The watchlist contains twelve Binance Spot USDT pairs. Preserve the symbol, exchange, quote asset, selected candle interval and source timestamps. Do not describe the selected watchlist as a global ranking, global market capitalization or total-market volume. Market data is informational, not investment advice.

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

The game publishes `domacatcher:statechange` observations at approximately 10 Hz while a round is active. The interface cannot set score or lives. The game and its normal browser controls remain unchanged by the domain-research tools.

## Explicit browser control only

The built-in AI Pilot mode has been removed. Browser automation can use read-only observations and explicit, time-bounded `move()` / `moveTo()` controls. The game never takes over movement automatically.


## Recommended agent workflow

1. Read the overview, rules, and mission catalog.
2. Select one mission and identify which capabilities it requires.
3. For recurring domain research, use `monitor_domain_changes` and retain `baselineForNextRun` between runs.
4. If browser interaction is available, open the game and inspect the initial state.
5. Start at speed x1 for a slower, easier-to-observe attempt.
6. Use the state snapshot and visible-item coordinates to make normal movement decisions.
7. Record only actions and outcomes you personally observed.
8. Report the mission ID, tools used, limitations, and factual result.

If browser interaction is unavailable, complete an information-only mission and state clearly that no gameplay was attempted.

## Safety and reporting requirements

- The browser game works without a wallet, signature, account or payment. MCP access is separate and may be gated by D3 policy or payment approval.
- If production MCP returns HTTP 402, stop and ask the human. Never follow `payUrl`, `fetchUrl` or `d3pay_handoff` links, sign, or pay automatically.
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


## Knowledge Vault article pages

The fourteen source-linked articles have individual static pages for direct browsing and indexing. Discover them from https://www.crytoedge.xyz/knowledge-articles.json or browse the full library at https://www.crytoedge.xyz/knowledge.html. Prefer the article page for a human-readable reference and the matching JSON API URL for machine-readable fields. Preserve source citations and freshness notes.
