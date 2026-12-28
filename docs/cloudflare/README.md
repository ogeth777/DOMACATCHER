# Cloudflare Market Pulse Worker

This is the source snapshot of the production Worker `crytoedge-market-pulse`.

- Runtime: Cloudflare Workers module syntax.
- Storage: existing KV binding `PULSE_HISTORY`; daily snapshots and self-reported mission records are kept in KV.
- Scheduled capture: `15 0 * * *` (00:15 UTC daily).
- Upstream: the dedicated read-only `crytoedge-doma-market` Worker summary endpoint on its workers.dev hostname. This avoids relying on same-zone route dispatch from a Worker subrequest.
- Public routes: `/api/pulse`, `/api/pulse-history`, `/api/pulse-mission`, `/api/pulse-report`, `/api/pulse-daily-report`, `/api/pulse-weekly-report`, and `/api/pulse-monthly-report`, on both apex and www hostnames.

## Safety and data semantics

- Read-only Doma market source. No wallet, signing, purchase, transaction or ownership actions.
- Snapshot history starts with the first successful capture. Missing days are returned explicitly; historical values are never reconstructed.
- Snapshot totals are point-in-time registry/token/listing counts, not a transaction ledger or proof of ownership.
- Mission reports are self-reported. Pseudonymous IDs are hashed before storage and are not independently verified.
- D3 is the sole authority for verified visit classification.
- Keep the existing KV binding and cron trigger when uploading a new version. Do not replace this Worker with the repository's game-only `api/mcp.js` handler.
- Do not change D1 schemas or other Workers as part of a Market Pulse-only update.

This file is a source-controlled backup for review and recovery. The production Worker remains separately deployed and is not automatically replaced by the static asset workflow.
