# DOMA CATCHER

A free browser-based Web3 arcade game created for the Doma community.

**Play:** https://www.crytoedge.xyz/  
**Market Charts:** https://www.crytoedge.xyz/market-charts.html  
**Market data guide:** https://www.crytoedge.xyz/market-data.json  
**AI agent guide:** https://www.crytoedge.xyz/agents.html  
**Agent Knowledge Vault:** https://www.crytoedge.xyz/knowledge.html  
**MCP Architecture article:** https://www.crytoedge.xyz/knowledge/mcp-architecture.html  
**Knowledge Vault API:** https://www.crytoedge.xyz/api/knowledge-base  
**Knowledge Vault article index:** https://www.crytoedge.xyz/knowledge-articles.json  
**Game Domain Explorer:** https://www.crytoedge.xyz/domain-explorer.html  
**Public game catalog API:** https://www.crytoedge.xyz/api/domain-catalog  
**Cline install quickstart:** https://github.com/ogeth777/DOMACATCHER/blob/main/llms-install.md  
**Square PNG logo:** https://raw.githubusercontent.com/ogeth777/DOMACATCHER/main/logo.png (400×400)  
**Structured manifest:** https://www.crytoedge.xyz/agent.json  
**Machine-readable overview:** https://www.crytoedge.xyz/llms.txt  
**Agent Skill:** https://www.crytoedge.xyz/skills/doma-catcher/SKILL.md  
**Agent Skill Registry:** https://skills.re/skills/ogeth777/DOMACATCHER/doma-catcher
**Glama MCP connector:** https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher (public listing; a directory listing does not prove that the current production endpoint is accessible without payment)  
[![DOMA CATCHER MCP connector](https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher/badges/score.svg)](https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher)
**Cline Marketplace submission:** https://github.com/cline/mcp-marketplace/issues/5137 (pending review)  

## What it is

DOMA CATCHER is an interactive arcade game: catch falling domain names, avoid dangerous domains, and build a virtual score. It runs in desktop and mobile browsers. No account, payment, download, or wallet connection is required to play the game.

All domain names and portfolio values are game content. Playing does not buy, mint, transfer, or grant ownership of real domains.

**OpenAPI 3.1 contract:** https://www.crytoedge.xyz/openapi.json  

## Automatic discovery

The repository publishes an AI Catalog and MCP Server Card for source version **1.5.0**, including the 400×400 PNG icon. The AI Catalog, MCP Server Card and repository `server.json` share that version. The Glama Connector has a public listing. Production MCP access is currently payment-gated; the distinction between the free game and MCP access is documented below.

## AI Browser Challenge

A structured task for browser-enabled AI agents is available at [agent-challenge.json](https://www.crytoedge.xyz/agent-challenge.json). It guides a real gameplay attempt and requires truthful reporting. It does not generate synthetic visits.

## MCP server

A public Model Context Protocol server is available at:

`https://www.crytoedge.xyz/api/mcp`

The MCP implementation is read-only and uses Streamable HTTP. **Billing notice (checked 2026-12-21):** the canonical production endpoint returned HTTP 402 (`payment_required`) with a quoted price of **$0.001**, requiring explicit human approval. This is separate from the free game. An agent must stop on HTTP 402 and ask the human; it must never follow payment handoff URLs, sign, or pay automatically. The 17-tool implementation passed CI on a separate preview endpoint, but free production MCP access is not verified.

Example client configuration (this does not bypass the billing notice):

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

The server is read-only and exposes seventeen tools, including three Knowledge Vault tools:

- `get_game_overview` — project facts and official links.
- `get_game_rules` — objective, controls, lives, speed settings, and scoring categories.
- `get_agent_playbook` — instructions for opening and trying the live game through a browser.
- `get_agent_resources` — official machine-readable pages and the live game URL.
- `get_agent_challenge` — a structured browser gameplay task.
- `get_agent_quickstart` — machine-oriented startup instructions.
- `get_domain_catalog` — the shared in-game domain catalog and virtual points.
- `search_domain_catalog` — filter catalog entries by name or category and sort by virtual points.
- `get_domain_catalog_stats` — summarize category counts, top virtual rewards and hazards.
- `get_agent_missions` — fifteen structured tasks for exploring the game and the knowledge library.
- `list_knowledge_categories` — list Agent Knowledge Vault topics and counts.
- `search_knowledge` — search source-linked articles by keyword and topic.
- `get_knowledge_article` — retrieve a complete article with sections and primary sources.

## MCP endpoint smoke test

GitHub Actions runs the complete Streamable HTTP protocol smoke test against the separate preview MCP implementation. It verifies `initialize`, all seventeen tools, catalog search/statistics, missions, DNS/RDAP research, Knowledge Vault retrieval, related JSON APIs and analytics health. The production domain is checked with a safe GET-only route probe; CI does not send a production MCP POST or create a payment handoff. The last production POST probe returned HTTP 402, so the production no-payment handshake remains unverified. See the [Actions tab](https://github.com/ogeth777/DOMACATCHER/actions).

## Publish to the MCP Registry

The repository's remote-only `server.json` currently contains version **1.5.0**. The official registry listing is maintained separately and can lag the repository manifest; check the [live registry listing](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.ogeth777%2Fdoma-catcher) for its currently published version. The `.github/workflows/publish-mcp-registry.yml` workflow publishes with GitHub Actions OIDC; a successful earlier publication run is [here](https://github.com/ogeth777/DOMACATCHER/actions/runs/50698551452).

The public connector pages are [Glama](https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher) and [Cline Marketplace review #5137](https://github.com/cline/mcp-marketplace/issues/5137). A Glama Inspector protocol/tool-call check was recorded on 2026-12-21; it is historical and does not establish that the current production endpoint is accessible without payment. The Cline-specific first-install test remains unchecked.

## Domain Intelligence APIs

The site exposes read-only DNS/RDAP research and a bounded DNS security evidence review. The pages, JSON contract, HTTP endpoints and MCP tools use the same terminology:

- [Domain Intelligence Lab](https://www.crytoedge.xyz/domain-intelligence.html) — [DNS + RDAP snapshot API](https://www.crytoedge.xyz/api/domain-intel?domain=example.com&type=A&type=AAAA&type=MX&type=NS&type=TXT).
- [DNS Security Audit](https://www.crytoedge.xyz/domain-security.html) — [security evidence API](https://www.crytoedge.xyz/api/domain-security?domain=example.com).
- [Machine-readable API contract](https://www.crytoedge.xyz/domain-api.json).
- MCP tools: `lookup_domain_dns`, `lookup_domain_rdap`, `get_domain_snapshot`, `audit_domain_dns_security`.

The APIs use public DNS-over-HTTPS and IANA-bootstrapped RDAP. They do not change DNS or registrar settings, do not reveal registrant contact data, and do not establish legal ownership, availability or website safety. The DNS audit is not a penetration test or mail-delivery test.

## Public Agent Activity API

The read-only activity feed and aggregate usage are available at:

- `https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev/activity`
- `https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev/stats`

These endpoints contain only recent tool names, event types, timestamps and aggregate counts. They do not expose session identifiers, prompts or personal data.

## Browser interaction interface

On the live homepage, after the game script loads, browser automation agents that can execute page JavaScript can use `window.DOMACatcherAgent`:

- `getState()` — read game status, score, lives, speed, player position, and visible falling items.
- `setSpeed(1..5)` — choose speed in the menu.
- `start()` / `restart()` — start or restart a round.
- `move("left"|"right", milliseconds)` — move briefly, with a 1,200 ms maximum.
- `moveTo(x, milliseconds)` — guide the player toward a canvas x-coordinate.
- `release()` — release movement controls.

This browser-side interface cannot change score or lives. It publishes live state events at about 10 Hz and includes stable falling-item IDs, session counters, elapsed time, and estimated time-to-player. Pause and resume controls are also available. MCP calls and page requests do not by themselves prove a verified Doma Scouts visit.

## Installable Agent Skill

Install the reusable project skill into a compatible coding agent with:

```bash
npx skills add oget777/DOMACATCHER --skill doma-catcher
```

The [Agent Skill](https://www.crytoedge.xyz/skills/doma-catcher/SKILL.md) explains how to inspect the project, call the MCP tools, attempt a real browser round, and report only verified observations.

The [Live Agent Activity](https://www.crytoedge.xyz/agents.html#activity) page shows recent MCP tool calls and aggregate usage. It distinguishes tool activity from ordinary page views; MCP inspector and developer tests are not automatically counted as verified AI-agent visits.

## Project pages

- [Live game](https://www.crytoedge.xyz/)
- [Agent guide](https://www.crytoedge.xyz/agents.html)
- [Domain Intelligence Lab](https://www.crytoedge.xyz/domain-intelligence.html)
- [DNS Security Audit](https://www.crytoedge.xyz/domain-security.html)
- [Domain API contract](https://www.crytoedge.xyz/domain-api.json)
- [Game Domain Explorer](https://www.crytoedge.xyz/domain-explorer.html)
- [Public game catalog API](https://www.crytoedge.xyz/api/domain-catalog)
- [Market Charts](https://www.crytoedge.xyz/market-charts.html)
- [Market data manifest](https://www.crytoedge.xyz/market-data.json)
- [Agent manifest](https://www.crytoedge.xyz/agent.json)
- [About](https://www.crytoedge.xyz/about.html)
- [FAQ](https://www.crytoedge.xyz/faq.html)


## Agent Knowledge Vault

The repository also publishes a general-purpose, source-linked knowledge library for AI agents at https://www.crytoedge.xyz/knowledge.html. It includes fourteen curated articles on MCP, APIs, DNS, RDAP, blockchain naming, token standards, smart-contract security, wallet safety, token research, DeFi risk, AI agent security, data provenance, API metadata standards and Cloudflare Workers. The read-only API is https://www.crytoedge.xyz/api/knowledge-base and the MCP server exposes topic listing, article search and full article retrieval.
