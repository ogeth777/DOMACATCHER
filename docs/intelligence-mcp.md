# CrytoEdge Intelligence MCP (`/api/intelligence-mcp`)

This specialized read-only MCP endpoint complements the existing `/api/mcp` endpoint (preserving all 18 existing tools unchanged).

## Tools (9)

### Domain Intelligence (6)
1. `intel_get_domain_current` — Current public DNS, RDAP and DNS-security intelligence without persisting a snapshot.
2. `intel_get_domain_history` — Paginated historical snapshots from the CrytoEdge Intelligence Ledger (`limit`, `cursor`).
3. `intel_get_domain_changes` — Paginated facet change events since a `snapshot_id` or ISO 8601 UTC timestamp.
4. `intel_verify_domain` — Cross-checks normalized DNS, RDAP, DNSSEC, and (when available) Doma observations using explicit classifications.
5. `intel_get_evidence` — Retrieves an immutable observation receipt by Evidence ID (`obs_<40 lowercase hex>`).
6. `intel_research_domain` — Read-only domain research by default (`store: false`).

### Market Intelligence (3)
7. `intel_get_market_current` — Latest persisted Doma aggregate market metrics (`mainnet` or `testnet`).
8. `intel_get_market_history` — Paginated historical Doma aggregate market observations (`mainnet` or `testnet`).
9. `intel_get_market_changes` — Paginated Doma aggregate market change events (`mainnet` or `testnet`).

## Verification Classifications

- `match` — Normalized observations agree within the temporal alignment window.
- `mismatch` — Normalized observations disagree.
- `partial_match` — Some normalized values overlap and others differ.
- `insufficient_data` — One or more required sources or fields are missing.
- `unavailable` — Sources could not be reached or no verified payload was supplied.
- `incomplete` — Collection pagination was incomplete or observation skew exceeded the alignment window.

## Important Caveats

- Doma and RDAP are **not** assumed to be independent sources.
- A token holder change is **not** proof of legal domain ownership transfer.
- Different nameservers are **not** proof of malicious activity.
- Empty results are never declared complete unless pagination completeness is verified.

## Client Configuration Example (Claude Desktop / MCP Clients)

```json
{
  "mcpServers": {
    "crytoedge-intelligence": {
      "url": "https://www.crytoedge.xyz/api/intelligence-mcp"
    }
  }
}
```

Note: The Intelligence Ledger routes and `/api/intelligence-mcp` endpoint are implemented in PR #19 and require `INTEL_DB` and `ENABLE_INTELLIGENCE_LEDGER` to be enabled in Production before serving live stored history.

## Blocked / Pending External Contracts

- **Doma MCP field-level verification (`doma_vs_rdap`)**: No Doma MCP schema or field names are invented in this repository. Deeper comparison requires verifiable Doma MCP tool contracts or real response fixtures.
