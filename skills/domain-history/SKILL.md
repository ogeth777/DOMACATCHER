---
name: domain-history
description: Retrieve paginated historical domain snapshots and change events from the CrytoEdge Intelligence Ledger.
---

# Domain History Skill

## Endpoints & Tools
- Snapshots: `intel_get_domain_history` → `GET https://www.crytoedge.xyz/api/domain-ledger/history?domain=<host>&limit=<1..100>&cursor=<opaque>`
- Changes: `intel_get_domain_changes` → `GET https://www.crytoedge.xyz/api/domain-ledger/changes?domain=<host>&since=<snap_id|iso8601>&limit=<1..100>&cursor=<opaque>`

## Empty / Baseline Behavior
- Returns `status: "no_baseline"` with empty `snapshots` / `events` when no observations have been stored yet.
- Missing collection windows are never reconstructed.
