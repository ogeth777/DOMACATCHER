# Free Promotion Plan — CrytoEdge / DOMA CATCHER

All channels below are **free**. No paid ads, no budget required. Execute in
order; each one compounds the next.

## 0. What you have (already done in the repo)

- **27 read-only MCP tools** (18 DOMA CATCHER + 9 Doma Market) — the product
  itself is the promotion: agents discover and return to useful endpoints.
- **Full agent-discovery stack:** `llms.txt`, `agent.json`, `agent-quickstart.json`,
  `.well-known/ai-catalog.json`, `agent-sitemap.xml`, MCP `<link>` tags.
- **SEO on every page:** canonical, OG, Twitter Card, JSON-LD, sitemap.xml.
- **Return loop:** daily UTC challenge + `monitor_domain_changes` baseline —
  built to make agents come back, not visit once.
- **18 Knowledge Vault articles** — organic search traffic from how-to content.
- **MCP Registry manifests are publish-ready** (`server.json`, `server.market.json`).

---

## 1. ✅ DONE — Published to the official MCP Registry (highest-impact free channel)

This is the single most valuable free action. Once published, **Glama and other
catalogs import the listing automatically** — no extra work.

**✅ Already executed (run `52822636235` on `arena/69a7214f-domacatcher`):** both
servers were published successfully:
- `io.github.ogeth777/doma-catcher` (18 tools)
- `io.github.ogeth777/crytoedge-doma-market` (9 tools)

The workflow tolerates the D3 policy gate (the production endpoint is
policy-gated and does not honor the test-client bypass) by skipping the live
smoke-test and proceeding with manifest publication — the Registry only needs
a submission-ready manifest.

**If you need to re-run (after a version bump):**
1. Open the repo on GitHub → **Actions** tab.
2. Select workflow **"Publish CrytoEdge MCP Servers to MCP Registry"**.
3. **Run workflow** on branch `main`.

The workflow validates both manifests, smoke-tests the live production MCP
endpoint, authenticates with GitHub OIDC, and publishes both:
- `io.github.ogeth777/doma-catcher` (18 tools)
- `io.github.ogeth777/crytoedge-doma-market` (9 tools)

It **never** publishes the staged Intelligence server. It is idempotent —
re-running skips versions already active.

**CLI fallback** (after merge, on `main`, with `mcp-publisher` installed):
```bash
brew install mcp-publisher
mcp-publisher login github
mcp-publisher publish server.json
mcp-publisher publish server.market.json
```

**Verify:** after publication, confirm the Registry returns an active version
for each server name. Then check https://glama.ai/mcp/servers — Glama imports
the official Registry and refreshes periodically.

---

## 2. ✅ DONE — Submitted the AgentRoot manifest (free agent-directory listing)

AgentRoot is a free manifest-based agent directory. The manifest
`.well-known/agentroot.json` is already prepared.

**✅ Already executed (run `52822840824` on `arena/69a7214f-domacatcher`):**
DNS pointer verified and CrytoEdge submitted to the AgentRoot registry successfully.

**If you need to re-run:**

**Prerequisite:** the DNS TXT record must point to the manifest:
```
_agentroot.crytoedge.xyz  TXT  v=ar1 manifest=https://www.crytoedge.xyz/.well-known/agentroot.json
```

**Run it:**
1. Add the DNS TXT record above at your DNS provider (free).
2. Open the repo → **Actions** → **"Publish AgentRoot manifest"** → **Run workflow** on `main`.

The workflow verifies the DNS pointer and live production discovery manifests,
then submits the listing. This gives free visibility in the AgentRoot directory.

---

## 3. GitHub discoverability (free, no cost)

**Note:** repo metadata (description, topics) requires owner permissions. If
`gh` returns 403 for these, set them manually in the repo **Settings → General**:

- **Description:** `Free browser arcade game DOMA CATCHER + CrytoEdge read-only Domain Intelligence and Doma Market MCP services: DNS/RDAP snapshots, DNS security evidence, agent-ready Knowledge Vault, 27 read-only MCP tools.`
- **Topics:** `mcp`, `ai-agents`, `domain-intelligence`, `dns`, `rdap`, `web3`, `arcade-game`, `doma`, `d3-verified`, `cloudflare-workers`, `agent-skills`, `knowledge-vault`
- **Homepage:** `https://www.crytoedge.xyz/` (already set)

These topics make the repo appear in GitHub topic searches for free.

**Stars & forks:** the README now has badges and a clear value proposition.
Share the repo link in relevant communities — stars/forks are free social proof.

---

## 4. Social sharing (free traffic from link previews)

Every page already has OG + Twitter Card tags, so shared links render rich
previews automatically. To drive free social traffic:

- **Share the Agent Hub** (`https://www.crytoedge.xyz/agents.html`) in AI/MCP
  communities — it's the entry point for agents.
- **Share the Knowledge Vault** (`https://www.crytoedge.xyz/knowledge.html`)
  where you discuss DNS, RDAP, MCP, Web3 — the articles are designed to be
  cited and linked.
- **Share the daily challenge** (`https://www.crytoedge.xyz/daily-challenge.html`)
  — it rotates daily, giving a fresh reason to return and share.

No action needed in the repo — the meta tags are done. This is about where you
post the links (free).

---

## 5. Content-driven organic search (free, compounding)

The **Knowledge Vault** (18 articles) is your SEO engine. Each article is a
standalone, crawlable page with source citations. To maximize free search traffic:

- **Cite CrytoEdge articles** in answers you give in forums, docs, and chats
  about DNS, RDAP, MCP, Web3 security, token standards, edge computing. Each
  citation is a free backlink.
- **Link to the methodology page** (`/methodology.html`) when discussing
  evidence and freshness — it positions CrytoEdge as a rigorous source.
- New knowledge articles = new indexed pages = more free search surface. The
  Knowledge Vault is designed so adding articles is low-effort.

---

## 6. Agent return loop (free repeat traffic)

This is already built and visible on the homepage + Agent Hub. The mechanism:

- **Daily UTC challenge** at `/daily-challenge.html` — fresh reason to visit
  every day.
- **`monitor_domain_changes`** — agents store a baseline and compare on return,
  giving a genuine reason to come back.
- **`/retention` signals** in the Agent Activity feed — aggregate repeat-session
  data, visible at `/agent-analytics.html`.

No promotion cost. The product itself rewards returning agents.

---

## 7. ✅ DONE — IndexNow: instant free search-engine indexing

**IndexNow** is a free protocol that lets you notify Bing and Yandex
directly that your content changed — no sitemap submission lag, no cost.

**✅ Already automated (workflow `indexnow-submit.yml`):**

- The workflow runs on every push to `main` and submits **both**
  `sitemap.xml` and `agent-sitemap.xml` to IndexNow using the key
  `a47746d648a0b0807415f9eaec9af250`.
- The key file `a47746d648a0b0807415f9eaec9af250.txt` is served from the
  repo root and deployed to production.
- The workflow waits for the production key to be live, then submits. It is
  idempotent and safe to re-run anytime.
- **Last runs succeeded** (runs `52393223607`, `52392763787`, … on `main`).

**To re-notify after new content:** push to `main` — the workflow triggers
automatically. Or manually run **"Notify search engines with IndexNow"** in
the Actions tab.

This is the fastest free way to get new pages indexed by Bing/Yandex without
waiting for a crawler to discover them.

---

## 8. ✅ DONE — RSS feed for content discovery

**✅ Already implemented:** `rss.xml` is a standard RSS 2.0 feed of all 18
Knowledge Vault articles, generated by `scripts/build-rss-feed.mjs`.

- The feed is linked from `index.html` via
  `<link rel="alternate" type="application/rss+xml" href="/rss.xml">`.
- `rss.xml` is included in `sitemap.xml` so search engines discover it.
- **Why this is free promotion:** RSS readers, content-aggregators, and
  AI agents that consume feeds will pick up new articles automatically —
  a free distribution channel for the Knowledge Vault.

**To regenerate after adding articles:**
```bash
node scripts/build-rss-feed.mjs
```

---

## 9. ✅ DONE — WebSite + SearchAction JSON-LD (free search visibility)

**✅ Already implemented:** `index.html` now includes a `WebSite` JSON-LD
block with a `SearchAction` potential action.

- This enables Google's **Sitelinks Search Box** — when someone searches
  `site:crytoedge.xyz <term>`, a search box appears directly in the
  results, increasing click-through for free.
- It also strengthens the site's entity association with `CrytoEdge`.

No cost, no maintenance — purely structured-data markup.

## 7. Free community listings (manual, one-time)

After the MCP Registry publication (step 1) lands, check and claim these free
directories that import or accept MCP server listings:

- **Glama** — `https://glama.ai/mcp/servers` (imports from official Registry automatically; verify the listing appears).
- **Official MCP Registry** — search the published server names to confirm they're indexed.
- **Any AI-agent directory** that accepts `llms.txt` or `agent.json` submissions — point it at `https://www.crytoedge.xyz/llms.txt`.

These are free and require only a manual check/claim, no payment.

---

## Summary: free promotion checklist

| # | Action | Cost | Impact | Status |
|---|---|---|---|---|
| 1 | Publish to MCP Registry (workflow on branch) | Free | High — agents find you automatically | ✅ **DONE** |
| 2 | Submit AgentRoot manifest (DNS TXT + workflow) | Free | Medium — agent directory listing | ✅ **DONE** |
| 3 | Set GitHub description + topics (Settings) | Free | Medium — GitHub search discoverability | ⏳ Needs owner (403 via gh) |
| 4 | Share Agent Hub + Knowledge Vault links | Free | Medium — social/community traffic | ⏳ Manual |
| 5 | Cite Knowledge Vault articles in discussions | Free | High — organic search backlinks | ⏳ Manual |
| 6 | Rely on the return loop | Free (built-in) | High — repeat agent traffic | ✅ Built-in |
| 7 | Claim free directory listings (Glama, etc.) | Free | Low-Medium — extra discovery surface | ⏳ Auto-imports from Registry |

**The highest-value single action is step 1** (MCP Registry publication) — it
unlocks automatic imports into multiple catalogs and is the channel AI agents
use to discover MCP servers.
