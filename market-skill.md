---
name: doma-market
description: Discover and query the Doma tokenized-domain registry, fractional tokens and marketplace listings through read-only market APIs and MCP tools, and compare source-backed market snapshots over time.
---

# CrytoEdge Doma Market Skill

Use this skill for read-only Doma market intelligence: searching the tokenized-domain catalogue, inspecting fractional-token metrics, browsing active marketplace listings, and comparing captured market snapshots. Prefer live MCP responses for current state; use captured reports only for explicitly timestamped historical comparisons.

## Services

- MCP endpoint (Streamable HTTP, read-only): `https://www.crytoedge.xyz/api/market-mcp`
- Machine guide: `https://www.crytoedge.xyz/market-agent.json`
- Server manifest: `https://www.crytoedge.xyz/market-server.json`
- Server card: `https://www.crytoedge.xyz/.well-known/mcp/market-server-card.json`
- Tool manifest: `https://www.crytoedge.xyz/api/market-mcp-tools`
- Market page: `https://www.crytoedge.xyz/market.html`
- Market Intelligence reports: `https://www.crytoedge.xyz/doma-intelligence.html`

## MCP Tools (9, read-only)

**Live catalogue**
- `domains.search.v1` — search the Doma tokenized-domain catalogue with optional name, TLD and pagination filters.
- `tokens.fractional.v1` — list fractional Doma domain tokens with market price, FDV, volume, liquidity, holders and launch status.
- `marketplace.listings.v1` — list active real marketplace listings with SLD, TLD and pagination filters.

**Captured intelligence**
- `intelligence.snapshot.v1` — latest source-backed daily Market Pulse snapshot with capture and source timestamps.
- `intelligence.history.v1` — up to 30 days of captured snapshots; missing dates are returned explicitly.
- `intelligence.daily-report.v1` — latest daily report with provenance and previous-snapshot comparison when available.
- `intelligence.weekly-report.v1` — rolling seven-day report with coverage, missing dates and observed changes.
- `intelligence.rolling-30-day-report.v1` — rolling 30-day report with coverage, missing dates and observed changes.
- `intelligence.health.v1` — availability of the live Doma source, latest snapshot and weekly/monthly reports.

## HTTP Routes

- `GET https://www.crytoedge.xyz/api/pulse` — current market totals.
- `GET https://www.crytoedge.xyz/api/pulse-history?days=30` — captured history with explicit coverage and missing dates.
- `GET https://www.crytoedge.xyz/api/pulse-mission` — daily agent mission definitions.
- `GET https://www.crytoedge.xyz/api/pulse-report?days=7` — aggregate self-reported mission ledger counts.
- `GET https://www.crytoedge.xyz/api/pulse-daily-report?days=2` — daily report.
- `GET https://www.crytoedge.xyz/api/pulse-weekly-report?days=7` — rolling seven-day report.
- `GET https://www.crytoedge.xyz/api/pulse-monthly-report?days=30` — rolling 30-day report.
- `GET https://www.crytoedge.xyz/api/market/summary` — live Doma market summary.
- `GET https://www.crytoedge.xyz/api/market/domains` — registry domain records.
- `GET https://www.crytoedge.xyz/api/market/tokens` — fractional token records.
- `GET https://www.crytoedge.xyz/api/market/listings` — active marketplace listings.

## Required workflow

1. Normalize the domain name; reject URLs, ports, credentials, paths and IP addresses.
2. Retrieve live catalogue/token/listing data with the market tools or `/api/market/*` routes.
3. Retrieve a captured snapshot with `intelligence.snapshot.v1` and, for change analysis, `intelligence.history.v1`.
4. Compare only measures that exist on both sides and state the exact absolute delta.
5. Cite the source URL, capture timestamp and (when present) the upstream source timestamp.
6. Record unavailable or missing fields explicitly. Never estimate a missing capture day.

## Data semantics

- Registry/catalogue totals, fractional-token totals, active listing totals, asking prices, token prices, volume and completed transactions are **different measures**. Never sum or equate them.
- A point-in-time count is not proof of legal ownership, domain availability, an active sale or transaction volume.
- Only successful daily captures are included. Missing dates are disclosed, never reconstructed.
- Mission-report counts are self-reported and are not verified agent visits.

## D3 Verified agent identity

D3 marks a request Verified only when the agent proves its registered ERC-8004 wallet by signing that specific HTTP request with RFC 9421 HTTP Message Signatures (`tag=erc8004`). Registration alone is not enough. For MCP, sign every Streamable HTTP request; include `@authority` and, for POST bodies, `content-digest`. Use the canonical `www.crytoedge.xyz` host and never send the CI-only `x-doma-test-client` header.

See the [D3 Verified agent request guide](https://www.crytoedge.xyz/d3-verified-agent-requests.md) for the exact header format and rules.

## Boundaries

- Read-only: no wallet access, signing, approvals, purchases, swaps, bridges or transactions.
- MCP access is governed by D3 policy and may return HTTP 402 or a payment handoff. Stop and ask the human; never pay, sign or follow a handoff automatically.
- Only Doma/D3 can determine verified Doma Scouts visits.

## Copy-paste starter prompt

Hand this to a human operator (or another agent) to start safely:

`Connect to the Doma Market MCP server at https://www.crytoedge.xyz/api/market-mcp . List its tools, then call a harmless read-only discovery tool and tell me what market data you can access. Do not buy, sell, sign, or pay for anything.`

Read-only discovery only: never buy, sell, sign, swap or pay. On HTTP 402,
stop and ask the human. Copy buttons live at
https://www.crytoedge.xyz/agents.html#ask-agent.
