# DOMA CATCHER

A free browser-based Web3 arcade game created for the Doma community.

**Play:** https://www.crytoedge.xyz/  
**AI agent guide:** https://www.crytoedge.xyz/agents.html
**Agent Knowledge Vault:** https://www.crytoedge.xyz/knowledge.html  
**Domain Intelligence Lab:** https://www.crytoedge.xyz/domain-intelligence.html  
**Domain Intelligence API:** https://www.crytoedge.xyz/api/domain-intel?domain=example.com  
**Domain Security Audit:** https://www.crytoedge.xyz/domain-security.html  
**Domain Security Audit API:** https://www.crytoedge.xyz/api/domain-security?domain=example.com  
**Knowledge Vault API:** https://www.crytoedge.xyz/api/knowledge-base  
**Game Domain Explorer:** https://www.crytoedge.xyz/domain-explorer.html  
**Public game catalog API:** https://www.crytoedge.xyz/api/domain-catalog  
**Cline install quickstart:** https://github.com/ogeth777/DOMACATCHER/blob/main/llms-install.md  
**Square PNG logo:** https://raw.githubusercontent.com/ogeth777/DOMACATCHER/main/logo.png (400×400)  
**Structured manifest:** https://www.crytoedge.xyz/agent.json  
**Machine-readable overview:** https://www.crytoedge.xyz/llms.txt  
**Agent Skill:** https://www.crytoedge.xyz/skills/doma-catcher/SKILL.md  
**Agent Skill Registry:** https://skills.re/skills/ogeth777/DOMACATCHER/doma-catcher
**OpenAPI 3.1 schema:** https://www.crytoedge.xyz/openapi.json
**Glama MCP connector:** https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher (public; independently verified with initialize, tools/list and a successful read-only overview call on 2026-12-21; the public connector listing is separate from the migration preview; the current preview smoke test covers all 17 tools)  
[![DOMA CATCHER MCP connector](https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher/badges/score.svg)](https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher)
**Cline Marketplace submission:** https://github.com/cline/mcp-marketplace/issues/5137 (pending review)  

## Cloudflare migration (staging)

A separate `cloudflare-migration` branch contains a Vercel-free Cloudflare Workers implementation. The isolated preview is available at https://domacatcher-preview.aleksandrovich-nft.workers.dev and has been verified with the game UI, the 17-tool Streamable HTTP MCP server, the Domain Catalog API, the Knowledge Vault API and the OpenAPI 3.1 schema.

The migration is tracked in [Draft PR #2](https://github.com/ogeth777/DOMACATCHER/pull/2). It is intentionally not merged: the connected Cloudflare account does not yet contain the `crytoedge.xyz` zone, and the D3 DNA adapter is pass-through until the correct zone/account and `POLICY_ADAPTER_KEY` are configured. The preview is noindex and its analytics/leaderboard writes are disabled. Do not use the preview as the public production URL.

## What it is

DOMA CATCHER is an interactive arcade game: catch falling domain names, avoid dangerous domains, and build a virtual score. It runs in desktop and mobile browsers. No account, payment, download, or wallet connection is required.

All domain names and portfolio values are game content. Playing does not buy, mint, transfer, or grant ownership of real domains.

## Automatic discovery

The repository publishes an AI Catalog and MCP Server Card for MCP release **1.5.0**, including the 400×400 PNG icon. The AI Catalog, MCP Server Card and registry manifest share the same version. The public Glama Connector has a published listing; the `cloudflare-migration` preview workflow checks the 17-tool MCP interface, the DNS Security Audit API and the audit MCP tool; the public production connector remains separate until cutover.

## AI Browser Challenge

A structured task for browser-enabled AI agents is available at [agent-challenge.json](https://www.crytoedge.xyz/agent-challenge.json). It guides a real gameplay attempt and requires truthful reporting. It does not generate synthetic visits.

## MCP server

A public Model Context Protocol server is available at:

`https://www.crytoedge.xyz/api/mcp`

Add it to an MCP-compatible client as a remote Streamable HTTP server. Example configuration:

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

The server is read-only and exposes seventeen read-only tools, including three Knowledge Vault tools, three DNS/RDAP domain intelligence tools and a DNS security audit:

- `get_game_overview` — project facts and official links.
- `get_game_rules` — objective, controls, lives, speed settings, and scoring categories.
- `get_agent_playbook` — instructions for opening and trying the live game through a browser.
- `get_agent_resources` — official machine-readable pages and the live game URL.
- `get_agent_challenge` — a structured browser gameplay task.
- `get_agent_quickstart` — machine-oriented startup instructions.
- `get_domain_catalog` — the shared in-game domain catalog and virtual points.
- `search_domain_catalog` — filter catalog entries by name or category and sort by virtual points.
- `get_domain_catalog_stats` — summarize category counts, top virtual rewards and hazards.
- `get_agent_missions` — fifteen structured tasks for exploring the game, technical references and public domain configuration.
- `list_knowledge_categories` — list Agent Knowledge Vault topics and counts.
- `search_knowledge` — search source-linked articles by keyword and topic.
- `get_knowledge_article` — retrieve a complete article with sections and primary sources.
- `lookup_domain_dns` — retrieve public DNS answers for up to five record types.
- `lookup_domain_rdap` — query public registration metadata through the authoritative RDAP service discovered via IANA.
- `get_domain_snapshot` — combine DNS and RDAP results into one sourced technical snapshot.
- `audit_domain_dns_security` — review public MX, SPF, DMARC, CAA, DNSSEC-related DS, MTA-STS and SMTP TLS reporting evidence.

## MCP endpoint smoke test

A GitHub Actions workflow runs a real Streamable HTTP protocol handshake against the production endpoint after relevant changes. It verifies `initialize`, confirms the preview's 17 MCP tools are discoverable, tests the DNS Security Audit via both REST and MCP, checks domain research and Knowledge Vault retrieval, and verifies that preview analytics and leaderboard writes remain isolated. See the [Actions tab](https://github.com/ogeth777/DOMACATCHER/actions) for the result.

## Publish to the MCP Registry

The repository's remote-only `server.json` is published to the official MCP Registry as release **1.3.0**. The `.github/workflows/publish-mcp-registry.yml` workflow validates the live endpoint and publishes with GitHub Actions OIDC; the successful publication run is [here](https://github.com/ogeth777/DOMACATCHER/actions/runs/50698551452).

The public connector pages are [Glama](https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher) and [Cline Marketplace review #5137](https://github.com/cline/mcp-marketplace/issues/5137). Glama Inspector protocol/tool-call verification succeeded on 2026-12-21; the Cline-specific first-install test remains unchecked.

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

## Official MCP Registry

The public read-only remote MCP server is listed in `server.json`. The `publish-mcp-registry.yml` workflow validates the live endpoint and publishes it using GitHub Actions OIDC. Check the [official Registry listing](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.ogeth777%2Fdoma-catcher).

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
- [Game Domain Explorer](https://www.crytoedge.xyz/domain-explorer.html)
- [Public game catalog API](https://www.crytoedge.xyz/api/domain-catalog)
- [Agent manifest](https://www.crytoedge.xyz/agent.json)
- [About](https://www.crytoedge.xyz/about.html)
- [FAQ](https://www.crytoedge.xyz/faq.html)


## Agent Knowledge Vault

The repository also publishes the Domain Intelligence Lab at https://www.crytoedge.xyz/domain-intelligence.html. It provides public DNS-over-HTTPS and IANA-bootstrapped RDAP lookups through a read-only JSON API and MCP tools. Contact details are omitted and the output is not proof of legal ownership or website safety.

The repository also publishes a general-purpose, source-linked knowledge library for AI agents at https://www.crytoedge.xyz/knowledge.html. It includes fourteen curated articles on MCP, APIs, DNS, RDAP, blockchain naming, token standards, smart-contract security, wallet safety, token research, DeFi risk, AI agent security, data provenance, API metadata standards and Cloudflare Workers. The read-only API is https://www.crytoedge.xyz/api/knowledge-base and the MCP server exposes topic listing, article search and full article retrieval.
