# D3 DNA architecture — CrytoEdge

Real D3 DNA integration via the official `@d3-inc/d3-dna-cloudflare-adapter`
(v0.13.0, pinned in `package.json`). This is **not** the internal DOMA
analytics contract (`DOMA_ANALYTICS_URL` / `X-Doma-MCP-Secret` in
`workers/market-pulse/intelligence-analytics.js`) — that is internal telemetry
emitted by MCP handlers and stays separate. D3 DNA is the edge
identity/policy middleware that runs *before* the origin Worker.

## Placements (exactly one DNA check per request)

Cloudflare matches Worker routes most-specific-first. The placements below
rely on that: every path gets exactly one DNA decision, never two.

| Traffic | Route | Worker | DNA placement |
| --- | --- | --- | --- |
| Site pages, Production MCP (`/api/mcp`, 18 tools), Market MCP (`/api/market-mcp`, 9 tools), all other www paths | `www.crytoedge.xyz/*` | `domacatcher-d3-dna` (standalone edge) | Adapter default export; passes traffic to the origin via the `ORIGIN` service binding → `domacatcher-preview` |
| Intelligence MCP (`/api/intelligence-mcp` + `/*`, 9 tools) | exact + `/*` (more specific than `/*`) | `domacatcher-intelligence-mcp` | `withD3Edge(baseWorker)` in `workers/intelligence-mcp/worker-dna.js` — the deployed bundle is `dist/intelligence-mcp-worker-dna.bundle.mjs`; deploying the plain bundle is refused |

Shared config (worker names, host, route pattern, env names, exclusions) is
the single source of truth in `workers/d3-dna/config.js`; Intelligence route
semantics live in `workers/intelligence-mcp/route-config.js`.

## Policy behavior (adapter-verified, runtime-tested in workerd)

- Pass → origin runs. Block → `403` before origin. Payment-required → `402`
  (or the MCP payment result) before origin. Never bypassed by this repo.
- The adapter reads the JSON-RPC body, so DNA sees the real MCP `method` and
  `tool` for `tools/call` on all three MCP endpoints (e2e-tested).
- `DNA_API_KEY` unset → the adapter is a transparent **no-op**. That is why
  route attachment refuses to run without the key (below): a route in front
  of a no-op Worker is false protection.
- Policy endpoint unreachable → fail-open by default (`DNA_FAIL_MODE` unset);
  `DNA_FAIL_MODE=closed` blocks instead. Both modes are runtime-tested.

## Request exclusions (what is never forwarded to D3)

Both DNA Workers carry these plain-text bindings (enforced at deploy time):

- `DNA_EXCLUDE_HEADERS=x-doma-mcp-secret,x-doma-test-client,cookie`
- `DNA_EXCLUDE_COOKIES=session,token,doma_mcp_secret,doma_test_client`

The cookie list matters because the adapter parses the `Cookie` header into a
separate cookies object: excluding the header alone would still leak parsed
cookie values. Exclusion behavior is verified against a mock policy endpoint
in `scripts/d3-dna-mcp-e2e-test.mjs` (payload inspection), not by config
strings.

## Deployment (three independent permissions — never combined)

`scripts/deploy-d3-dna-worker.mjs` (edge Worker):

1. **Validate** (default): local bundle check + GET reads only. Reports
   worker existence, `dnaApiKeyPresent` (by name), ORIGIN binding, route state.
2. **Deploy** (`APPLY_DEPLOY=1`): uploads a version, switches deployment to
   100%, writes bindings. Does not touch routes.
3. **Route** (`APPLY_ROUTE=1`): creates/updates `www.crytoedge.xyz/*`. Does
   not deploy. Refuses first (zero mutations) unless the Worker exists, is
   stateless, has the `DNA_API_KEY` secret binding, and its `ORIGIN` service
   binding points at `domacatcher-preview`.

`scripts/deploy-intelligence-mcp-worker.mjs` follows the same split:
validate-only by default, `APPLY_DEPLOY=1` to upload the DNA wrapper bundle,
`APPLY_ROUTE=1` to create/update its two routes.

### Secrets and `keep_bindings`

A Worker version upload receives exactly its explicit bindings **plus** the
binding types named in metadata `keep_bindings`, inherited from the previous
upload. Secret values are never returned by the API, so secrets cannot be
listed explicitly — `keep_bindings: ["secret_text"]` (derived from the types
actually present) is what preserves `DNA_API_KEY` and other secrets across
versions. Omitting it silently drops every secret. All deploy scripts use
`scripts/cloudflare-bindings.mjs` for this and verify post-deploy, by binding
**name only**, that nothing was dropped.

`DNA_API_KEY` safety rules:

- It exists only as a Cloudflare Worker `secret_text` binding (dashboard /
  Secrets API). It is never passed to a deploy script: setting it in the
  script's environment is refused before any Cloudflare call.
- Deploy scripts never read, log, or upload its value; checks are by name.
- Presence is reported (`dnaApiKeyPresent` / `dnaActive`) so a no-op DNA
  deployment can never masquerade as active protection.

## Route audit and apex honesty

`scripts/d3-dna-route-audit.mjs` is read-only (`GET /zones/{id}/workers/routes`
only; needs `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ZONE_ID`). It reports:

- **www coverage**: edge route + Intelligence exact/wildcard, each
  `VERIFIED` / `MISMATCH` / `MISSING` (mismatches fail the audit, exit 1).
- **Apex coverage** (`crytoedge.xyz`): `VERIFIED_EDGE_ROUTE` only if an apex
  route actually points at the DNA Worker; `NOT_COVERED` if an apex route
  points elsewhere; otherwise `NOT_VERIFIED` — apex may redirect/proxy to
  www at the DNS/zone level, which is not a Worker route and is not claimed
  or mutated here. Advertised MCP endpoints are on `www`.

Without credentials the audit reports `NOT VERIFIED` and exits 0.

## Production rollout — dependencies requiring explicit approval

Nothing in this repo deploys or mutates production by itself. Full rollout
needs, in order, each with explicit human approval:

1. Merge PR #21 (and keep PR #20's production-deploy gating intact in the
   workflow — PR #21 already includes the equivalent gate).
2. Set `DNA_API_KEY` as a `secret_text` secret on both DNA Workers via the
   Cloudflare dashboard/Secrets API (never through a script or chat).
3. Provide `CLOUDFLARE_ZONE_ID` for `crytoedge.xyz` to the operator shell.
4. `APPLY_DEPLOY=1 node scripts/deploy-d3-dna-worker.mjs` (edge Worker).
5. `APPLY_DEPLOY=1 node scripts/deploy-intelligence-mcp-worker.mjs`
   (DNA-wrapped Intelligence Worker).
6. `APPLY_ROUTE=1 node scripts/deploy-d3-dna-worker.mjs` (edge route; refuses
   without the key/ORIGIN preconditions).
7. `APPLY_ROUTE=1 node scripts/deploy-intelligence-mcp-worker.mjs` if its
   routes still need creation.
8. Post-checks: `npm run audit:d3-dna-routes`, then verify D3-side verified
   requests (`GET https://api.d3.com/v1/check?domain=www.crytoedge.xyz`).

Explicitly **not** part of rollout: DNS changes, D1/KV changes, migrations,
`ENABLE_INTELLIGENCE_LEDGER`, MCP Registry publication, or any change to
`game.js`/gameplay/leaderboard.
