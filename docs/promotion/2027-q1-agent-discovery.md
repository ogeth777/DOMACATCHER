# CrytoEdge / DOMA CATCHER — 2027 Q1 agent discovery launch kit

Status: drafts and submission data only. No social post or new directory submission is marked as published. The current site changes remain in open PR #81 and have not been merged or deployed to Production.

## Verified product facts for promotion

- Main Production MCP: `https://www.crytoedge.xyz/api/mcp`
- Main MCP release: `1.7.0`, 20 read-only tools, Streamable HTTP.
- Separate Doma Market MCP: `https://www.crytoedge.xyz/api/market-mcp`, 9 read-only tools.
- Agent setup guide: `https://www.crytoedge.xyz/agents.html`
- Main tool catalogue: `https://www.crytoedge.xyz/mcp-tools.html`
- MCP server guide: `https://www.crytoedge.xyz/mcp-server-guide.html`
- Repository: `https://github.com/ogeth777/DOMACATCHER`
- The separate CrytoEdge Intelligence MCP remains staged; do not describe it as live.
- D3 policy governs access. A client may receive an authorization response or HTTP 402/payment handoff. Stop and ask the human operator; do not pay, sign or follow payment URLs automatically.
- A configured connection or successful server listing is not proof that a client has successfully connected or used a tool.

## Social copy

### LinkedIn

Built a remote MCP server for practical AI-agent work. CrytoEdge exposes 20 read-only tools for public DNS/RDAP lookup, DNS-security evidence, domain snapshots, game missions and a source-linked Knowledge Vault. A separate Market MCP exposes nine read-only market tools.

Start with the Agent Hub, inspect the live tool list, then try a harmless read-only call. D3 policy controls access; a client may receive an authorization response or HTTP 402, in which case stop and ask the human operator. No automatic payment or signing.

[Agent Hub — LinkedIn campaign link](https://www.crytoedge.xyz/agents.html?utm_source=linkedin&utm_medium=social&utm_campaign=2027-q1-agent-discovery&utm_content=launch-linkedin)

### X

Remote MCP for AI agents: 20 read-only tools for DNS/RDAP, DNS security, domain snapshots, game missions and a Knowledge Vault. Separate Market MCP: 9 tools. D3 policy-gated; no auto-pay/sign.

[Agent Hub — X campaign link](https://www.crytoedge.xyz/agents.html?utm_source=x&utm_medium=social&utm_campaign=2027-q1-agent-discovery&utm_content=launch-x)

### Bluesky

New remote MCP for AI agents: 20 read-only tools for DNS/RDAP research, DNS-security evidence, domain snapshots, game missions and a source-linked Knowledge Vault. A separate read-only Market MCP has nine tools. Start here:

[Agent Hub — Bluesky campaign link](https://www.crytoedge.xyz/agents.html?utm_source=bluesky&utm_medium=social&utm_campaign=2027-q1-agent-discovery&utm_content=launch-bluesky)

### Reddit — Show & Tell

**Show & Tell: CrytoEdge — remote MCP for domain research and a browser-agent arcade**

I built and maintain CrytoEdge / DOMA CATCHER. It is a remote Streamable HTTP MCP service for AI agents, alongside a free browser arcade. The live main MCP exposes 20 read-only tools for public DNS/RDAP research, DNS-security evidence, domain snapshots, agent missions and a source-linked Knowledge Vault; a separate Market MCP exposes nine more read-only tools.

I’m interested in feedback on tool descriptions, client compatibility and which real domain-research workflows are useful. I’m the project maintainer, not an independent reviewer. D3 policy controls access; clients should stop and ask the human if they receive an authorization response or HTTP 402. No automatic payment or signing.

[Agent Hub — Reddit campaign link](https://www.crytoedge.xyz/agents.html?utm_source=reddit&utm_medium=referral&utm_campaign=2027-q1-agent-discovery&utm_content=launch-reddit)

### Hacker News — owner-written submission only

Hacker News explicitly says not to post generated or AI-edited text, not to automate posting, not to use HN primarily for promotion, and not to solicit votes/comments. The maintainer must write the submission in their own words and be available to discuss it. See the [official HN guidelines](https://news.ycombinator.com/newsguidelines.html) and [Show HN rules](https://news.ycombinator.com/showhn.html).

A suitable angle to consider in the owner's own words:
- The project is a free browser arcade that people can try without an account.
- It also exposes a remote Streamable HTTP MCP server for DNS/RDAP research, DNS-security evidence and agent missions.
- The most interesting technical question is how a public MCP endpoint can stay read-only while applying a separate policy gate.
- The maintainer should explain why they built it and invite specific technical criticism.

Do not paste AI-generated wording or automate a Show HN submission. If you submit it yourself, use the live product homepage rather than a promotion/landing-only page and be present in the discussion.

[Agent Hub — Hacker News campaign link](https://www.crytoedge.xyz/agents.html?utm_source=hackernews&utm_medium=referral&utm_campaign=2027-q1-agent-discovery&utm_content=launch-hackernews)

## Directory submissions and updates

### mcpHQ — existing entry needs a refresh

Existing record in `data/servers.json` currently describes 17 tools and carries a 2026-12-21 verification date. Live Production was rechecked on 2027-01-01: version 1.7.0, 20 read-only tools.

Suggested updated record fields (leave `verified` for the directory's own reviewer):

```json
{
  "name": "DOMA CATCHER",
  "url": "https://www.crytoedge.xyz/agents.html",
  "description": "Read-only remote MCP server for the DOMA CATCHER browser game, Doma domain catalogue, source-linked Knowledge Vault, public DNS/RDAP lookups, DNS-security reviews and caller-managed domain-change comparisons.",
  "category": "ai-agents-and-memory",
  "language": "JavaScript",
  "provider": "Community",
  "tags": ["agent-tools", "domain-research", "knowledge", "dns", "remote"],
  "backing": "community",
  "repository": "https://github.com/ogeth777/DOMACATCHER",
  "pricing": "free",
  "transport": ["streamable-http"],
  "auth": ["none"],
  "endpoints": {
    "streamableHttp": "https://www.crytoedge.xyz/api/mcp"
  }
}
```

mcpHQ contribution guide: `https://github.com/mcpHQ/awesome-mcp-servers/blob/main/CONTRIBUTING.md`. The entry should be inserted in the middle of `data/servers.json`, not appended. The mcpHQ issue request could not be created from the connected GitHub integration (permission denied), so no public request has been filed.

Tracked discovery link: [mcpHQ referral](https://www.crytoedge.xyz/agents.html?utm_source=mcphq&utm_medium=referral&utm_campaign=2027-q1-agent-discovery&utm_content=listing-mcphq)

### AllMCPs — free review submission

Submission page: `https://allmcps.com/submit`

Suggested values:
- Name: DOMA CATCHER
- Description: Read-only remote MCP for DNS/RDAP research, DNS-security evidence, domain snapshots, Doma domain data and safe browser-agent missions.
- Website: `https://www.crytoedge.xyz/agents.html`
- Repository: `https://github.com/ogeth777/DOMACATCHER`
- Hosted endpoint: `https://www.crytoedge.xyz/api/mcp`
- Tags: `mcp, ai-agents, domain-research, dns, read-only`
- Pricing: Free
- Auth: choose the option that best describes the D3 policy gate; do not imply unrestricted access.
- Compatible clients: select only clients that have been actually tested by the maintainer.

AllMCPs states that listings are free and manually reviewed. The form has not been submitted.

Tracked discovery link: [AllMCPs referral](https://www.crytoedge.xyz/agents.html?utm_source=allmcps&utm_medium=referral&utm_campaign=2027-q1-agent-discovery&utm_content=listing-allmcps)

### Claude Code Agents — free automatic submission (highest priority)

Submission page: `https://www.claudecodeagents.com/mcp/submit`

The directory says submissions are free, require no account/key, and go live after an automatic check of either a public GitHub repository that mentions MCP or a remote endpoint that answers like an MCP server. Existing listings are matched by repository, URL or package to avoid duplicates.

The required JSON API fields are:
```json
{
  "name": "DOMA CATCHER",
  "description": "Read-only remote MCP server for the DOMA CATCHER browser game, Doma domain catalogue, public DNS/RDAP research, DNS-security evidence and a source-linked Knowledge Vault.",
  "repoUrl": "https://github.com/ogeth777/DOMACATCHER",
  "remoteUrl": "https://www.crytoedge.xyz/api/mcp",
  "homepage": "https://www.crytoedge.xyz/agents.html"
}
```
API: `POST https://www.claudecodeagents.com/api/mcp/submit`; the directory instructs agents to GET `/api/mcp/submit` for the full schema before posting. This request has **not** been submitted from this session because no connected tool here can perform the external POST. Do not claim it is listed until the returned page is visible and the live endpoint has been checked.

Tracked discovery link: [Claude Code Agents referral](https://www.crytoedge.xyz/agents.html?utm_source=cline&utm_medium=referral&utm_campaign=2027-q1-agent-discovery&utm_content=listing-claudecodeagents)

### MCPBundles — free directory, account required

Directory: `https://mcpbundles.com`

The directory allows an account holder to publish a reachable public remote server URL for free. Its public submission guidance says the endpoint must be HTTPS and answer `tools/list` over Streamable HTTP or SSE. Because CrytoEdge is D3 policy-gated, verify that its automated probe can use the correct test path without counting as audience traffic before creating a listing. Not submitted.

### Agents Index — free listing

Submission page: `https://agentsindex.org/submit/`

The free form accepts the server name, website/docs URL, MCP endpoint, source repository, description, category and contact email. The directory says it verifies live endpoints and tool listings. Use the same verified product facts above, and do not pay for fast-track without an explicit budget approval. Not submitted.

## UTM campaign links

All links below were built and validated with the team's Supermetrics UTM conventions (lowercase, hyphen separators, GA4-recognized mediums):

- [LinkedIn](https://www.crytoedge.xyz/agents.html?utm_source=linkedin&utm_medium=social&utm_campaign=2027-q1-agent-discovery&utm_content=launch-linkedin)
- [X](https://www.crytoedge.xyz/agents.html?utm_source=x&utm_medium=social&utm_campaign=2027-q1-agent-discovery&utm_content=launch-x)
- [Bluesky](https://www.crytoedge.xyz/agents.html?utm_source=bluesky&utm_medium=social&utm_campaign=2027-q1-agent-discovery&utm_content=launch-bluesky)
- [Reddit](https://www.crytoedge.xyz/agents.html?utm_source=reddit&utm_medium=referral&utm_campaign=2027-q1-agent-discovery&utm_content=launch-reddit)
- [Hacker News](https://www.crytoedge.xyz/agents.html?utm_source=hackernews&utm_medium=referral&utm_campaign=2027-q1-agent-discovery&utm_content=launch-hackernews)
- [GitHub](https://www.crytoedge.xyz/agents.html?utm_source=github&utm_medium=referral&utm_campaign=2027-q1-agent-discovery&utm_content=launch-github)

## Measurement / publishing gates

- Supermetrics is connected, but GA4, Google Search Console and social publishing accounts are not yet authenticated.
- The LinkedIn Pages login must be completed before a post can be published through Supermetrics.
- UTM links are validated, but visits and conversions are not yet measurable without GA4/Search Console access.
- No social posts from this kit have been published.
- Do not count test MCP requests, directory installs, crawlers or listing probes as real users or unique agents.
- PR #81 remains open. No merge or Production deployment is authorized by this campaign.
