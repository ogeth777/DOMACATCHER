---
name: evidence-retrieval
description: Retrieve an immutable observation receipt by Evidence ID (obs_<40 lowercase hex>) with intel_get_evidence, and cite it in research output.
---

# Evidence Retrieval Skill

Use this skill to turn a claim into a resolvable, source-backed receipt.

## Tool and route
- `intel_get_evidence` on `https://www.crytoedge.xyz/api/intelligence-mcp`
- `GET https://www.crytoedge.xyz/api/domain-ledger/evidence?id=obs_<40 lowercase hex>`

```json
{ "id": "obs_0123456789abcdef0123456789abcdef01234567" }
```

## Validation and errors
- IDs not matching `/^obs_[a-f0-9]{40}$/` are rejected with `invalid_evidence_id`.
- A well-formed ID with no stored receipt returns `evidence_not_found`.
- An unavailable Ledger returns `ledger_unavailable` with `isError: true`; never substitute a fabricated receipt.

## Using a receipt
- Record the Evidence ID verbatim in the report so a reader can re-resolve it.
- Include the receipt's `source`, `facet`, `observed_at` and `payload` exactly as returned.
- Treat the receipt as proof of an observation, not as proof of legal ownership, availability or safety.

## Limitations
- Staged: receipts require `INTEL_DB` and `ENABLE_INTELLIGENCE_LEDGER=true` in Production.
- Evidence IDs are case-sensitive and must be lowercase hex.
