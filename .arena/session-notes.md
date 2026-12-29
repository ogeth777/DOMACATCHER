# Sprint Notes — D3 DNA Integration (PR #21)

## Current state

Branch `arena/69a7214f-domacatcher-d3-dna-integration`, based on `main` `7480638`.
PR #21 OPEN: https://github.com/ogeth777/DOMACATCHER/pull/21
PR #20 OPEN (independent, NOT merged): production deploy gating fix.

`package-lock.json` intentionally untracked (standing constraint).
`dist/` intentionally untracked (.gitignore).

## What this PR adds

Real D3 DNA integration for CrytoEdge via `@d3-inc/d3-dna-cloudflare-adapter` 0.13.0.
NOT the internal DOMA Analytics contract (`DOMA_ANALYTICS_URL` / `X-Doma-MCP-Secret`
in `workers/market-pulse/intelligence-analytics.js`) — that stays separate.

## Architecture

1. Standalone DNA edge Worker `domacatcher-d3-dna` (`workers/d3-dna/worker.js`)
   — default adapter export, route `www.crytoedge.xyz/*`, ORIGIN service
   binding → `domacatcher-preview`. Protects 18 Production MCP tools + 9 Market
   MCP tools + all site traffic. Blocked → 403, payment → 402 before origin.
2. Intelligence MCP DNA-wrapped entry (`workers/intelligence-mcp/worker-dna.js`)
   — `withD3Edge(baseWorker)` for the 9 Intelligence MCP tools at their own
   (more specific) routes.

## Deploy script: three separate modes (fixed this sprint)

`scripts/deploy-d3-dna-worker.mjs` — permissions are NOT combined:
- validate (default, read-only): only GET + local bundle check. No POST/PUT/DELETE.
- deploy (`APPLY_DEPLOY=1`): upload Worker, create version, switch deployment to
  100%, write ORIGIN service binding. Does NOT touch routes.
- route mutation (`APPLY_ROUTE=1`): create/update zone route. Does NOT deploy.

Neither flag implies the other. Both required for full rollout.
Refuses D1/KV/Intelligence-Ledger bindings before any mutation.

## Tests (all PASS, wired into CI + package.json)

- `npm run test:d3-dna` → build + 3 runtime/gating tests
- `scripts/build-d3-dna-workers.mjs` — esbuild builder (forbidden-import guards)
- `scripts/d3-dna-edge-runtime-test.mjs` — real workerd: pass/block/payment,
  MCP visibility, CORS OPTIONS, fail-open
- `scripts/d3-dna-intelligence-mcp-runtime-test.mjs` — real workerd:
  withD3Edge()-wrapped Intelligence MCP, initialize/tools/list/tools/call
- `scripts/d3-dna-deploy-route-test.mjs` — 12 scenarios: no mutation without
  flags, deploy and route mutation independent, wrong config stops before mutation

## PR #20 / PR #21 reconciliation

PR #20 (production deploy gating) was NOT merged. PR #21's workflow now
includes the same gate (`workflow_dispatch` + `deploy_production=true` +
`github.ref == 'refs/heads/main'`) so merging PR #21 does NOT re-enable
automatic production deployment.

## Adapter 0.13.0 verification (from real source, not comments)

- Env: `DNA_API_KEY`, `DNA_ENABLED`, `DNA_ENDPOINT`, `DNA_FAIL_MODE`,
  `DNA_TIMEOUT_MS`, `DNA_PAYMENT_TIMEOUT_MS`, `DNA_EXCLUDE_HEADERS`,
  `DNA_EXCLUDE_COOKIES`, `DNA_SAMPLE_RATE`, `POLICY_WORKER` (Fleet),
  `ORIGIN`, `ORIGIN_URL`
- default export: `{ fetch: createEnforcedFetch(proxyToOrigin) }`
- ORIGIN binding: `env.ORIGIN.fetch(request)` (service binding, precedence)
  → `ORIGIN_URL` (path/query rewrite) → bare `fetch` (zone routing)
- DNA_API_KEY unset → `policyTransport` returns null → transparent no-op
- MCP: `mcpCarriageOf` reads JSON-RPC body for `method`/`tool`;
  `liftMcpPayment` lifts `x402/payment`/`Dna-Key`; `withMcpResult` rewrites
  JSON-RPC result. DNA sees real MCP tool calls.
- D3 unavailable: policy call fails → paying → fail-closed `payment_unavailable`;
  `DNA_FAIL_MODE=closed` → block; default → fail-open.

## Accelerated batch on top of PR #21 (2026-12-29)

Stacked commits on session branch `arena/019299e3-domacatcher` (based exactly
on PR #21 head `71d6ac8`; PR #21 and PR #20 themselves untouched/unmerged):

- **keep_bindings / secret preservation (correction):** a version upload
  gets its explicit bindings PLUS types named in metadata.keep_bindings
  inherited from the previous upload. The earlier "secrets persist via the
  Secrets API" assumption was wrong for version uploads — without
  keep_bindings, DNA_API_KEY would be dropped and DNA would no-op. All
  deploy scripts now use scripts/cloudflare-bindings.mjs: carry forward
  non-secret bindings, required bindings override stale same-name values,
  keep_bindings derived from present secret types, post-deploy verification
  by binding name (secrets included). Asset-sync keep_bindings is derived
  from the deployed version's actual types (was a hardcoded subset).
  DNA_API_KEY in a deploy script's env is refused; presence is by name only.
- **Route attach preconditions:** APPLY_ROUTE on the edge script refuses
  (zero mutations) without an existing stateless Worker carrying
  DNA_API_KEY secret_text + ORIGIN→domacatcher-preview.
- **Intelligence deploy gate:** APPLY_DEPLOY=1 required to upload (was:
  running the script always deployed); DNA_EXCLUDE_* now required on the
  Intelligence Worker too; dnaApiKeyPresent/dnaActive reported.
- **Route audit:** structured www/apex coverage matrix; apex is
  NOT_VERIFIED unless a real apex route points at the DNA Worker (never
  claimed, never mutated). Needs only token+zone.
- **MCP inventory:** fixed ARD (1.5.1/17→1.6.0/18) and AI Catalog
  (1.7.0→1.6.0, market 1.0.0→1.1.0) drift; AgentRoot market parity fields;
  new behavioral mcp-inventory-test.mjs (runtime handlers vs cards).
- **Tests:** misleading source-string tests replaced with behavioral ones
  (stateful mock drop detection, bundle-swap refusal, mock-live GET-only
  audit, real matcher semantics). CI dedupes the D3 bundle build.

Production dependencies still requiring explicit approval (unchanged
prohibitions): merge PR #21; set DNA_API_KEY secrets on both DNA Workers
via dashboard/Secrets API; provide CLOUDFLARE_ZONE_ID; APPLY_DEPLOY (edge +
Intelligence); APPLY_ROUTE (edge + Intelligence if needed); post-checks
via audit script + D3 API. No production mutation was performed.

## Not done (per hard prohibitions)

No Cloudflare Production deploy, routes, bindings, secrets or DNS changes.
No D1/KV/game.js/gameplay/leaderboard changes. No ENABLE_INTELLIGENCE_LEDGER.
No MCP Registry publish. No payments/402/401/403 bypass. PRs not merged.

## Full-scale cycle (2026-12-29, branch arena/019299e3-domacatcher)
- Merge ece1939: reconciled PR #21 127a475 keep_bindings into PR #22.
  Planner-based deploy contract kept; PR #21 output aliases
  (secretsPreserved/secretsPreservedNames) ported. PR #22 CONFLICTING -> resolved.
- 52f1282 (B/D/E): structured sanitized MCP errors (market + intelligence),
  JSON-RPC 405s on all handlers, client_class attribution, market analytics
  emission, pulse-worker 404 routing + detail sanitization, protocol-version
  honesty. New scripts/mcp-error-contract-test.mjs.
- b0898a6 (C): phantom URL cleanup (theme.css/js, market-charts, explorer,
  analytics.js, /market extensionless), generated knowledge-articles.json
  (18 articles), ARD phantom entry removed, endpoint-provenance table,
  new scripts/discovery-links-test.mjs (955 paths resolve).
- Local full site-integrity mirror: 44/44 steps PASS + 68/68 node --check.
- Production untouched: no deploy, no CF mutation, no ledger enablement,
  no game.js changes. PRs #21/#22 NOT merged (per standing instruction).

## Independent review cycle (2026-12-29, PR #21 127a475 / PR #22 f5e9514 base)
- Review found 4 production-mutating scripts deployed/migrated on bare
  invocation (deploy-agent-feed, deploy-market-pulse, deploy-cloudflare-assets,
  migrate-intelligence-ledger). Fixed to validate-only-by-default behind
  APPLY_DEPLOY=1 / APPLY_MIGRATIONS=1; workflow deploy job sets APPLY_DEPLOY=1.
- Pulse fetchSummary gained 10s upstream timeout (was unbounded).
- DNA deploy scripts: dnaActive respects DNA_ENABLED=false; dnaFailMode reported.
- New scripts/deploy-safety-gates-test.mjs (mock-CF subprocess tests, 9 scenarios).
- npm audit (temp lockfile): 0 vulnerabilities.
- MCP compat probes: GET SSE -> 405 JSON-RPC (stateless-correct), INIT 2025-11-25
  negotiated, notifications/initialized -> 202. Pulse agentId SHA-256 hashed.
- Full CI mirror on Node 24.24: 45/45 PASS. Production untouched throughout.
- NOTE for owner: main's workflow auto-deploys on push/merge to main until
  PR #20 (or #21/#22) lands the workflow_dispatch gate. Merge PR #20 first.

## 2026-12-29 — Cloudflare Preview fixed; deploy-gates test strengthened (commit 72a95e4)

- Root cause of every `Workers Builds: domacatcher-preview` failure (incl. build `5f7d22c1-516b-4232-bc79-2ffc088ecc80`): repo had no Wrangler config, and `wrangler preview` requires one with a `previews` block.
- Fix: assets-only `wrangler.jsonc` (name `domacatcher-preview`, no `main`, no bindings/routes/secrets anywhere; `previews` = only `ENVIRONMENT=preview` var) + `.assetsignore` mirroring `isPublicAsset()` (all 85 public files whitelisted, verified by derivation). Preview cannot touch production D1/KV/secrets/routes; `wrangler deploy` cannot replace the production runtime. `wrangler 4.177.0` pinned as devDependency (previews need ≥4.135.0). Production still deploys only via gated `scripts/deploy-*.mjs`.
- Result: check-run `162506788868` **success**, build `f81cff45-e8ec-49b3-8362-10072e21a9a0`, dashboard preview `.../production/previews/arena-019299e3-domacatcher/builds/f81cff45-...`. site-integrity success; PR #22 OPEN MERGEABLE @ `72a95e4`.
- `deploy-safety-gates-test.mjs` strengthened: captures FormData metadata, asserts concrete mutating calls under APPLY (assets-upload-session, versions, deployments, script PUT) and preservation (`keep_bindings` d1/secret_text, exact DB/KV bindings, secrets never uploaded). Local Node 24 mirror 45/45.
- Full review re-run: all six production-mutating scripts validate-only by default; smoke tests are read-probes (ledger smoke env-gated, writes nothing); `game.js` unchanged vs origin/main; MCP inventory/compat green in CI mirror.
- Production untouched: no merge, no deploy, no mutations.

## 2026-12-29 — MCP 2026-07-28 honest compat test + preview assetsignore hardening (independent-review fixes)

- `scripts/mcp-protocol-compat-test.mjs` rewritten. Ground truth from installed SDK (@modelcontextprotocol/server 2.6.0): legacy LATEST_PROTOCOL_VERSION=2025-11-25; modern 2026-07-28 served natively by createMcpHandler entry with real `server/discover` (supportedVersions/resultType/ttlMs/cacheScope/capabilities — all verified in SDK runtime + loopback probe). Old test: per-line SSE parsing (dropped multi-line data payloads), "NOT SUPPORTED"+exit 0 on missing discover (false pass), and a fake legacy line with no legacy code. New test: proper SSE event parser (+unit checks), REAL loopback legacy 2025-11-25 initialize/list/call on api/mcp.js (9 tools repo inventory) and api/market-mcp.js (9), modern discover/list/call must pass (absence = FAIL), intelligence loopback discover/list (9). Production smoke separated: env-gated (MCP_PRODUCTION_SMOKE=1 required / MCP_URL attempt-only), 401/402/403 stop, unreachable = fail-if-required else loud SKIP. Manifest honesty guard: if any manifest claims 2026-07-28, prod discover must be proven or test fails (currently none claim it; mcp-tools.json explicitly does not).
- `.assetsignore`: empirical git-matcher check found package-lock.json leaking via !/*.json whitelist -> explicit deny added. New `scripts/preview-config-test.mjs`: wrangler.jsonc assertions (assets-only, previews={vars} only, forbidden-key tripwire) + git check-ignore derivation over HEAD tracked set (85 public in; 114 tracked internal + generated paths out).
- CI: compat loopback + agent-analytics-integration + intelligence-analytics + preview-config now EXECUTE (previously node --check only). Production smokes (mcp-smoke, production-resource, agent-feed-production, intelligence-ledger-production) remain check-only/separate by design. Node 24 mirror 49/49 PASS.
- Preview Cancelled report: GitHub API shows exactly one Workers Builds check-run per commit, both success (72a95e4 build f81cff45, ae9cfc5 build 2943b241) — no cancelled attempt visible GitHub-side; a dashboard-side cancelled attempt is consistent with a superseded build when ae9cfc5 was pushed ~1 min after 72a95e4. Mitigation: single push per cycle.
- Production HTTP probes (/, /support.html, /help.html, /sitemap.xml, /robots.txt, MCP cards, MCP POST initialize) NOT performed: sandbox egress to crytoedge.xyz blocked (curl rc=35 SSL, HTTP 000; node fetch failed). Recorded honestly; no prod status claimed.
- PR #20 still OPEN; main workflow has GPT's guarded-release gating (deploy on main push + credentials check) diverging from PR #20/PR #22 dispatch-only model — flagged, main untouched by this cycle. game.js unchanged vs origin/main.
