---
name: intelligence-ledger
description: Query public DNS, RDAP and DNS-security domain intelligence, historical snapshots, change events, evidence receipts, cross-source verification and Doma market metrics via the CrytoEdge Intelligence MCP (/api/intelligence-mcp).
---

# CrytoEdge Intelligence Ledger Skill

Use this skill when an autonomous AI agent needs to research a public domain, inspect historical snapshots or change events, verify cross-source observations, retrieve an immutable evidence receipt, or query Doma market intelligence.

## Endpoints

- **Intelligence MCP endpoint (Streamable HTTP / JSON-RPC 2.0):** `https://www.crytoedge.xyz/api/intelligence-mcp`
- **Separate DOMA CATCHER + Domain Intelligence MCP (18 tools, unchanged):** `https://www.crytoedge.xyz/api/mcp`
- **Separate Doma Market MCP (9 tools):** `https://www.crytoedge.xyz/api/market-mcp`
- **Ledger HTTP API base (staged):** `https://www.crytoedge.xyz/api/domain-ledger`
- **Web interface:** `https://www.crytoedge.xyz/intelligence-ledger.html`
- **Connection catalog:** `https://www.crytoedge.xyz/agent-connect.json`

## Available Tools (9, read-only by default)

**Domain**
1. `intel_get_domain_current` — `POST /api/domain-ledger/research` (`store: false, track: false`)
2. `intel_get_domain_history` — `GET /api/domain-ledger/history` (`domain`, `limit`, `cursor`)
3. `intel_get_domain_changes` — `GET /api/domain-ledger/changes` (`domain`, `since`, `limit`, `cursor`)
4. `intel_verify_domain` — cross-checks normalized DNS, RDAP, DNSSEC (reported separately) and optional Doma observations with explicit classifications (`match`, `mismatch`, `partial_match`, `insufficient_data`, `unavailable`, `incomplete`)
5. `intel_get_evidence` — `GET /api/domain-ledger/evidence?id=obs_<40 lowercase hex>`
6. `intel_research_domain` — `POST /api/domain-ledger/research` (`store` defaults to `false`, `track: false`)

**Market**
7. `intel_get_market_current` — `GET /api/domain-ledger/market?network=mainnet|testnet`
8. `intel_get_market_history` — `GET /api/domain-ledger/market/history?network=…&limit=…&cursor=…`
9. `intel_get_market_changes` — `GET /api/domain-ledger/market/changes?network=…&limit=…&cursor=…`

## Example JSON-RPC Call

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "intel_verify_domain",
    "arguments": { "domain": "example.com", "max_skew_seconds": 86400 }
  }
}
```

## Important Limitations & Caveats

- **Staged:** stored history requires the `INTEL_DB` binding and `ENABLE_INTELLIGENCE_LEDGER=true` in Production. Until enabled, ledger-backed tools return structured MCP errors (`isError: true`) rather than fake success responses. Live DNS/RDAP research stays available through `/api/domain-intel` and `/api/domain-security`.
- Doma and RDAP are **not** assumed to be independent sources.
- DNS delegation and RDAP share registry/registrar authority (`sources_independent: null`).
- DNS `dnssecValidated` (resolver validation AD flag) and RDAP `dnssec` (registry delegation-signed flag) measure different layers and are reported separately.
- A token holder change is **not** proof of legal domain ownership transfer.
- Different nameservers are **not** proof of malicious activity.
- Malformed nameserver values force verification status `incomplete` and remain preserved in `raw_*` / `invalid_*` fields.
- `mainnet` and `testnet` market metrics are separate entities and must never be mixed.
