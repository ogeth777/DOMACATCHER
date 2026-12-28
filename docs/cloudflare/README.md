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


# Doma Market MCP Worker

Production Worker: `crytoedge-doma-market`.

- Production version: 1.1.0.
- Public endpoint: `https://www.crytoedge.xyz/api/market-mcp` (Streamable HTTP, protocol 2025-03-26).
- Public tool manifest endpoint: `https://www.crytoedge.xyz/api/market-mcp-tools` (generated from the live Worker tool definitions; schemas stay in sync with `tools/list`).
- Health endpoint: `https://www.crytoedge.xyz/api/market-mcp-health`.
- Tools: `domains.search.v1`, `tokens.fractional.v1`, `marketplace.listings.v1`, `intelligence.snapshot.v1`, `intelligence.history.v1`, `intelligence.daily-report.v1`, `intelligence.weekly-report.v1`, `intelligence.rolling-30-day-report.v1`, and `intelligence.health.v1`.
- All tools are read-only and annotated as non-destructive/idempotent. Intelligence tools read the dedicated Market Pulse Worker via its workers.dev hostname to avoid same-zone route dispatch ambiguity.
- No new bindings, databases, queues, paid services or transaction capabilities were introduced.
- Health checks exercise the upstream Doma registry and the Pulse snapshot/report endpoints. The production smoke test calls the live MCP tool list and executes the intelligence tools read-only.


## Agent activity Worker 2.0

The separate `domacatcher-agent-feed` Worker now exposes read-only `/overview`, `/daily`, `/sources`, `/tools`, `/retention`, and `/activity` endpoints. It uses the existing D1 `DB` binding and existing `agent_activity` / `web_analytics_daily` tables; no new database, migration, binding or personal identifier is introduced.

MCP tool calls, browser API method-use events and aggregate page views are deliberately reported separately. Repeat signals distinguish MCP session hashes from keyed stable-client hashes derived from caller-provided random `X-Doma-Agent-Id` UUIDs. Doma/D3 verified visit status is not stored here and is not inferred.

Deployment: `node scripts/deploy-agent-feed-worker.mjs`. The script reads current Worker settings, verifies the exact existing D1 binding and preserves compatibility settings before upload. Production smoke test: `node scripts/agent-feed-production-smoke.mjs`.


## MCP source/runtime inventory parity

- DOMA CATCHER MCP: `/api/mcp` exposes 18 read-only tools covering game resources, UTC mission discovery, the Knowledge Vault and Domain Intelligence.
- The repository `api/mcp.js` file is a separate legacy Node handler with nine game-only tools. It is not the source bundle running in the Production Cloudflare Worker; do not deploy it over the Worker. Production runtime inventory is documented in `mcp-tools.json` and confirmed by live `tools/list`.
- Doma Market MCP is a separate Worker and endpoint, `/api/market-mcp`, with nine additional read-only tools (three live registry/token/listing queries and six Market Pulse intelligence tools).
- Therefore the product exposes 27 tools across two independent MCP endpoints; the 18-tool DOMA CATCHER Production manifest must not be conflated with the legacy nine-tool Node handler or the separate nine-tool Doma Market manifest.
- `mcp-tools.json` is the 18-tool DOMA CATCHER inventory. `doma-market-mcp-tools.json` is the 9-tool Doma Market inventory. Live `tools/list` responses remain authoritative.


### Production Worker v332 quickstart correction

- The active `domacatcher-preview` Cloudflare Worker is the Production MCP runtime despite its historical script name.
- Version 332 fixes a trailing comma in the embedded `AGENT_QUICKSTART_JSON` payload. The `get_agent_quickstart` tool now returns valid JSON matching the public quickstart schema.
- The version is deployed at 100% traffic. Existing Workers Assets, D1, secret-text and plain-text bindings were preserved.
- The Worker bundle is deployed independently from the legacy Node `api/mcp.js` handler. The `workers/commit_sha` annotation is the asset-only deployment baseline, not a claim that the compiled Worker bundle is generated from that Node handler.
