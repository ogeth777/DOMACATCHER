---
name: intelligence-mcp
description: Connect an MCP client (Claude Desktop, Claude Code, Cursor, Cline or any Streamable HTTP client) to the CrytoEdge Intelligence MCP endpoint (/api/intelligence-mcp) with nine read-only domain-intelligence tools, and run them with the correct arguments.
---

# Intelligence MCP Integration Skill

Use this skill to connect a client and call the CrytoEdge Intelligence tools. The endpoint is Streamable HTTP / JSON-RPC 2.0 and is read-only by default.

## Client Configuration
```json
{
  "mcpServers": {
    "crytoedge-intelligence": {
      "type": "streamableHttp",
      "url": "https://www.crytoedge.xyz/api/intelligence-mcp"
    }
  }
}
```

For Claude Code use `"type": "http"`; for Cursor the same `url` inside `.cursor/mcp.json` is enough. See `agent-connect.json` in the repository for per-client configs and the full connection guide.

## Tools (9)

**Domain (6)**
- `intel_get_domain_current` — current public DNS, RDAP and DNS-security snapshot (`domain`)
- `intel_get_domain_history` — paginated stored snapshots (`domain`, `limit` 1-100, `cursor`)
- `intel_get_domain_changes` — paginated facet change events (`domain`, `since`, `limit`, `cursor`)
- `intel_verify_domain` — cross-source verification with explicit classifications (`domain`, `max_skew_seconds` 60-604800)
- `intel_get_evidence` — immutable receipt by Evidence ID (`id` matching `obs_<40 lowercase hex>`)
- `intel_research_domain` — read-only research; `store` defaults to `false`

**Market (3)**
- `intel_get_market_current` — latest Doma aggregate metrics (`network`: `mainnet` or `testnet`)
- `intel_get_market_history` — paginated market observations (`network`, `limit`, `cursor`)
- `intel_get_market_changes` — paginated market change events (`network`, `limit`, `cursor`)

## Verification Classifications
`match`, `mismatch`, `partial_match`, `insufficient_data`, `unavailable`, `incomplete`. Never convert an unavailable source into a negative finding.

## Availability
The Intelligence Ledger is staged: stored history requires the `INTEL_DB` binding and `ENABLE_INTELLIGENCE_LEDGER=true` in Production. Until enabled, ledger-backed calls return structured MCP errors (`isError: true`) rather than fabricated history. Live DNS/RDAP research remains available through `/api/domain-intel` and `/api/domain-security`.

## Boundaries
- D3 policy governs MCP access. HTTP 402 or a payment handoff means stop and ask the human.
- The separate `/api/mcp` service and its 18 tools remain unchanged and are not replaced by this skill.
- Do not invent Doma MCP schemas or field names; record missing fields as unavailable.
