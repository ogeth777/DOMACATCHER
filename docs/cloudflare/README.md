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
- Public endpoint: `https://www.crytoedge.xyz/api/market-mcp` (Streamable HTTP; negotiates MCP protocol version — the server reports `2025-11-25` and accepts earlier supported versions).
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

- DOMA CATCHER MCP: `/api/mcp` exposes 20 read-only tools covering game resources, UTC mission discovery, the Knowledge Vault and Domain Intelligence.
- The repository `api/mcp.js` file is a separate legacy Node handler with nine game-only tools. It is not the source bundle running in the Production Cloudflare Worker; do not deploy it over the Worker. Production runtime inventory is documented in `mcp-tools.json` and confirmed by live `tools/list`.
- Doma Market MCP is a separate Worker and endpoint, `/api/market-mcp`, with nine additional read-only tools (three live registry/token/listing queries and six Market Pulse intelligence tools).
- Therefore the product exposes 23 tools across two independent MCP endpoints; the 14-tool DOMA CATCHER Production manifest must not be conflated with the legacy nine-tool Node handler or the separate nine-tool Doma Market manifest.
- `mcp-tools.json` is the 14-tool DOMA CATCHER inventory. `doma-market-mcp-tools.json` is the 9-tool Doma Market inventory. Live `tools/list` responses remain authoritative.

### Endpoint provenance (which source serves what)

Static/advertised URLs resolve against this repository (enforced by `scripts/discovery-links-test.mjs`). Dynamic routes split by serving source:

| Route family | Serving source |
| --- | --- |
| `/api/intelligence-mcp` | In repo: `workers/intelligence-mcp/worker.js` (+ Node mirror `api/intelligence-mcp.js`); ledger tools staged until `INTEL_DB` + `ENABLE_INTELLIGENCE_LEDGER=true` |
| `/api/pulse*`, `/api/domain-ledger/*` | In repo: `workers/market-pulse/` (source snapshot; production Worker deployed separately — see top of this file) |
| Agent feed (`/overview`, `/daily`, `/tools`, `/retention`, `/activity`, `/sources`, `/health`) | In repo: `workers/agent-feed/worker.js` |
| `/api/domain-catalog` | In repo: `api/domain-catalog.js` |
| `/api/domain-intel` | In repo: served locally by the D3 DNA edge Worker after its policy decision (`workers/d3-dna/domain-intel.js`, using `docs/cloudflare/domain-intelligence-source/domain-intelligence.js`) so the RDAP-isolation fix deploys from this repo instead of depending on the legacy origin bundle |
| `/api/mcp` (15 tools), `/api/domain-security`, `/api/knowledge-base`, `/api/agent-challenge`, `/api/agent-overview` | Production Worker `domacatcher-preview` — source is **not** in this repository; `mcp-tools.json` is the frozen 14-tool inventory until the Worker source is upstreamed |
| `/api/market-mcp` (9 tools), `/api/market-mcp-tools`, `/api/market-mcp-health`, `/api/market/summary`, `/api/market/domains`, `/api/market/tokens`, `/api/market/listings` | Production Worker `crytoedge-doma-market` — source is **not** in this repository; `api/market-mcp.js` is the in-repo Node implementation of the same tool contract |

Routes served by out-of-repo Workers are allowlisted as dynamic in `scripts/discovery-links-test.mjs` and must be verified with live smoke tests (`scripts/*production-smoke*`); they are never silently assumed live from this repository alone.


### Production Worker v332 quickstart correction

- The active `domacatcher-preview` Cloudflare Worker is the Production MCP runtime despite its historical script name.
- Version 332 fixes a trailing comma in the embedded `AGENT_QUICKSTART_JSON` payload. The quickstart fields now returned by `get_agent_playbook` are valid JSON matching the public quickstart schema.
- The version is deployed at 100% traffic. Existing Workers Assets, D1, secret-text and plain-text bindings were preserved.
- The Worker bundle is deployed independently from the legacy Node `api/mcp.js` handler. The `workers/commit_sha` annotation is the asset-only deployment baseline, not a claim that the compiled Worker bundle is generated from that Node handler.


## CrytoEdge Intelligence Ledger — staged, not deployed

An additive Domain Intelligence Ledger has been designed and its isolated EU D1 schema provisioned, but the public API routes and scheduled collector are not deployed pending review of the D3 policy boundary.

- D1 database: `crytoedge-intelligence` (UUID `05db4f5b-6f31-4447-afff-d30712436d29`); 10 `intel_*` tables, schema only, zero entities and zero observations at the latest verification.
- The database is not yet bound to the production `crytoedge-market-pulse` Worker.
- The existing `PULSE_HISTORY` KV binding and daily `15 0 * * *` Market Pulse cron have not been changed.
- No `/api/domain-ledger/*` routes or direct Worker routes have been registered. Do not deploy the proposed worker source as a separate public route; that could bypass the D3 policy layer on the primary site.
- Source design: `workers/market-pulse/worker.js` and `workers/market-pulse/ledger.js`; the worker handler remains disabled by default until the D3 gate is explicitly integrated.
- Reproducible schema files: `migrations/0003_intelligence_ledger.sql`, `0004_intelligence_ledger_receipts.sql`, `0005_intelligence_ledger_snapshot_evidence.sql`.
- Doma per-domain listing lifecycle, seller history and completed sales are excluded pending confirmation of upstream source terms and redistribution rights.
- The game leaderboard D1, Doma World D1 and Agent Activity D1 were not modified.


### Market Pulse KV read-index optimisation

The Market Pulse Worker source uses a bounded `history:index` in the existing `PULSE_HISTORY` KV namespace and avoids daily-quota-sensitive `KV.list()` calls during normal daily history reads. The first request bootstraps the last 100 possible daily keys using `get()`; missing dates remain missing. Mission reports use a separate index with a one-page (up to 1,000 keys) KV.list backfill per hour, persisted cursor continuation and a six-hour retry after KV quota errors. Until the index is complete, reportStats returns historyCoverage: partial with the retry reason; it never converts missing reports into zeros or returns a generic 502. Existing KV binding and `15 0 * * *` cron do not change.


### Production Market Pulse Worker v14 — 29 December 2026

- Deployed existing Worker `crytoedge-market-pulse` version `0348b8b2-25cb-44b2-9585-31c87f22d25f` at 100% traffic from source commit `ef5f68887552804a78e13e59726eb526b8a4cefb`.
- Added `history-index.js` and replaced per-request daily `KV.list()` scans with a bounded 100-day `history:index` stored in the existing `PULSE_HISTORY` namespace.
- Mission report history uses `report:index`, cursor-based one-page backfill and a cooldown when KV daily list quota is exceeded. APIs disclose partial report-history coverage until backfill completes rather than returning a generic 502.
- Preserved exactly the existing `PULSE_HISTORY` KV binding, compatibility date `2026-12-27`, `15 0 * * *` scheduled trigger and all 14 Worker routes.
- No D1 binding was added. The staged Intelligence Ledger remains disabled; no public D3-protected route was bypassed.
- Reproducible manual deploy: `CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… node scripts/deploy-market-pulse-worker.mjs`.


### Wrangler Preview configuration — 29 December 2026

- `wrangler.jsonc` (repo root) exists so Cloudflare Workers Builds can create per-branch Preview deployments with `wrangler preview` (requires Wrangler ≥ 4.135.0; pinned as a devDependency). Without it every PR build failed before bundling (build `5f7d22c1-516b-4232-bc79-2ffc088ecc80`).
- The configuration is **assets-only by design**: no `main`, no top-level bindings, and the `previews` block declares only a harmless `ENVIRONMENT=preview` var. A Preview therefore has **no access to production D1/KV/secrets/routes** and serves the branch's public static assets only (`.assetsignore` mirrors `isPublicAsset()` in `scripts/deploy-cloudflare-assets.mjs`: root public files, `.well-known/*.json|txt|xml`, `knowledge/*.html`, `skills/**/*.md`). `/api/*` paths on a Preview host return a plain assets 404 — the production MCP runtime bundle is deployed by the gated scripts, never by Wrangler.
- Production deployment stays exclusively in GitHub Actions (`workflow_dispatch` + `APPLY_DEPLOY=1`) via `scripts/deploy-*.mjs`. Do not point Workers Builds at `wrangler deploy` for this config: an assets-only upload would replace the production runtime. `scripts/deploy-safety-gates-test.mjs` proves validate-only-by-default behavior and binding/secret preservation (`keep_bindings`) for all production-mutating scripts.
