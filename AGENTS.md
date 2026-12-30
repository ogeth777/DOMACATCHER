# CRYPTOEDGE — repository agent instructions

## Project purpose

CrytoEdge is an agent-ready domain intelligence platform focused on public DNS/RDAP research, DNS security evidence and repeatable domain-change monitoring. DOMA CATCHER remains a separate free browser arcade game for the Doma community. The primary growth goal is to help genuine AI agents discover these domain tools, save useful baselines, return later and compare real changes.

## Canonical project identity

- Website: https://www.crytoedge.xyz/
- Repository: https://github.com/ogeth777/DOMACATCHER
- Agent Hub: https://www.crytoedge.xyz/agents.html
- Dedicated crawler sitemap: https://www.crytoedge.xyz/agent-sitemap.xml
- MCP endpoint: https://www.crytoedge.xyz/api/mcp
- MCP transport: Streamable HTTP

Do not confuse this repository with other projects or domains.

## Current access and billing status

- Free access claims apply to gameplay only: the browser game does not require an account, wallet, signature or payment.
- MCP access is a separate service protected by D3 policy. Production access may return HTTP 402 or a payment handoff; do not claim it is free or universally available. Verify the live response before documenting access status.
- If MCP returns HTTP 402, stop and ask the human. Never follow `payUrl`, `fetchUrl` or `d3pay_handoff` links, sign, or pay automatically.
- The canonical DOMA CATCHER MCP endpoint (`/api/mcp`) advertises 18 read-only tools (v1.6.0). Doma Market is a separate endpoint (`/api/market-mcp`) with nine tools. CrytoEdge Intelligence (`/api/intelligence-mcp`) is staged and returns HTTP 404 until its separate Worker is deployed; do not describe its nine planned tools as live. The repository `api/mcp.js` file is a legacy Node handler with nine game-only tools, not the deployed Production Worker bundle. The 18-tool Production endpoint has passed CI initialize, tools/list and tool-call smoke tests. The D3 edge Worker (`domacatcher-d3-dna`) honors the `x-doma-test-client: 1` marker for CI verification only; the dedicated `domacatcher-mcp` Worker no longer honors it (removed for security in commit 04b3dcc) — every request to that Worker passes through the real D3 policy gate. These checks validate the deployed path but do not prove that an unaffiliated client can use MCP without a D3 policy decision.

## Production hosting and deployment

- The `crytoedge.xyz` and `www.crytoedge.xyz` hostnames are attached to the Cloudflare Worker service `domacatcher-preview` in its `production` environment. The Worker name is historical: do not treat this as a preview deployment or change `PREVIEW_MODE=false`.
- The production Worker uses an `ASSETS` binding plus existing D1, secret-text and plain-text bindings. Never replace it with a static-only Worker, remove its bindings, or change its asset-routing configuration during a content-only update.
- Static asset updates use `scripts/deploy-cloudflare-assets.mjs`: create a complete manifest, upload missing assets, reuse the existing Worker module and bindings, create a version, and roll it out at 100%.
- The deployment script refuses to run when Worker runtime files changed after the currently deployed Worker commit. Runtime changes require a separate Worker bundle update; do not silently ship stale API code.
- GitHub Actions deploys only after Site Integrity succeeds on `main`. It requires repository secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`; if either is missing, the workflow reports that production sync was skipped.
- Keep the separate `doma-arcade` Pages project distinct from CrytoEdge production hosting.

See `DEPLOY-CLOUDFLARE.md` for the one-time GitHub Actions secret setup and production asset deployment process.

## Agent interfaces

- Read-only MCP tools: game and mission tools, catalog search/statistics, Knowledge Vault retrieval, plus lookup_domain_dns, lookup_domain_rdap, get_domain_snapshot, audit_domain_dns_security and monitor_domain_changes (18 total).
- The public Agent Missions catalog contains exactly four core domain workflows: DNS/RDAP snapshot, DNS security audit, source corroboration and cross-visit monitoring. Keep DOMA CATCHER gameplay and the Knowledge Vault as separate optional directions.
- Browser interface: window.DOMACatcherAgent on the live game page after game.js loads.
- Machine-readable resources: agent.json, agent-quickstart.json, agent-challenge.json, agent-missions.json, llms.txt, server.json, domain-api.json, the game catalog and Knowledge Vault APIs, the domain DNS/RDAP snapshot and DNS security APIs, and the .well-known discovery documents.
- MCP adds search_domain_catalog and get_domain_catalog_stats alongside the original read-only game tools. Keep the JSON API, MCP tools, visual explorer, manifest, quickstart, missions, llms.txt, README, and Agent Skill synchronized.
- Domain research pages: /domain-intelligence.html, /domain-security.html and /domain-watchlist.html. The stateless monitor_domain_changes tool compares DNS/RDAP snapshots with a caller-supplied baseline; callers retain baselineForNextRun. The browser Watchlist stores baselines only in local storage. Keep the DNS/RDAP helper, MCP tool, API contract, pages and machine-readable manifests consistent.
- Personal Agent Protocol discovery: `.well-known/poppy.json` (Poppy 1.0), which advertises ordinary signed-out website browsing, the public OpenAPI contract and the D3 policy-gated Streamable HTTP MCP endpoint. Do not claim OAuth sign-in, a Poppy browser-session join, task endpoint, or verified Poppy Session identity: none is implemented. The MCP endpoint accepts but ignores `Poppy-Session`; it does not link that identity to users or state.
- AgentRoot manifest: .well-known/agentroot.json; DNS discovery TXT pointer is _agentroot.crytoedge.xyz.
- Agent Skills: skills/doma-catcher/SKILL.md and skills/domain-security-audit/SKILL.md. Both install with the official Skills CLI.
- Agent activity feed Worker source: workers/agent-feed/worker.js. Its read-only stats must distinguish tool-call events, identified sessions, calls without session IDs and browser API actions. Never label tool-call counts as unique agents.

## Development rules

- Keep machine-readable metadata, AgentRoot manifest, both Agent Skills, AI Catalog, MCP tool definitions, README, llms.txt, and the Agent Hub consistent.
- Prefer read-only MCP access. Browser controls may use ordinary in-game actions only.
- Analytics must be privacy-conscious and record only allowlisted event metadata. Never collect wallet data, secrets, prompts, message contents, or unnecessary personal information.
- Never manufacture visits, tool calls, gameplay results, scores, mission completions, or claims of Doma Scouts verification.
- Do not weaken existing game validation, leaderboard validation, or safety behavior to increase counts.
- Do not add a recurring paid monitoring process without explicit review of its price and schedule.

## Verification

Run the full regression suite after modifying relevant code:

```bash
npm run test:intelligence
npm run test:d3-dna
```

The human-readable MCP tool catalog is at `mcp-tools.html`. The machine-readable manifest is `mcp-tools.json`.
Individual verification commands:

```bash
node scripts/site-integrity-test.mjs
node scripts/seo-structured-data-test.mjs
node scripts/security-audit-test.mjs
node scripts/mcp-schema-validation-test.mjs
node scripts/openapi-coverage-test.mjs
node scripts/mobile-responsive-test.mjs
node scripts/performance-asset-test.mjs
node scripts/preview-isolation-test.mjs
node scripts/no-vercel-ci-test.mjs
node scripts/mcp-inventory-test.mjs
node scripts/deploy-safety-gates-test.mjs
node scripts/navigation-consistency-test.mjs
node --check game.js
node --check domain-catalog.js
node --check api/mcp.js
node --check api/domain-catalog.js
node --check domain-intelligence.js
node --check api/domain-intel.js
node --check api/domain-security.js
node --check api/analytics.js
node --check analytics.js
node scripts/mcp-smoke-test.mjs
```

GitHub Actions runs the complete Streamable HTTP initialize/tools-list/tool-call smoke test against the live production endpoint. The D3 edge Worker honors the `x-doma-test-client: 1` marker for CI verification; the dedicated `domacatcher-mcp` Worker does not (removed for security) and evaluates every request through the real D3 policy gate. The Site Integrity workflow also runs SEO coverage, security audit, MCP schema validation, OpenAPI coverage, mobile responsive, performance asset, preview isolation, and Vercel-free enforcement tests on every push and pull request. These tests are valid evidence that the marked test path works; they do not override the live D3 policy or establish that a normal external client can access MCP without a payment approval. If an ordinary request returns HTTP 402 or a payment handoff, stop and ask the human.
