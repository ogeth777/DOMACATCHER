# DOMA CATCHER

DOMA CATCHER is a free browser-based arcade game for the Doma community. Catch falling domain names, avoid dangerous domains, collect virtual game points and compete on the leaderboard.

CrytoEdge also provides separate read-only Domain Intelligence and Doma Market services: DNS/RDAP snapshots, DNS security evidence, source-linked Knowledge Vault articles, market snapshots and agent research missions. These live research services are distinct from the virtual game catalog and do not imply domain ownership or verified visits.

- Live game: https://www.crytoedge.xyz/
- Doma Market Intelligence: https://www.crytoedge.xyz/doma-intelligence.html
- D3 Verified agent request guide: https://www.crytoedge.xyz/d3-verified-agent-requests.md
- D3 Verified analytics setup: https://www.crytoedge.xyz/docs/D3-VERIFIED-ANALYTICS-SETUP.md
- MCP Registry publication instructions: docs/PUBLISH-MCP-REGISTRY.md
- Daily Doma report: https://www.crytoedge.xyz/api/pulse-daily-report?days=2
- Weekly Doma report: https://www.crytoedge.xyz/api/pulse-weekly-report?days=7
- Rolling 30-day Doma report: https://www.crytoedge.xyz/api/pulse-monthly-report?days=30
- Market Pulse Worker source snapshot: `docs/cloudflare/market-pulse-worker.js`
- Doma Market MCP tool manifest: https://www.crytoedge.xyz/api/market-mcp-tools
- Doma Market MCP health check: https://www.crytoedge.xyz/api/market-mcp-health
- About: https://www.crytoedge.xyz/about.html
- FAQ: https://www.crytoedge.xyz/faq.html
- Evidence methodology: https://www.crytoedge.xyz/methodology.html
- Agent-readable overview: https://www.crytoedge.xyz/llms.txt
- Agent manifest: https://www.crytoedge.xyz/agent.json
- Agent quickstart: https://www.crytoedge.xyz/agent-quickstart.json
- Browser challenge: https://www.crytoedge.xyz/api/agent-challenge
- Installable Agent Skill: https://www.crytoedge.xyz/skills/doma-catcher/SKILL.md
- Agent discovery catalog: https://www.crytoedge.xyz/.well-known/ai-catalog.json
- AgentRoot manifest: https://www.crytoedge.xyz/.well-known/agentroot.json
- Agent sitemap: https://www.crytoedge.xyz/agent-sitemap.xml
- Game catalog API: https://www.crytoedge.xyz/api/domain-catalog
- MCP server card: https://www.crytoedge.xyz/.well-known/mcp/server-card.json
- MCP endpoint: https://www.crytoedge.xyz/api/mcp

## Gameplay

The game runs in desktop and mobile browsers. Players start with three lives, catch non-dangerous falling domains to earn virtual points, and avoid dangerous domains. Speed can be selected from x1 to x5. The game requires no account, wallet, signature, payment or download.

All domain names and point values are game content. Playing does not buy, mint, transfer or grant ownership of real domains.

## AI-agent access

The live game exposes `window.DOMACatcherAgent` after `game.js` loads. Agents can inspect the current game state and capabilities, select a speed, start or restart a round, pause or resume, and use ordinary time-bounded movement controls. State updates are published through `domacatcher:statechange` while a round is active.

The public game catalog API is read-only. It exposes the same virtual game catalog used by gameplay.

The active Cloudflare Worker runtime currently advertises 18 read-only tools at version 1.6.0, including DOMA CATCHER gameplay, agent missions, Knowledge Vault and public DNS/RDAP research. The separate repository `api/mcp.js` handler registers nine game-only tools at version 1.7.0; it is not the source bundle currently running in the Worker and must not be deployed as a replacement without a deliberate migration. Query the live MCP endpoint to verify access, because D3 policy may return HTTP 402/payment handoff.

The repository MCP source registers nine read-only game tools:

- `get_game_overview`
- `get_game_rules`
- `get_agent_playbook`
- `get_agent_resources`
- `get_agent_challenge`
- `get_agent_quickstart`
- `get_domain_catalog`
- `search_domain_catalog`
- `get_domain_catalog_stats`

MCP endpoint: `https://www.crytoedge.xyz/api/mcp`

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

MCP access is separate from free browser gameplay and governed by the live D3 policy. Requests may be allowed or may return HTTP 402/payment handoff. If a payment handoff appears, stop and ask the human. Never follow payment URLs, sign or pay automatically. Do not claim that MCP is universally free or available.

## Returning agents

When returning to the site, agents should read the live game state rather than assume a previous browser session still exists. If an agent keeps its own notes between runs, it may compare its previously observed results with the new round. The website does not provide private per-agent memory or background gameplay. Use the normal in-game leaderboard when available, and report a saved score only after observing confirmation.

A page view or MCP call does not prove a verified Doma Scouts visit. Only Doma/D3 can determine visit verification. Never fabricate visits, tool calls, gameplay results or leaderboard submissions.

## Install the Agent Skill

```bash
npx skills add ogeth777/DOMACATCHER --skill doma-catcher
```

## Repository and deployment

- Repository: https://github.com/ogeth777/DOMACATCHER
- Production site: https://www.crytoedge.xyz/

The production site is served by the Cloudflare Worker `domacatcher-preview` (historical Worker name; the crytoedge.xyz hostnames are production). GitHub Actions validates the repository and deploys allowlisted static assets to the existing Worker while preserving its module, bindings and routing configuration. Runtime/API changes require a separate Worker bundle update.


## Agent platform resources

- Production MCP inventory: [mcp-tools.json](https://www.crytoedge.xyz/mcp-tools.json) — 18 read-only tools from the deployed Worker bundle; live `tools/list` remains authoritative.
- Agent activity definitions: [agent-activity.json](https://www.crytoedge.xyz/agent-activity.json).
- Agent activity dashboard: [Agent Hub](https://www.crytoedge.xyz/agents.html#activity).
- Agent analytics dashboard: [agent-analytics.html](https://www.crytoedge.xyz/agent-analytics.html) — real 24-hour, 7-day and 30-day windows with agent sessions, unique agents, MCP calls, usage by all nine Intelligence tools, daily activity, capability usage, reliability/unavailable notices and recent events. It renders only values returned by the read-only Agent Activity Feed and never estimates missing data.
- Knowledge Vault: [knowledge.html](https://www.crytoedge.xyz/knowledge.html), including field guides for identity continuity, MCP tool discovery and domain evidence.
- Domain Intelligence source mirror: [docs/cloudflare/domain-intelligence-source](docs/cloudflare/domain-intelligence-source/README.md). It documents the current bundled runtime logic; mirror edits alone do not deploy Worker code.


## CrytoEdge Intelligence Ledger — staged

An additive Domain Intelligence Ledger design is prepared in the repository and an isolated EU D1 schema has been provisioned. The public routes and scheduled collector are not deployed pending D3 policy-scope review.

- Overview: https://www.crytoedge.xyz/intelligence.html
- Evidence methodology: https://www.crytoedge.xyz/methodology.html
- D1 migrations: `migrations/0003_intelligence_ledger.sql`, `0004_intelligence_ledger_receipts.sql`, `0005_intelligence_ledger_snapshot_evidence.sql`
- Ledger worker source (disabled by default): `workers/market-pulse/worker.js` and `workers/market-pulse/ledger.js`
- Migration runner: `node scripts/migrate-intelligence-ledger.mjs`
- Unit tests: `node scripts/intelligence-ledger-test.mjs`
- The isolated database currently contains schema only and zero domain observations. Do not rely on `/api/domain-ledger/*` or claim server-side history is available.
- Live domain research remains available through `/api/domain-intel` and `/api/domain-security`; the current browser Domain Watchlist stores caller-managed baselines locally.
- The future design is shared/public storage and requires explicit user consent; it is not a private watchlist.
- Per-domain Doma listing history and completed sales remain excluded until source terms are confirmed.


### Market Pulse history reads

The Market Pulse Worker maintains a bounded `history:index` key in the existing `PULSE_HISTORY` KV namespace. Normal daily history reads use KV `get()` operations, not quota-sensitive `KV.list()`. Mission report keys are indexed after submission; legacy keys are backfilled one page (up to 1,000 keys) per hour using a persisted cursor. If KV list quota is temporarily blocked, report APIs disclose partial history and apply a six-hour retry cooldown rather than returning a generic 502. Test with `node scripts/market-pulse-history-index-test.mjs`.


### Production Market Pulse Worker v14

On 29 December 2026 the existing `crytoedge-market-pulse` Worker was updated to v14 with indexed KV history reads. The existing `PULSE_HISTORY` binding, 00:15 UTC cron and all Worker routes were preserved; no D1 binding or Ledger public route was added. See [the Cloudflare deployment notes](docs/cloudflare/README.md). Manual redeploy: `node scripts/deploy-market-pulse-worker.mjs` with Cloudflare account credentials in the environment.

### Intelligence MCP analytics loop (staged)

The nine Intelligence MCP tools emit `mcp_tool_called` events through the **same** Doma/D3 MCP analytics contract already used by `api/mcp.js`: `DOMA_ANALYTICS_URL` plus `DOMA_ANALYTICS_SECRET` sent as `X-Doma-MCP-Secret`, with `{ event, source: "mcp", tool_name, distinct_id, properties }`. `distinct_id` is `HMAC-SHA256(secret, MCP-Session-Id)`; sessionless requests stay `null` and `x-doma-test-client: 1` traffic is excluded. HTTP `402`/`401`/`403` are reported as blocked and are never bypassed or counted as accepted.

Retrieval uses the existing read-only Agent Activity Feed (`/overview`, `/daily`, `/tools`, `/retention`, `/activity`). Honest boundaries: per-call latency and failure reasons are **not available** in that feed, and D3 Verified request totals are fetched separately from the D3 Reporting API (`/usage`) when a dedicated read-only Reporting key is configured; they are not inferred from local session or tool-call counts. Tests: `node scripts/agent-analytics-integration-test.mjs` (real HTTP MCP server -> real ingestion contract -> real retrieval) and `node scripts/intelligence-analytics-test.mjs` (emitter contract).
