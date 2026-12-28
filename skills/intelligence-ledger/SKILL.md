---
name: crytoedge-intelligence-ledger
description: Query public DNS, RDAP and DNS-security domain intelligence, historical snapshots, change events, evidence receipts and cross-source verification via the CrytoEdge Intelligence MCP (/api/intelligence-mcp).
---

# CrytoEdge Intelligence Ledger Skill

Use this skill when an autonomous AI agent needs to research a public domain, inspect historical snapshots or change events, verify cross-source observations, or retrieve an immutable evidence receipt from CrytoEdge.

## Endpoints

- **Intelligence MCP endpoint (Streamable HTTP / JSON-RPC 2.0):** `https://www.crytoedge.xyz/api/intelligence-mcp`
- **Legacy / Game & Knowledge MCP endpoint (18 tools, unchanged):** `https://www.crytoedge.xyz/api/mcp`
- **Ledger HTTP API base:** `https://www.crytoedge.xyz/api/domain-ledger`
- **Web interface:** `https://www.crytoedge.xyz/intelligence-ledger.html`

## Available Tools (6, read-only by default)

1. `intel_get_domain_current` — `POST /api/domain-ledger/research` (`store: false, track: false`)
2. `intel_get_domain_history` — `GET /api/domain-ledger/history` (`domain`, `limit`, `cursor`)
3. `intel_get_domain_changes` — `GET /api/domain-ledger/changes` (`domain`, `since`, `limit`, `cursor`)
4. `intel_verify_domain` — cross-checks normalized DNS, RDAP, DNSSEC (reported separately), and optional Doma observations with explicit classifications (`match`, `mismatch`, `partial_match`, `insufficient_data`, `unavailable`, `incomplete`)
5. `intel_get_evidence` — `GET /api/domain-ledger/evidence?id=obs_<40 lowercase hex>`
6. `intel_research_domain` — `POST /api/domain-ledger/research` (`store` defaults to `false`, `track: false`)

## Example JSON-RPC Call

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "intel_verify_domain",
    "arguments": {
      "domain": "example.com",
      "max_skew_seconds": 86400
    }
  }
}
```

## Important Limitations & Caveats

- Doma and RDAP are **not** assumed to be independent sources.
- DNS delegation and RDAP share registry/registrar authority (`sources_independent: null`).
- DNS `dnssecValidated` (resolver validation AD flag) and RDAP `dnssec` (registry delegation-signed flag) measure different layers and are reported separately.
- A token holder change is **not** proof of legal domain ownership transfer.
- Different nameservers are **not** proof of malicious activity.
- Malformed nameserver values force verification status `incomplete` and remain preserved in `raw_*` / `invalid_*` fields.
- If the Ledger database binding (`INTEL_DB`) or `ENABLE_INTELLIGENCE_LEDGER` is unavailable, all tools return structured MCP errors (`isError: true`) rather than fake success responses.
