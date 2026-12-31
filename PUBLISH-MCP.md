# CrytoEdge MCP Registry publication status

Checked **31 December 2026**.

## Official MCP Registry — already published

Both Production services have active, latest records in the official MCP
Registry:

| Server | Namespace / version | Registry state | Tools |
|---|---|---|---|
| DOMA CATCHER | `io.github.ogeth777/doma-catcher@1.6.0` | Active / latest; published 2026-12-28 | Current Production inventory: 20 |
| CrytoEdge Doma Market | `io.github.ogeth777/crytoedge-doma-market@1.1.0` | Active / latest; published 2026-12-30 | 9 |

Direct Registry records:

- https://registry.modelcontextprotocol.io/v0.1/servers/io.github.ogeth777%2Fdoma-catcher/versions/latest
- https://registry.modelcontextprotocol.io/v0.1/servers/io.github.ogeth777%2Fcrytoedge-doma-market/versions/latest

**Known metadata discrepancy:** the immutable DOMA CATCHER v1.6.0 Registry
record still says “18 read-only tools”, while the current repository Production
inventory and contract tests report 20. The repository's `server.json` and
`mcp-tools.json` describe the 20-tool inventory. Do not try to overwrite an
already published immutable version or publish a new version while the
runtime/server version alignment is unresolved. The live `tools/list`
response is authoritative.

The Doma Market v1.1.0 Registry record accurately says nine read-only tools.

## Publication workflow

The GitHub workflow
`.github/workflows/publish-mcp-registry.yml` is triggered by
`workflow_dispatch` only. It does **not** run automatically when
`server.json` changes on `main`.

When the next version is genuinely ready:

1. Reconcile the deployed Worker version, the production inventory and the
   Registry manifest.
2. Bump the relevant manifest version only when the corresponding Production
   runtime release is ready.
3. Run **Publish CrytoEdge MCP Servers to MCP Registry** manually from the
   repository Actions tab on `main`.
4. Verify the exact version returned by the official Registry API.

The workflow uses GitHub Actions OIDC and the official `mcp-publisher` CLI; it
does not require a repository PAT or a new secret. A descriptor probe that is
blocked by the D3 policy gate is logged and the direct MCP smoke test is
skipped; the workflow still requires the remaining resource/manifest checks
to pass. It must never pay, sign or bypass a D3 handoff. A Registry record is
discovery metadata, not proof that D3 will allow every request.

## Glama

The two public Glama connector pages are:

- https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher
- https://glama.ai/mcp/connectors/io.github.ogeth777/crytoedge-doma-market

As checked on 31 December 2026, Glama reported DOMA CATCHER as **Unhealthy**
(71.4% uptime over 24 hours; cached listing showed 18 tools) and Doma Market
as **Healthy** (100%; 9 tools). Both pages offer an owner claim and test-profile
configuration. The public listing does not mean the owner claim is complete;
those settings require an authorized Glama sign-in. The D3 trust classification
is independent of Glama's health status.

## AgentRoot

The manifest at
https://www.crytoedge.xyz/.well-known/agentroot.json contains 18 discovery
records. The domain TXT pointer is published and returned this value on
31 December 2026:

```text
v=ar1 manifest=https://www.crytoedge.xyz/.well-known/agentroot.json
```

DNS publication does not prove that an AgentRoot downstream index has accepted
or verified the domain.

## Smithery

No dedicated CrytoEdge record was found in the public Smithery search checked
on 31 December 2026. The local `smithery.html` page is now described as a
technical profile, not a Smithery listing or vendor-verification badge. Do not
claim a Smithery listing until a dedicated public connector page is visible.

## D3 Verified status remains separate

Official MCP Registry publication, a Glama listing, a configured connector,
and a successful MCP tool call do not by themselves mean the request was
classified as D3 Verified. Only D3 can assign that label to signed requests.
See https://www.crytoedge.xyz/d3-verified-agent-requests.md.
