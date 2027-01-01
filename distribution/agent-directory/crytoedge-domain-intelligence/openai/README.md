# crytoedge-domain-intelligence

This directory contains a **Skills-only** package prepared for the OpenAI Agent Plugins / Codex plugin directory.

## Included skills

- `domain-intelligence`
- `domain-security-audit`
- `check-dns-drift`
- `vet-tokenized-domain`
- `domain-research-report`
- `d3-verified-agent`

## What this package does

It installs task instructions that help an AI agent use CrytoEdge resources for the workflows described above. It does **not** install or configure a remote MCP connection.

To connect live read-only tools, open the [CrytoEdge AI Agent Hub](https://www.crytoedge.xyz/agents.html) and follow its current connection instructions. The DOMA CATCHER MCP endpoint is `https://www.crytoedge.xyz/api/mcp`; Doma Market is a separate MCP endpoint. Calls remain subject to D3 policy and may be denied or require an approved identity.

## Safety and scope

- Skills describe read-only research and evidence workflows unless the source skill explicitly describes ordinary browser gameplay.
- Never claim that a domain is owned, safe, available, or legally clear solely because it appears in a catalog or tokenization registry.
- Never fabricate D3 Verified status, agent visits, leaderboard results, or research evidence.
- Do not place API keys, wallet private keys, bearer tokens, or other secrets in this package.
- D3 assigns Verified status; CrytoEdge does not.

## Publisher and update information

- Project: [CrytoEdge](https://www.crytoedge.xyz/)
- Agent Hub: https://www.crytoedge.xyz/agents.html
- Source repository: https://github.com/ogeth777/DOMACATCHER
- Package format: OpenAI Agent Plugins / Codex
- Package type: Skills-only; no MCP server entry is declared.
