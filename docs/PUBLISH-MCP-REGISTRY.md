# Publishing CrytoEdge MCP Servers to Public Registries

This document prepares the CrytoEdge MCP servers for publication to the official
MCP Registry and other suitable catalogs. **Nothing is published automatically.**
Publication is opt-in: after the changes are merged, an operator must manually
run the GitHub Actions workflow or the `mcp-publisher` CLI with authenticated
namespace ownership.

## Servers and manifests

Three MCP servers are defined in this repository. Each has a submission-ready
`server.json`-formatted manifest:

| Server | Manifest | Remote endpoint | Status |
|---|---|---|---|
| DOMA CATCHER (18 tools) | `server.json` | `https://www.crytoedge.xyz/api/mcp` | Available — publish candidate |
| CrytoEdge Doma Market (9 tools) | `server.market.json` | `https://www.crytoedge.xyz/api/market-mcp` | Available — publish candidate |
| CrytoEdge Intelligence (9 tools) | `server.intelligence.json` | `https://www.crytoedge.xyz/api/intelligence-mcp` | **STAGED** — do not publish until the separate Worker is deployed and the endpoint returns 200 |

The Intelligence server is **not** publishable yet: `/api/intelligence-mcp`
returns 404 in Production because the main `domacatcher-preview` Worker
deliberately does not deploy runtime API code. The safe fix is the separate,
stateless `domacatcher-intelligence-mcp` Worker (see
`scripts/deploy-intelligence-mcp-worker.mjs`). Publish Intelligence only after
that Worker is deployed and the endpoint is verified live.

## Schema

All manifests target the official MCP Registry schema `2025-12-11`:

```
"$schema": "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json"
```

Field limits enforced by the schema:

- `name`: matches `^[a-zA-Z0-9.-]+/[a-zA-Z0-9._-]+$`, 3–200 chars, exactly one slash
- `title`: 1–100 chars (optional)
- `description`: **1–100 chars** — capability-focused, not company-focused
- `version`: up to 255 chars, must be unique per publication, no ranges
- `remotes`: `type` is `streamable-http` or `sse`; `url` must be `https?://...`
- `repository`: requires both `url` and `source`

The `mcp-publisher` CLI validates against the schema and rejects over-limit
values before submission.

## Recommended: publish through GitHub Actions

After the manifests and endpoint checks are merged to `main`:

1. Open the repository's **Actions** tab.
2. Select **Publish CrytoEdge MCP Servers to MCP Registry**.
3. Choose **Run workflow** on `main`.

The workflow validates both publishable manifests, checks the live Production
MCP resources, authenticates with GitHub Actions OIDC and publishes both
DOMA CATCHER and Doma Market. It is idempotent for versions already marked
active/latest in the official Registry. It never publishes the staged
Intelligence manifest.

## CLI fallback (run manually after merge, on `main`)

### 1. Install the publisher

```bash
brew install mcp-publisher   # or download a release binary
mcp-publisher --help
```

### 2. Authenticate a namespace

The Registry checks namespace ownership, not endpoint ownership. For a
GitHub-hosted repo, use the GitHub login so the name starts with
`io.github.<your-username>/`:

```bash
mcp-publisher login github
```

This grants the personal namespace `io.github.<username>/`. All three
manifests already use `io.github.ogeth777/...`, which matches this repo's
owner. If publishing under an organization namespace, use a GitHub Actions
workflow or a personal access token that can read the organization role, and
the publisher must be an organization owner.

### 3. Publish each available server

```bash
# DOMA CATCHER (18 tools)
mcp-publisher publish server.json

# CrytoEdge Doma Market (9 tools)
mcp-publisher publish server.market.json
```

The CLI validates the file, checks namespace authentication, and creates an
immutable new version. Each successful publish is reported with the server name
and version.

### 4. Do NOT publish Intelligence yet

```bash
# Blocked until /api/intelligence-mcp returns 200 in Production.
# mcp-publisher publish server.intelligence.json   # DO NOT RUN YET
```

### 5. Bumping versions

The Registry rejects version ranges (`^1.2.3`, `~1.2.3`, etc.) and treats
each published version as immutable. To update metadata or the remote URL,
bump `version` in both the manifest and any corresponding package, then
re-publish. Prereleases (`1.0.0-1`) sort before the release they belong to.

## D3 Verified status is separate from Registry publication

A Registry listing helps MCP clients discover the endpoints, but it does not
make visits Verified. D3 assigns that label only when the agent signs each
request with its registered ERC-8004 wallet using RFC 9421 signatures. See
[d3-verified-agent-requests.md](../d3-verified-agent-requests.md).

## Other catalogs

Glama imports the official MCP Registry and refreshes its index periodically.
After a successful official publication, check
https://glama.ai/mcp/servers for the listings. Do not claim a directory listing
until it is visible there.

No publication is performed merely by merging this repository. Confirm real
publication only after the official Registry returns an active version for the
specific server name and version.
