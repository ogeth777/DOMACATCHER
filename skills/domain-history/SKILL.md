---
name: domain-history
description: Retrieve paginated historical domain snapshots and change events with intel_get_domain_history and intel_get_domain_changes, and cite the Evidence IDs they return.
---

# Domain History Skill

Use this skill when a task needs past observations rather than only the current state.

## Input validation
Normalize the hostname before use: lowercase, strip a trailing dot, and reject anything that is not a public hostname — no URL scheme, path, port, credentials, query, fragment, or IP address. Only a validated public hostname may be placed in the `domain` parameter or interpolated into the URLs below.

## Tools
- `intel_get_domain_history` → `GET https://www.crytoedge.xyz/api/domain-ledger/history?domain=<host>&limit=<1..100>&cursor=<opaque>`
- `intel_get_domain_changes` → `GET https://www.crytoedge.xyz/api/domain-ledger/changes?domain=<host>&since=<snap_id|iso8601>&limit=<1..100>&cursor=<opaque>`

```json
{ "domain": "example.com", "since": "2026-01-01T00:00:00Z", "limit": 20 }
```

## Reading the response
- `snapshots[]` / `events[]` are pages; `next_cursor` is the opaque cursor for the next page.
- Each change event carries `facet`, `previous_value`, `current_value`, `detected_at` and a `current_evidence_id`.
- Follow the Evidence ID with `intel_get_evidence` so a claim is independently checkable.

## Empty / baseline behavior
- `status: "no_baseline"` with empty `snapshots` / `events` means nothing has been stored yet.
- Missing collection windows are never reconstructed or estimated.
- History begins with the first successful stored capture; there is no backfilled past.

## Limitations
- Staged: stored history requires `INTEL_DB` and `ENABLE_INTELLIGENCE_LEDGER=true` in Production. Until enabled, these tools return structured errors instead of invented history.
- A stored snapshot is an observation at a time, not proof of ownership or of a completed transaction.
