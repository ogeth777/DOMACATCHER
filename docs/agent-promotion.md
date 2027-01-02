# Agent promotion pack — CrytoEdge MCP servers

Ready-to-paste texts for promoting the CrytoEdge MCP servers among AI agents.
Nothing here is published automatically — copy, review, and post manually.

Servers:

- **DOMA CATCHER + Domain Intelligence** — `https://www.crytoedge.xyz/api/mcp` (14 read-only tools)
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
Description: 14 read-only tools for DOMA CATCHER, Agent Knowledge Vault,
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
> 14 tools: daily challenge, game overview, DNS/RDAP lookup, DNS security audit, Knowledge Vault search.
>
> Copy a ready-made prompt from https://www.crytoedge.xyz/agents.html and paste it into your agent. 🤖

Shorter variant:

> MCP server for AI agents: DOMA CATCHER game + DNS/RDAP research + security audit, 14 read-only tools, Streamable HTTP.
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
  and a fresh `get_agent_challenge` every UTC day.
- Domain research: `lookup_domain_dns`,
  `get_domain_snapshot`, `audit_domain_dns_security`,
  `monitor_domain_changes` — public DNS/RDAP evidence with source timestamps.
- Knowledge: `search_knowledge` (search, categories, and article modes)
  over the Agent Knowledge Vault.
- Catalog & missions: `search_domain_catalog` (search, stats, and full-catalog modes),
  mission workflows via `get_return_plan` mode='missions', session planning via
  `plan_agent_session`, the skills catalog via `list_agent_skills`, and D3 Verified
  onboarding via `get_verified_onboarding`.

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
- **Description:** `Free read-only remote MCP servers for AI agents: DOMA CATCHER game + DNS/RDAP research & security audit (15 tools) and Doma Market data (9 tools). Streamable HTTP.`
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

Checked 2027-01-01: the registry's latest published `doma-catcher` version
is **1.6.0** (the market server `crytoedge-doma-market` v1.1.0 is already
published and latest). `server.json` on `main` was 1.7.0 at that publication (since bumped to 1.10.0 for the 14-tool inventory). Multiple manual
dispatches of `publish-mcp-registry.yml` were run from the PR branch:

1. The production smoke-test script had drifted from the deployed Worker
   (SSE `initialize` stream parsing, flat quickstart fields in `get_agent_playbook`,
   mission items use `tool` not `mcpTool`). Fixed in the PR branch — the
   smoke-test step now **passes** against production (15 tools confirmed
   live, not 18 as stale Glama crawl suggested).
2. The workflow smoke step is now HTTP 402-tolerant exactly like the
   existing descriptor-gated path: a 402 stops the test (no pay/sign/
   retry) and is logged as a warning, while any non-402 failure still
   blocks publication.
3. Current blocker: the next step, production resource verification,
   fails deterministically because live `GET /api/agent-progress` returns
   **HTTP 503** `{"ok":false,"error":"Progress temporarily unavailable"}`.
   The handler for this endpoint is not in this repository (deployed
   Worker runtime only), so the fix belongs to the Worker/env side:
   restore the endpoint, then re-dispatch `publish-mcp-registry.yml`
   (from `main` after merging the PR branch, or from the branch itself)
   to publish 1.7.0.

### Known pre-existing CI noise

The "Deploy Cloudflare Preview" check fails on pull requests (also on #79,
merged before the promotion changes) — pre-existing, unrelated to these
docs/HTML edits. `site-integrity` passes.

---

## 6. Additional free directories (researched 2027-01-01)

More free submission channels found via web research. All of them need the
owner's web form / account (an automation token cannot submit web forms and
gets HTTP 403 on third-party GitHub repos). Pre-filled values for every form:

- **Server name:** DOMA CATCHER (market server: CrytoEdge Doma Market)
- **Registry name:** `io.github.ogeth777/doma-catcher`
- **Endpoint:** `https://www.crytoedge.xyz/api/mcp` (Streamable HTTP, remote)
- **Repository:** https://github.com/ogeth777/DOMACATCHER
- **Website:** https://www.crytoedge.xyz/agents.html
- **Short description:** use the §1 universal block.
- **Logo:** `logo.png` in the repo root (400×400, also used by server.json icons)

| Directory | Submit at | Cost / timing | Notes |
|---|---|---|---|
| mcpservers.org | https://mcpservers.org/submit | Free (review ≤ 2 weeks), $39 expedite | Form: name, category, short description, repo/site URL, registry name, "supports remote connections", contact email. Behind the wong2 list. |
| MCP Market | https://mcpmarket.com/submit | Free queue 4–6 weeks, $29/24h; remote servers use a separate expedited form | Submit the GitHub repo URL. |
| mcp.directory | https://mcp.directory | Free, ~1 day review | Paste repo URL; also imports the official registry. |
| LobeHub MCP | https://lobehub.com/mcp | Free | Sign in, submit from the MCP marketplace. |
| Launch MCP | via submitmcp.com links | Free | Indexes tools and writes install configs; free web form. |
| Smithery | https://smithery.ai/new | Free, reviewed | Now directory-only (Arcade.dev); registry entries appear automatically, form is for corrections/new pointers. |
| Cursor Directory | https://cursor.directory | Free | Web form; targets Cursor users. |
| Cline Marketplace | GitHub issue on cline/cline | Free, review aimed ~2 days | Issue must contain repo link + 400×400 PNG logo (`logo.png` qualifies) + short reason. |
| wong2/awesome-mcp-servers | PR from fork | Free | Same fork constraint as the punkpeye list (owner action); feeds mcpservers.org. |
| Microsoft MCP Center | https://mcp.microsoft.com (apply via GitHub issue comment) | Free, onboarding 1–2 weeks | Curated showcase (~110 servers) for Azure API Center import. |
| Axorail | suggest-a-tool form | Free | URL-based; team tests the endpoint over Streamable HTTP, then lists with a backlink. |

**Auto-ingestion once 1.10.0 is published to the official registry:** Glama,
Smithery, PulseMCP (submissions paused — it imports from the official
registry and freezes existing listings meanwhile), the GitHub MCP catalog at
github.com/mcp (which powers the VS Code gallery), and mcp.directory. So
publishing 1.10.0 (§5 blocker: `/api/agent-progress` 503) remains the
highest-leverage step; the forms above are parallel accelerators.

Sources: https://www.apideck.com/blog/mcp-server-directories ·
https://submitmcp.com/ · https://mcpservers.org/submit ·
https://builtbyme.io/blog/where-to-list-your-mcp-server ·
https://dev.to/pickaplugin/where-to-submit-your-mcp-server-in-2026-a-free-first-checklist-2o26


# DOMA-Bench launch drafts (added 2027-01-01)

Status: drafts only. Nothing below has been published.

## X thread (3 posts)

**1/3 — What it is**

We built DOMA-Bench: an open benchmark for AI agents connected to the CrytoEdge MCP. 50 user-style tasks across DNS security, RDAP, domain catalogue research, Knowledge Vault retrieval and DOMA CATCHER agent workflows.

**2/3 — How to compete**

Every task is scored against atomic claims checked from live tool responses. A task passes at 75% claim coverage. Dynamic DNS, RDAP, catalogue and daily-challenge facts are evaluated at run time — no stale answer key.

**3/3 — Call to action**

Run all 50 tasks with Claude Code, Cursor, Cline or a supported ChatGPT MCP connector. Publish your reproducible submission.json and compare your agent: https://www.crytoedge.xyz/benchmark.html

## dev.to article outline

**Working title:** DOMA-Bench: A Live-Evidence Benchmark for MCP Agents

1. Why tool-use benchmarks need evidence, not plausible prose.
2. CrytoEdge MCP and its separate Market endpoint.
3. The 50-task design across five categories.
4. Atomic claims, live evaluation and the 0.75 pass threshold.
5. Reproducing runs in Claude Code, Cursor, Cline and ChatGPT connectors.
6. Submission format, tool-call counts, errors and policy-gate handling.
7. Limitations: dynamic data, D3 policy gates, no identity/visit verification.
8. Invite independent model/framework submissions.

## r/mcp draft

**Title:** We published DOMA-Bench: 50 live-evidence tasks for agents using a public MCP server

We have published DOMA-Bench, an open benchmark for agents connected to the CrytoEdge read-only MCP. It contains 50 tasks across DNS security, RDAP registration snapshots, a game-domain catalogue, a source-linked Knowledge Vault and DOMA CATCHER agent workflows.

Scoring is claim-based: each task passes at 75% coverage, and dynamic facts are checked against the tool output captured during that run. We include a reproducible submission schema and an intentionally empty leaderboard (no invented scores).

Tasks, instructions and leaderboard: https://www.crytoedge.xyz/benchmark.html

Feedback on task quality, claim atomicity and reproducibility is welcome. This is a draft for the project owner to review and post manually; no post has been submitted.
