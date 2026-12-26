# CrytoEdge — Domain Intelligence for AI Agents

CrytoEdge is an agent-ready domain intelligence platform for public DNS/RDAP research, DNS security evidence and repeatable domain-change monitoring. DOMA CATCHER remains a separate free browser arcade game for the Doma community.

**Play:** https://www.crytoedge.xyz/  
**Market Charts:** https://www.crytoedge.xyz/market-charts.html  
**Market data guide:** https://www.crytoedge.xyz/market-data.json  
**AI agent guide:** https://www.crytoedge.xyz/agents.html  
**Domain Watchlist:** https://www.crytoedge.xyz/domain-watchlist.html  
**AI resource sitemap:** https://www.crytoedge.xyz/agent-sitemap.xml  
**Personal Agent Protocol (Poppy 1.0):** https://www.crytoedge.xyz/.well-known/poppy.json  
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
**AgentRoot discovery manifest:** https://www.crytoedge.xyz/.well-known/agentroot.json  
**AgentRoot verified registry:** https://agentroot.io/manifest/crytoedge.xyz (active; three records published via DNS)  
**Agent Skill — DOMA CATCHER:** https://www.crytoedge.xyz/api/agent-skill  
**Agent Skill — DNS Security Audit:** https://www.crytoedge.xyz/skills/domain-security-audit/SKILL.md  
**Agent Skill Registry:** https://skills.re/skills/ogeth777/DOMACATCHER/doma-catcher  
**Glama MCP connector:** https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher (public discovery listing; not proof of independent production access)  
[![DOMA CATCHER MCP connector](https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher/badges/score.svg)](https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher)
**Cline Marketplace submission:** https://github.com/cline/mcp-marketplace/issues/5137 (pending review)  

## What it is

DOMA CATCHER is an interactive arcade game: catch falling domain names, avoid dangerous domains, and build a virtual score. It runs in desktop and mobile browsers. No account, payment, download, or wallet connection is required to play the game.

All domain names and portfolio values are game content. Playing does not buy, mint, transfer, or grant ownership of real domains.

**OpenAPI 3.1 contract:** https://www.crytoedge.xyz/openapi.json  

## Automatic discovery

The site also publishes a Poppy 1.0 discovery document at `/.well-known/poppy.json` for personal agents such as Meta Muse. It advertises signed-out website browsing plus the public OpenAPI and MCP endpoints. There is no Poppy OAuth sign-in or browser-session join; MCP calls remain subject to D3 policy and may return HTTP 402/payment handoff. The MCP endpoint accepts but does not verify or use `Poppy-Session` for identity or cross-channel session continuity.


The site publishes an AgentRoot manifest at `/.well-known/agentroot.json`. The `_agentroot.crytoedge.xyz` TXT record points to that manifest. It declares the MCP endpoint and two reusable Skills; it is discovery metadata, not proof of a completed tool call or verified agent identity.

The repository also publishes an AI Catalog and MCP Server Card for source version **1.6.0**, including the 400×400 PNG icon. The 1.6.0 release refreshes the MCP tool descriptions so agents can distinguish project facts, game rules, browser operation, resource discovery, quickstart and mission selection. Registry metadata does not prove that every client can reach production MCP or complete a tool call without a D3 policy decision.

## AI Browser Challenge

A structured task for browser-enabled AI agents is available at [agent-challenge.json](https://www.crytoedge.xyz/agent-challenge.json). It guides a real gameplay attempt and requires truthful reporting. It does not generate synthetic visits.

## MCP server

A public Model Context Protocol server is available at:

`https://www.crytoedge.xyz/api/mcp`

The MCP implementation is designed as a read-only Streamable HTTP service. **Access is separate from gameplay:** the browser game is free and requires no account or wallet, but MCP requests may be subject to D3 policy or payment gating. Production access is not currently certified as free or consistently available. If an MCP request returns HTTP 402 or a payment handoff, stop; do not follow payment URLs, sign, or pay automatically. Ask the human to review the charge and policy.

Example client configuration (availability depends on the live D3 policy decision):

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

The server is read-only and exposes eighteen tools, including three Knowledge Vault tools:

- `get_game_overview` — project facts and official links.
- `get_game_rules` — objective, controls, lives, speed settings, and scoring categories.
- `get_agent_playbook` — instructions for opening and trying the live game through a browser.
- `get_agent_resources` — official machine-readable pages and the live game URL.
- `get_agent_challenge` — a structured browser gameplay task.
- `get_agent_quickstart` — machine-oriented startup instructions.
- `get_domain_catalog` — the shared in-game domain catalog and virtual points.
- `search_domain_catalog` — filter catalog entries by name or category and sort by virtual points.
- `get_domain_catalog_stats` — summarize category counts, top virtual rewards and hazards.
- `get_agent_missions` — four core domain workflows: DNS/RDAP snapshot, DNS security audit, source corroboration and repeatable domain monitoring.
- `list_knowledge_categories` — list Agent Knowledge Vault topics and counts.
- `search_knowledge` — search source-linked articles by keyword and topic.
- `get_knowledge_article` — retrieve a complete article with sections and primary sources.
- `lookup_domain_dns` — retrieve selected public DNS record sets.
- `lookup_domain_rdap` — retrieve public RDAP registration metadata without registrant contact details.
- `get_domain_snapshot` — combine DNS and RDAP evidence for one hostname.
- `audit_domain_dns_security` — review bounded DNS security evidence such as SPF, DMARC, CAA and mail-policy discovery records.
- `monitor_domain_changes` — compare up to five domain snapshots with a caller-supplied baseline and return changed DNS/RDAP evidence plus an updated baseline.

## MCP endpoint smoke test

GitHub Actions runs full Streamable HTTP initialize, tools/list and tool-call smoke tests against the production endpoint, using an explicit `x-doma-test-client` marker to keep CI calls out of public activity counts. Production resource checks also validate the Agent Hub, the public read-only APIs, discovery manifests, crawler headers and AgentRoot records. These checks confirm the deployed test path; they do not prove that an unaffiliated client can use MCP without a D3 policy decision. If a normal MCP request returns HTTP 402 or a payment handoff, stop and ask the human. See the [Actions tab](https://github.com/ogeth777/DOMACATCHER/actions).

## Publish to the MCP Registry

The repository's remote-only `server.json` and the official MCP Registry both publish version **1.6.0**. GitHub Actions successfully validated the production endpoint and published `io.github.ogeth777/doma-catcher@1.6.0` with GitHub Actions OIDC in [workflow run 51268014126](https://github.com/ogeth777/DOMACATCHER/actions/runs/51268014126). Verify the [live registry listing](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.ogeth777%2Fdoma-catcher) for the current version and official status.

The public connector pages are [Official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.ogeth777%2Fdoma-catcher) and [Glama](https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher). A directory listing or health badge is discovery metadata, not proof of successful tool execution from every client. The [Cline Marketplace review #5137](https://github.com/cline/mcp-marketplace/issues/5137) is still pending; the Cline-specific first-install test remains unchecked.

## Repeatable Domain Watchlist

Use the read-only `monitor_domain_changes` MCP tool or the browser Watchlist to compare up to five domains against a prior DNS/RDAP baseline. Save `baselineForNextRun` in the calling agent and pass it as `baseline` on a later run. The service does not retain private watchlists or run background polling.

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

The feed exposes recent tool names, event types and timestamps. The statistics report MCP tool-call events, identified MCP sessions when clients supply a session ID, calls without a session ID, browser API actions and tool popularity. Raw session IDs, prompts and personal data are not exposed. A tool call is not a unique-agent count; calls without a session ID cannot be deduplicated into agents. The Worker source is tracked at `workers/agent-feed/worker.js`.

## Browser interaction interface

On the live homepage, after the game script loads, browser automation agents that can execute page JavaScript can use `window.DOMACatcherAgent`:

- `getState()` — read game status, score, lives, speed, player position, and visible falling items.
- `setSpeed(1..5)` — choose speed in the menu.
- `start()` / `restart()` — start or restart a round.
- `move("left"|"right", milliseconds)` — move briefly, with a 1,200 ms maximum.
- `moveTo(x, milliseconds)` — guide the player toward a canvas x-coordinate.
- `release()` — release movement controls.

This browser-side interface cannot change score or lives. It publishes live state events at about 10 Hz and includes stable falling-item IDs, session counters, elapsed time, and estimated time-to-player. Pause and resume controls are also available. MCP calls and page requests do not by themselves prove a verified Doma Scouts visit.

## Installable Agent Skills

Install the game/project workflow:
```bash
npx skills add oget777/DOMACATCHER --skill doma-catcher
```

Install the public DNS security evidence workflow:
```bash
npx skills add oget777/DOMACATCHER --skill domain-security-audit
```

Both Skills are in `skills/` and are declared in the AgentRoot and AI Catalog manifests. The MCP connection is optional; the public REST APIs remain available when D3 policy blocks MCP. Read the [DOMA CATCHER Skill](https://www.crytoedge.xyz/api/agent-skill) or [DNS Security Audit Skill](https://www.crytoedge.xyz/skills/domain-security-audit/SKILL.md) before using the workflows.

## Live Agent Activity

The [Live Agent Activity](https://www.crytoedge.xyz/agents.html#activity) page shows recent MCP tool calls and aggregate usage. It distinguishes tool activity from ordinary page views, identified sessions from calls without session IDs, and browser API actions. MCP inspector and developer tests are not automatically counted as verified AI-agent visits; telemetry does not establish a unique count of autonomous agents.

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
