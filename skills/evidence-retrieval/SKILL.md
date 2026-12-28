---
name: evidence-retrieval
description: Retrieve immutable observation receipts by Evidence ID (obs_<40 lowercase hex>) from the CrytoEdge Intelligence Ledger.
---

# Evidence Retrieval Skill

## Endpoint & Tool
- MCP Tool: `intel_get_evidence` on `https://www.crytoedge.xyz/api/intelligence-mcp`
- HTTP Route: `GET https://www.crytoedge.xyz/api/domain-ledger/evidence?id=obs_<40 lowercase hex>`

## Validation & Errors
- Rejects IDs not matching `/^obs_[a-f0-9]{40}$/` with `invalid_evidence_id`.
- Returns HTTP `404` / `evidence_not_found` when no receipt exists.
- Returns `ledger_unavailable` (`isError: true`) when the Ledger is unavailable.
