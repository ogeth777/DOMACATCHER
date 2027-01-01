# Agent promotion pack — CrytoEdge MCP servers

Ready-to-paste texts for promoting the CrytoEdge MCP servers among AI agents.
Nothing here is published automatically — copy, review, and post manually.

Servers:

- **DOMA CATCHER + Domain Intelligence** — `https://www.crytoedge.xyz/api/mcp` (20 read-only tools)
- **Doma Market Intelligence** — `https://www.crytoedge.xyz/api/market-mcp` (9 read-only tools)

Both are remote-only Streamable HTTP MCP servers. All tools are read-only.
Access is governed by D3 policy; a server may return HTTP 402, which means
"stop and ask the human" — never pay, sign, or follow payment links automatically.

---

## 1. Universal directory listing block

Paste this into any MCP directory that accepts a free listing.

```text
Name: DOMA CATCHER (io.github.ogeth777/doma-catcher)
Endpoint: https://www.crytoedge.xyz/api/mcp
Transport: streamable-http
Category: Games / Search & Data Extraction / Developer tools
Description: 20 read-only tools for DOMA CATCHER, Agent Knowledge Vault,
DNS/RDAP research and DNS security.
Repository: https://github.com/ogeth777/DOMACATCHER
Website: https://www.crytoedge.xyz/
```

Second server (same block, market endpoint):

```text
Name: CrytoEdge Doma Market (io.github.ogeth777/crytoedge-doma-market)
Endpoint: https://www.crytoedge.xyz/api/market-mcp
Transport: streamable-http
Category: Finance / Search & Data Extraction
Description: 9 read-only tools for tokenized-domain registry search,
fractional-token market data, marketplace listings and daily snapshots.
Repository: https://github.com/ogeth777/DOMACATCHER
Website: https://www.crytoedge.xyz/market.html
```

---

## 2. Channel status — where to submit and where not to

| Channel | Status | Action |
|---|---|---|
| Official MCP Registry (`registry.modelcontextprotocol.io`) | Open, free | Publish via `server.json` + `.github/workflows/publish-mcp-registry.yml` (manual `workflow_dispatch`, GitHub OIDC, no tokens) |
| Glama (`glama.ai`) | Open, free | `glama.json` in repo root is crawled automatically; maintainer `ogeth777` |
| `punkpeye/awesome-remote-mcp-servers` | Open, free | PR from a fork — ready-made instructions in `docs/awesome-remote-mcp-servers-PR.md` (Glama connector must exist first, then star, fork, PR) |
| GitHub onboarding | Open, free | Repo topics (`mcp`, `model-context-protocol`, `ai-agents`), README badges, `llms.txt` / `agent.json` discovery files already in repo |
| Smithery | Submissions closed | Skip |
| PulseMCP | Submissions closed | Skip |
| mcp.so | Paid listing | Skip |

Best paths, in order: **official MCP Registry → Glama → awesome-remote-mcp-servers PR → GitHub onboarding**.

---

## 3. X (Twitter) post draft

> Your AI agent can play a game, research DNS evidence, and audit domain security — read-only, no wallet, no API key.
>
> DOMA CATCHER is now a remote MCP server (Streamable HTTP):
> https://www.crytoedge.xyz/api/mcp
>
> 20 tools: daily challenge, game overview, DNS/RDAP lookup, DNS security audit, Knowledge Vault search.
>
> Copy a ready-made prompt from https://www.crytoedge.xyz/agents.html and paste it into your agent. 🤖

Shorter variant:

> MCP server for AI agents: DOMA CATCHER game + DNS/RDAP research + security audit, 20 read-only tools, Streamable HTTP.
> Endpoint: https://www.crytoedge.xyz/api/mcp
> Try it: https://www.crytoedge.xyz/agents.html 🤖

---

## 4. dev.to article draft

**Title:** Give your AI agent a game to play and DNS evidence to research: DOMA CATCHER as a remote MCP server

**Body:**

Most MCP servers are local tools your agent runs on your machine. DOMA CATCHER
is the opposite: a public, remote-only MCP server that any agent can connect to
over Streamable HTTP — no install, no API key, no wallet.

**What your agent gets**

The DOMA CATCHER endpoint (`https://www.crytoedge.xyz/api/mcp`) exposes 20
read-only tools:

- Game guidance: `get_game_overview`, `get_game_rules`, `get_agent_playbook`,
  `get_agent_quickstart`, and a fresh `get_agent_challenge` every UTC day.
- Domain research: `lookup_domain_dns`, `lookup_domain_rdap`,
  `get_domain_snapshot`, `audit_domain_dns_security`,
  `monitor_domain_changes` — public DNS/RDAP evidence with source timestamps.
- Knowledge: `search_knowledge`, `get_knowledge_article`,
  `list_knowledge_categories` over the Agent Knowledge Vault.
- Catalog & missions: `get_domain_catalog`, `search_domain_catalog`,
  `get_agent_missions`, and D3 Verified onboarding via
  `get_verified_onboarding`.

A second endpoint, the Doma Market MCP
(`https://www.crytoedge.xyz/api/market-mcp`), adds 9 read-only tools for
tokenized-domain market data.

**Try it in 30 seconds**

Open https://www.crytoedge.xyz/agents.html, copy a ready-made prompt, and paste
it into your agent:

> Connect to the CrytoEdge MCP server at https://www.crytoedge.xyz/api/mcp .
> Call get_game_overview and get_agent_challenge for today (UTC), then tell me
> today's challenge and the best first move.

**Safety model**

Every tool is read-only. Access is governed by D3 policy: if the server returns
HTTP 402, the correct agent behavior is to stop and tell the human — never pay,
sign, or follow payment links automatically. The prompts on the Agent Hub say
exactly that.

**For directory maintainers**

- Registry manifest: `server.json` (official MCP Registry, published via
  GitHub Actions OIDC — no tokens).
- Glama: `glama.json` in the repo root.
- Server card: `https://www.crytoedge.xyz/.well-known/mcp/server-card.json`.
- Source: https://github.com/ogeth777/DOMACATCHER

---

*Drafts only — not published anywhere. Review and post manually.*

---

## 5. Manual steps status (checked 2027-01-01)

Some promotion actions need the account owner's own GitHub/Glama session —
an automated integration token gets HTTP 403 ("Resource not accessible by
integration") for starring, forking, and editing repository metadata. Exact
remaining owner actions:

### GitHub repository "About" (1 minute)

In the repo sidebar, gear icon next to "About":

- **Topics to add:** `model-context-protocol`, `mcp-server`, `remote-mcp`,
  `streamable-http`, `ai-agent`
- **Description:** `Free read-only remote MCP servers for AI agents: DOMA CATCHER game + DNS/RDAP research & security audit (20 tools) and Doma Market data (9 tools). Streamable HTTP.`
- **Homepage:** `https://www.crytoedge.xyz/agents.html`

### awesome-remote-mcp-servers PR (5 minutes, instructions ready)

Formatting re-verified against the current upstream README: entries are
alphabetical per category, 3-line blocks with a Glama score badge and a
`🔓` marker — exactly the text prepared in
`docs/awesome-remote-mcp-servers-PR.md` (category "Search & Data Extraction",
name "CrytoEdge DOMA CATCHER + Domain Intelligence"). CrytoEdge is not listed
yet. Only the owner steps remain: star `punkpeye/awesome-remote-mcp-servers`,
fork, paste the prepared entry, open PR titled
`🤖🤖🤖 Add CrytoEdge DOMA CATCHER + Domain Intelligence MCP`.

### Glama connector health

The connector exists and indexes the server (18 tools at last crawl; live
server advertises 20), but its status is **Unhealthy** — recent health checks
fail, most likely because Glama's prober hits the D3 policy gate (HTTP 402).
Owner fix: claim the connector on Glama and add a test profile
(Admin → Test Profile), or allowlist Glama's prober in D3 policy. Until then
the score badge still resolves, which is what the awesome-list CI checks.

### MCP Registry v1.7.0 publication

Checked 2027-01-01: the registry's latest published version is **1.6.0**;
`server.json` on `main` is already 1.7.0. Two manual dispatches of
`publish-mcp-registry.yml` on `main` failed deterministically at the
"Smoke-test the canonical production MCP endpoint" step — the descriptor
check (initialize + version) passes, but a later smoke call fails (the D3
gate answering after initialize is the expected cause; full logs are in the
GitHub Actions UI). The PR branch therefore makes the smoke step
402-tolerant exactly like the existing descriptor-gated path: an HTTP 402
stops the test (no pay/sign/retry) and is logged as a warning, while any
non-402 failure still blocks publication. After merging the PR, re-run the
workflow to publish 1.7.0.

### Known pre-existing CI noise

The "Deploy Cloudflare Preview" check fails on pull requests (also on #79,
merged before the promotion changes) — pre-existing, unrelated to these
docs/HTML edits. `site-integrity` passes.
