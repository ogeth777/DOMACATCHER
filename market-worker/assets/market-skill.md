---
name: crytoedge-doma-market
description: Search Doma tokenized domains, inspect fractional-token market data and read active marketplace listings through CrytoEdge.
---

# CrytoEdge Doma Market

Use this skill when an agent needs read-only Doma domain-registry or marketplace information.

## Endpoints

- Market page: https://www.crytoedge.xyz/market
- MCP Streamable HTTP: https://www.crytoedge.xyz/api/market-mcp
- Live overview: https://www.crytoedge.xyz/api/market/overview
- Domain registry: https://www.crytoedge.xyz/api/market/domains
- Fractional tokens: https://www.crytoedge.xyz/api/market/tokens
- Active listings: https://www.crytoedge.xyz/api/market/listings
- Machine-readable manifest: https://www.crytoedge.xyz/market-agent.json

## MCP tools

- search_doma_domains — paginated tokenized-domain registry search by name and TLD.
- lookup_doma_domain — look up one tokenized domain.
- list_doma_fractional_tokens — inspect fractional tokens, prices, volume, TVL, FDV, holder count and launch status.
- list_doma_marketplace_listings — list active marketplace listings.
- list_doma_marketplace_offers — list active offers for a domain token.
- get_doma_market_context — read current market context for a fractional token.
- get_doma_market_overview — get live catalog and market counts.

## Usage notes

- Results are live indexed data from Doma's official read-only MCP tools.
- Domain-registry search covers all networks indexed by Doma; fractional-token and active-listing market data are filtered to Doma Mainnet (eip155:97477).
- Pagination defaults to 50 records and supports up to 100 per request.
- Filter by a partial domain name or TLD when narrowing the registry.
- Use view=trending, view=upcoming, view=bonding or view=graduated on the fractional-token REST endpoint.
- The Doma MCP registry search and the Doma Explore Domains interface are separate catalog views; their totals can differ.
- A domain record does not imply a sale listing. Prices are displayed only when Doma supplies market-price data.

## Safety boundary

This CrytoEdge endpoint exposes read-only tools only. It does not expose wallet access, transaction signing, purchases, swaps, bridges, approvals, DNS writes, nameserver changes or trading-strategy creation. Never infer ownership or availability from a tokenized-domain listing alone.
