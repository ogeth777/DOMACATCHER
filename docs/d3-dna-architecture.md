# D3 DNA architecture — CrytoEdge

Real D3 DNA integration via the official `@d3-inc/d3-dna-cloudflare-adapter`
(v0.13.0, pinned in `package.json`). This is **not** the internal DOMA
analytics contract (`DOMA_ANALYTICS_URL` / `X-Doma-MCP-Secret` in
`workers/market-pulse/intelligence-analytics.js`) — that is internal telemetry
emitted by MCP handlers and stays separate. D3 DNA is the identity/policy
middleware that evaluates eligible requests before their origin Worker runs.

## Production route placement

Cloudflare selects the most-specific matching Worker route. Broad host routes
alone are not sufficient: every more-specific www **and apex** route must also
point to the D3 edge, or it bypasses DNA. The deploy script inventories and
re-homes all existing specific routes on both hosts while preserving their
original handlers as service-binding origins.

| Traffic | D3 route family | Pass-through origin |
| --- | --- | --- |
| Main pages and DOMA CATCHER MCP | `www.crytoedge.xyz/*`; apex non-routed paths canonicalize to www | `ORIGIN` → `domacatcher-preview` |
| www homepage and premium navigation asset; apex root redirect | www root + `/theme.js` routes; apex root is redirected by the D3 wrapper after policy evaluation | `ORIGIN_NAV` → `crytoedge-market-nav` for www root/theme assets |
| Agent Hub, llms.txt, agent sitemap, AgentRoot and AI Catalog | existing specific discovery routes | `ORIGIN_DISCOVERY` → `crytoedge-agent-discovery` |
| Market Skill, machine guide, server manifest and MCP server card | static asset routes on both hosts | `ORIGIN` → `domacatcher-preview` (current nine-tool source of truth) |
| Doma Market REST/MCP and apex Market pages | www/apex `/api/market*`; apex `/market*`; www MCP-specific route | `ORIGIN_MARKET` → `crytoedge-doma-market` |
| Market Pulse endpoints (`/api/pulse*`) | existing specific pulse routes | `ORIGIN_PULSE` → `crytoedge-market-pulse` |
| Intelligence MCP (`/api/intelligence-mcp` + wildcard, 9 planned tools) | exact + wildcard routes | `domacatcher-intelligence-mcp`, independently wrapped with `withD3Edge` |

After D3 approves a request, the edge dispatches by pathname to the original
Worker using a Cloudflare service binding. The response is preserved. A block
or payment-required decision occurs before any origin is invoked. The read-only
route audit now fails if **any** more-specific www or apex route points outside
the D3 edge, except the separately wrapped Intelligence MCP Worker. Apex does
not get a broad Worker route: explicit apex overrides are wrapped individually
and the root is redirected to canonical www after D3 evaluates the request.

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

The edge runtime test runs the real bundled adapter and exercises the main,
Market, Agent Discovery, navigation and Market Pulse service bindings. The
Intelligence Worker wrapper is covered by its own runtime and deployment-bundle tests.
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
   It reports Worker state, secret presence by name, all five origin bindings
   and every specific www route that still bypasses D3. No API mutations.
2. **Deploy** (`APPLY_DEPLOY=1`): uploads the Worker bundle and deploys a
   version at 100%; writes the five origin service bindings and exclusion bindings.
   It does not touch zone routes.
3. **Route** (`APPLY_ROUTE=1`): creates/updates the broad edge route and
   moves every existing more-specific www route to the D3 edge. Before the
   first mutation it verifies the Worker exists, remains stateless, has the
   `DNA_API_KEY` secret and all five correctly targeted service bindings.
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
`GET /zones/{id}/workers/routes`. With credentials it verifies the www edge route, the Market MCP specific
route, and every explicit apex route. Intelligence MCP exact/wildcard routes
are required only when that endpoint is activated; when both are absent the
audit reports STAGED_NOT_ROUTED, matching the pending D3 policy review. A
partial or mismatched pair fails. Missing or mismatched www routes fail the
audit; any more-specific www/apex route that bypasses DNA also fails. Apex's
non-routed paths are expected to canonicalize to www and are verified by the
Production redirect smoke test.

Without Cloudflare zone credentials the audit reports `NOT VERIFIED` and
exits 0. No external D3 verified visit is inferred from a route audit. A
successful route audit proves only that requests are sent through D3; it does
not manufacture a Verified identity. D3 assigns that label only when the
agent's request signature or operator-published IP address proves its origin.

## Production rollout — explicit approval required

Nothing in this PR deploys or mutates Production. A live rollout still needs
the operator to provision `DNA_API_KEY` on both DNA Workers, deploy the
edge and Intelligence wrapper versions, and explicitly run the route attach
steps after confirming the service bindings and route preconditions. This
work does not change DNS, custom domains, existing Worker routes, D1/KV
data, migrations, `ENABLE_INTELLIGENCE_LEDGER`, or gameplay/`game.js`.


## D3 Verified agent identity

D3 evaluates each eligible request and labels it Verified, Name only, Impersonator or No name. CrytoEdge cannot set the label. An ERC-8004 registration alone does not make a request Verified: the agent must sign each HTTP request with its registered wallet using RFC 9421 HTTP Message Signatures (`tag=erc8004`), cover `@authority`, include `content-digest` for request bodies and use a fresh signature. See the [D3 Verified agent request guide](https://www.crytoedge.xyz/d3-verified-agent-requests.md) and [official D3 ERC-8004 documentation](https://ai.d3.com/docs/erc8004).
