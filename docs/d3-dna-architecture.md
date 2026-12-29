# D3 DNA architecture — CrytoEdge

Real D3 DNA integration via the official `@d3-inc/d3-dna-cloudflare-adapter`
(v0.13.0, pinned in `package.json`). This is **not** the internal DOMA
analytics contract (`DOMA_ANALYTICS_URL` / `X-Doma-MCP-Secret` in
`workers/market-pulse/intelligence-analytics.js`) — that is internal telemetry
emitted by MCP handlers and stays separate. D3 DNA is the identity/policy
middleware that evaluates eligible requests before their origin Worker runs.

## Production route placement

Cloudflare selects the most-specific matching Worker route. The dedicated
Market MCP rule must therefore be more specific than the pre-existing
`www.crytoedge.xyz/api/market*` route, and the general edge rule must remain
the fallback for other www paths.

| Traffic | Route | D3 Worker / placement | Pass-through origin |
| --- | --- | --- | --- |
| Main site and DOMA CATCHER MCP (`/api/mcp`, 18 tools) | `www.crytoedge.xyz/*` | `domacatcher-d3-dna` | `ORIGIN` service binding → `domacatcher-preview` |
| Market MCP endpoint, manifest and health family (`/api/market-mcp*`) | `www.crytoedge.xyz/api/market-mcp*` (more specific than `/api/market*`) | `domacatcher-d3-dna` | `ORIGIN_MARKET` service binding → `crytoedge-doma-market` |
| Intelligence MCP (`/api/intelligence-mcp` + wildcard, 9 tools) | exact + wildcard routes | `domacatcher-intelligence-mcp` | `withD3Edge(baseWorker)` in `workers/intelligence-mcp/worker-dna.js` |

The edge dispatches by request pathname **after** the D3 policy decision. A
blocked or payment-required request never invokes either service binding.
The `/api/market-mcp*` rule is intentionally narrow: other Market REST routes
such as `/api/market/domains`, `/api/market/tokens` and `/api/market/listings`
remain on their existing Worker route and are **not claimed as D3-protected**
by this integration. Similarly, the Agent Discovery, Market Pulse, navigation
and other more-specific Worker routes are not covered by the broad edge rule
unless they have their own D3 wrapper or specific edge route.

Shared configuration (Worker names, www host, route patterns, env names and
exclusions) is in `workers/d3-dna/config.js`; Intelligence route semantics
remain in `workers/intelligence-mcp/route-config.js`.

## Policy behavior and request accounting

- Pass → the selected service binding is invoked.
- Block → `403` before either origin binding is invoked.
- Payment-required → `402` (or the MCP payment result) before the origin runs.
- The adapter reads the JSON-RPC body so DNA can evaluate the real MCP method
  and tool name for `tools/call`.
- `DNA_API_KEY` unset → the adapter is a transparent **no-op**. Route attach
  refuses unless the Worker has the secret binding, checked by name only.
- Policy endpoint unreachable → fail-open by default; `DNA_FAIL_MODE=closed`
  blocks instead. Both modes are runtime-tested.

The edge E2E test runs the real bundled adapter in Miniflare and uses distinct
mock service bindings for the main and Market MCP origins. The Intelligence
Worker wrapper is covered by its own runtime and deployment-bundle tests.
These tests establish behavior in the local workerd runtime; they do not prove
that Production routes have been attached or that D3 has marked a visit
verified.

## Request exclusions

Both DNA Workers carry these plain-text bindings (enforced at deploy time):

- `DNA_EXCLUDE_HEADERS=x-doma-mcp-secret,x-doma-test-client,cookie`
- `DNA_EXCLUDE_COOKIES=session,token,doma_mcp_secret,doma_test_client`

The cookie list matters because the adapter parses the `Cookie` header into a
separate cookies object: excluding the header alone would still leak parsed
cookie values. Exclusion behavior is verified against a mock policy endpoint
in `scripts/d3-dna-mcp-e2e-test.mjs`, not by config strings.

## Deploy safety gates

`scripts/deploy-d3-dna-worker.mjs` has independent validate, deploy and route
modes:

1. **Validate** (default): local bundle validation and Cloudflare GET reads.
   It reports Worker state, secret presence by name, both origin bindings and
   the two required route states. No API mutations.
2. **Deploy** (`APPLY_DEPLOY=1`): uploads the Worker bundle and deploys a
   version at 100%; writes `ORIGIN`, `ORIGIN_MARKET` and exclusion bindings.
   It does not touch zone routes.
3. **Route** (`APPLY_ROUTE=1`): creates/updates both
   `www.crytoedge.xyz/*` and `www.crytoedge.xyz/api/market-mcp*`. Before
   the first mutation it verifies the Worker exists, remains stateless, has
   the `DNA_API_KEY` secret and both correctly targeted service bindings.
   It does not upload or deploy a Worker version.

Zone-route changes use the Cloudflare Zones API (`/zones/{zone_id}/workers/routes`).
They are never run without `APPLY_ROUTE=1`; this PR changes only deploy code
and tests, not the live Cloudflare routes.

## Secrets and binding preservation

A Worker version upload receives its explicit bindings plus the binding types
named in metadata `keep_bindings`, inherited from the previous upload. Secret
values are never returned by Cloudflare's API, so secret preservation is
verified by binding name/type only. Omitting `keep_bindings` can silently
drop `DNA_API_KEY`; the deploy script derives and verifies it.

- `DNA_API_KEY` exists only as a Cloudflare `secret_text` binding.
- It is never passed through the deploy script environment or written to
  source. The script refuses if `DNA_API_KEY` appears in its process env.
- No D1/KV, Intelligence Ledger binding, migration or ledger-enable flag is
  added to the stateless edge Worker.

## Route audit and apex honesty

`scripts/d3-dna-route-audit.mjs` is read-only and uses only
`GET /zones/{id}/workers/routes`. With credentials it verifies the edge
fallback route, the Market MCP-specific route, and the Intelligence exact and
wildcard routes independently. Missing or mismatched www routes fail the
audit. Apex coverage (`crytoedge.xyz`) is reported separately as
`VERIFIED_EDGE_ROUTE`, `NOT_COVERED` or `NOT_VERIFIED`; no DNS or apex
route is inferred from a www route.

Without Cloudflare zone credentials the audit reports `NOT VERIFIED` and
exits 0. No external D3 verified visit is inferred from a route audit.

## Production rollout — explicit approval required

Nothing in this PR deploys or mutates Production. A live rollout still needs
the operator to provision `DNA_API_KEY` on both DNA Workers, deploy the
edge and Intelligence wrapper versions, and explicitly run the route attach
steps after confirming the service bindings and route preconditions. This
work does not change DNS, custom domains, existing Worker routes, D1/KV
data, migrations, `ENABLE_INTELLIGENCE_LEDGER`, or gameplay/`game.js`.
