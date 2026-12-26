# Publish DOMA CATCHER to the official MCP Registry

DOMA CATCHER is a public remote-only Streamable HTTP MCP server. Its registry manifest is `server.json`:

- **Registry name:** `io.github.ogeth777/doma-catcher`
- **Remote endpoint:** `https://www.crytoedge.xyz/api/mcp`
- **Version:** `1.5.0`
- **Registry search:** https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.ogeth777%2Fdoma-catcher

## Automated publication

The workflow `.github/workflows/publish-mcp-registry.yml` publishes this manifest using the official `mcp-publisher` CLI and GitHub Actions OIDC. It needs no PAT, personal token, private key or added repository secret.

The workflow runs automatically when `server.json` changes on `main`, and can also be started manually from the GitHub Actions tab. The current manifest version is `1.5.2`; its MCP server exposes 18 read-only tools, including DNS/RDAP lookup, DNS security evidence review and repeatable domain-change monitoring. Before publishing, it:

1. Runs the site-integrity checks.
1. Waits for the Cloudflare Worker and custom-domain route to answer with the expected version.
2. Performs a live MCP POST smoke test, including all 17 tool definitions and domain research endpoints.
3. Validates `server.json` with the official publisher.
4. Authenticates with `github-oidc` and publishes the remote server metadata.

After a successful run, verify the listing at https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.ogeth777%2Fdoma-catcher.

## Important

- Publishing adds discoverable server metadata; it does not itself generate agent visits.
- The Registry is currently in preview and may change.
- The remote endpoint must remain publicly accessible.
- The listing does not prove Doma Scouts visits or distinct agent users.

Official references:
- [MCP Registry quickstart](https://modelcontextprotocol.io/registry/quickstart)
- [Publishing remote servers](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/remote-servers.mdx)
- [GitHub Actions OIDC publishing](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/github-actions.mdx)

## Glama

Glama can also list this hosted endpoint. Manual submission requires an authorized GitHub/Discord sign-in at [Glama MCP Connectors](https://glama.ai/mcp/connectors). The Glama connector is listed at https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher.
