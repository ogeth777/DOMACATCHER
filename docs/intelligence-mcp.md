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

## Agent Analytics Integration

### Ingestion (real Doma/D3 MCP contract)

All nine Intelligence MCP tools emit a `mcp_tool_called` event through the **same** Doma/D3 MCP analytics contract already used by `api/mcp.js`. No alternate endpoint, header or payload schema is invented.

- Endpoint: `DOMA_ANALYTICS_URL` (environment variable, never hardcoded).
- Authorization: `DOMA_ANALYTICS_SECRET` sent as the `X-Doma-MCP-Secret` header.
- Payload: `{ event, source: "mcp", tool_name, distinct_id, properties }`.
- Session identity: `distinct_id` is `HMAC-SHA256(secret, MCP-Session-Id)`. A request without a real `MCP-Session-Id` stays `null`; the code never assigns a synthetic UUID to a sessionless request.
- Test-client traffic carrying `x-doma-test-client: 1` is **never** counted as production agent activity.

Honest emission states: `accepted` (HTTP 2xx), `blocked` (HTTP `402` → `payment_required`, `401`/`403` → `authorization_required`), `skipped` (unconfigured or test client), `failed` (upstream rejection or network error). An HTTP `402` is never bypassed, retried as paid, or reported as accepted.

### Retrieval (real read-only feed)

Agent Analytics reads the existing DOMA CATCHER Agent Activity Feed (`/overview`, `/daily`, `/tools`, `/retention`, `/activity`) and normalizes it. Nothing is estimated: when the feed is unavailable the dashboard renders an explicit unavailable state.

Honest measurement boundaries:

- **Agent sessions** = distinct non-null MCP session hashes.
- **Unique agents** = distinct keyed `X-Doma-Agent-Id` hashes only; unattributed callers are not counted.
- **Latency and failure reasons** = **not available** in the supported feed, so they are shown as unavailable rather than invented.
- **Doma/D3 verified visits** = **not available**; only Doma/D3 can determine visit verification.

### Dashboard

`/agent-analytics.html` + `/agent-analytics.js` render 24-hour, 7-day and 30-day windows with sessions, unique agents, MCP calls, usage by all nine Intelligence tools, daily activity, capability usage (domain research, verification, evidence, market intelligence), reliability/unavailable notices and recent events. The page renders only values returned by the feed and never writes API responses as HTML.

### Tests

- `scripts/agent-analytics-integration-test.mjs` — spins up a real local HTTP server implementing the Doma ingestion contract and the Agent Activity Feed shape, runs all nine tools through a real `createIntelligenceMcpServer()` over real HTTP/SDK transport, and asserts: nine accepted events with correct HMAC `distinct_id`, retrieval of those same events, test-client exclusion, and HTTP `402` blocking.
- `scripts/intelligence-analytics-test.mjs` — emitter contract unit tests (separate from the ingestion/retrieval loop).
