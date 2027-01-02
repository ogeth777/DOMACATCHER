# Publish DOMA CATCHER to the official MCP Registry

DOMA CATCHER is a public remote-only Streamable HTTP MCP server. Its registry manifest is `server.json`:

- **Registry name:** `io.github.ogeth777/doma-catcher`
- **Remote endpoint:** `https://www.crytoedge.xyz/api/mcp`
- **Registry manifest version:** `1.10.0`
- **Production-observed MCP inventory:** 20 advertised read-only tools (checked 2026-12-27)
- **Repository source:** `api/mcp.js` and `api/mcp-core.js` define the same 14-tool inventory as the deployed Production Worker. The dedicated `workers/main-mcp/worker-dna.js` entry wraps that shared core with the D3 policy adapter for Cloudflare.
- **Registry search:** https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.ogeth777%2Fdoma-catcher

## Automated publication

The workflow `.github/workflows/publish-mcp-registry.yml` publishes this manifest using the official `mcp-publisher` CLI and GitHub Actions OIDC. It needs no PAT, personal token, private key or added repository secret.

The workflow runs automatically when `server.json` changes on `main`, and can also be started manually from the GitHub Actions tab. Before publication, it:

1. Runs the repository site-integrity checks.
2. Checks that the canonical production MCP endpoint responds with the manifest version.
3. Runs the production MCP smoke test against the advertised production inventory.
4. Validates `server.json` with the official publisher.
5. Authenticates with `github-oidc` and publishes the remote server metadata.

**D3 policy gate:** production MCP requests may return HTTP 402/payment handoff. The smoke test must stop on that response. Do not pay, sign, follow payment URLs, or bypass the gate automatically. A D3-gated smoke test (HTTP 402) is logged as a workflow warning and publication of the submission-ready manifest continues — the same handling as when the initial descriptor check is gated. A smoke-test failure for any non-402 reason still stops the workflow before publication.

After a successful run, verify the listing at https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.ogeth777%2Fdoma-catcher.

## Important implementation notes

- The Production Worker and repository MCP core both register the same 14 read-only tools. The dedicated Worker entry is D3-wrapped; do not deploy the plain Node HTTP wrapper or bypass the D3 policy gate.
- Do not replace the deployed Worker with `api/mcp.js` without first reconciling its implementation and bindings.
- Publishing adds discoverable server metadata; it does not itself generate agent visits.
- The Registry listing does not prove Doma Scouts visits, distinct agent users, or successful autonomous gameplay.
- Production MCP access remains subject to D3 policy.

Official references:
- [MCP Registry quickstart](https://modelcontextprotocol.io/registry/quickstart)
- [Publishing remote servers](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/remote-servers.mdx)
- [GitHub Actions OIDC publishing](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/github-actions.mdx)

## Glama

Glama can also list this hosted endpoint. Manual submission requires an authorized GitHub/Discord sign-in at [Glama MCP Connectors](https://glama.ai/mcp/connectors). The Glama connector is listed at https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher.
