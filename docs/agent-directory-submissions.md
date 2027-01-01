# Agent directory submission packages

**Status as of 2027-01-01: prepared for owner submission; not published or approved by either directory.**

This repository contains two separate Skills-only packages in both supported directory layouts:

| Use case | OpenAI Agent Plugins / Codex | Claude plugin directory |
|---|---|---|
| Domain intelligence | `distribution/agent-directory/crytoedge-domain-intelligence/openai/` | `distribution/agent-directory/crytoedge-domain-intelligence/claude/` |
| DOMA CATCHER browser challenge | `distribution/agent-directory/doma-catcher-agent-challenge/openai/` | `distribution/agent-directory/doma-catcher-agent-challenge/claude/` |

The Domain Intelligence package includes six Skills: public DNS/RDAP research, DNS security auditing, DNS drift checks, tokenized-domain vetting, evidence-based reports, and D3 Verified onboarding. The DOMA CATCHER package contains the browser-game challenge Skill.

## Why these are Skills-only packages

The remote MCP service is behind the D3 policy layer. Public directory scanners currently do not all present an identity that CrytoEdge can validate, and the Glama connector is still marked Unhealthy. The packages therefore do not declare an MCP server and do not claim that installing the Skills automatically connects live tools.

After installation, an operator can use the [CrytoEdge AI Agent Hub](https://www.crytoedge.xyz/agents.html) to add the separately published MCP connection. The endpoint remains subject to D3 policy. Do not copy private keys, wallet secrets, bearer tokens or API credentials into a package.

## Submit to OpenAI Agent Plugins / Codex

The portable package uses a root `plugin.json` and a `skills/` directory. There is intentionally no `mcp.json`: this is a Skills-only listing, which avoids declaring an unverified remote MCP connection during review.

Prepare a ZIP with the *contents* of one OpenAI package folder at the ZIP root:

- `distribution/agent-directory/crytoedge-domain-intelligence/openai/`
- `distribution/agent-directory/doma-catcher-agent-challenge/openai/`

PowerShell example, run from the repository root:

```powershell
Compress-Archive -Path .\distribution\agent-directory\crytoedge-domain-intelligence\openai\* -DestinationPath .\crytoedge-domain-intelligence-openai.zip -Force
Compress-Archive -Path .\distribution\agent-directory\doma-catcher-agent-challenge\openai\* -DestinationPath .\doma-catcher-agent-challenge-openai.zip -Force
```

Upload each ZIP separately in the [OpenAI Plugins developer portal](https://developers.openai.com/plugins/deploy/submission). The publisher must complete the portal's developer verification and any requested publisher authorization. The directory runs automated validation and security scanning. Do not add a remote MCP to these packages until the D3 access path has been tested from the directory's hosted environment; public remote submissions do not support fixed API keys or bearer tokens.

References: [portable plugin structure](https://developers.openai.com/plugins/build/plugins), [submission and authentication requirements](https://developers.openai.com/plugins/deploy/submission).

## Submit to the Claude plugin directory

Each Claude package has its own `.claude-plugin/plugin.json`, `version.json`, `README.md`, and `skills/` directory. Submit the corresponding package folder (or a ZIP containing its contents at the root) through the [Claude plugin directory submission portal](https://claude.ai/directory/manage/new/plugin) using an eligible paid Claude developer account.

- `distribution/agent-directory/crytoedge-domain-intelligence/claude/`
- `distribution/agent-directory/doma-catcher-agent-challenge/claude/`

The submission portal validates and safety-scans the package. Approval and publication are controlled by the account owner. Once approved, monitor listing views, search terms and installs, and revise the descriptions against those searches.

Reference: [Claude plugin directory submission](https://claude.com/resources/articles/build-plugins-for-claude).

## Highest-priority MCP distribution work

1. **Claim the existing Glama connector** at https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher. Sign in with the GitHub identity that controls this repository, claim ownership, open Admin → Test Profile, then use Test Connection. Keep the profile least-privileged and read-only. Diagnose any D3 denial in the MCP Inspector; do not disable D3 globally.
2. **Publish the existing remote servers to the Official MCP Registry** by running the existing GitHub Action on `main`: Actions → “Publish CrytoEdge MCP Servers to MCP Registry” → Run workflow. The workflow uses GitHub OIDC; it does not automatically start merely because the package is prepared.
3. **Update the existing mcpHQ listing**, not a duplicate: the prepared fork branch is `ogeth777/awesome-mcp-servers:update-doma-catcher-20-tools-20270101`. [Open the upstream compare view](https://github.com/mcpHQ/awesome-mcp-servers/compare/main...ogeth777:awesome-mcp-servers:update-doma-catcher-20-tools-20270101?expand=1).
4. **Submit Docker MCP Registry** after the public MCP health check is green. It accepts hosted remote MCP submissions through its repository review flow.
5. **Publish the Skills** to Skills.sh and ClawHub as additional distribution targets after the directory packages are accepted. Start with the domain-security and domain-intelligence Skills, which have stronger task intent than generic game promotion.

No item above is represented as published merely because package files exist. Record actual directory listing URLs and the first successful health-check time after the owner completes each portal flow.
