# D3 Verified analytics setup

The Agent Analytics page reads the site's verified-request count from D3's organization Usage API. The existing `DNA_API_KEY` used by the D3 edge adapter is a site-traffic key and is not sufficient to read organization usage. Do not reuse it or broaden its permissions.

## Create a separate read-only D3 key

1. Sign in to the [D3 dashboard](https://dashboard.d3.com).
2. Open **API keys** and choose **Create key**.
3. Choose **Custom access** so the key gets only the permissions listed below.
4. Grant **Usage: Read**. This is the permission D3 documents for `GET /usage` and `GET /requests`.
5. Grant **Agents: Read** (optional but recommended). This is required for the `/d3-agents` endpoint, which queries `GET /v1/agents` to enumerate the distinct agents observed for the host with their trust classification (Verified / Name only / Unverified). Without this permission, `/d3-agents` reports `available: false` with a D3 HTTP 400 reason — the endpoint itself stays healthy and never fabricates a count.
6. Set **Site traffic: No access** for this reporting-only key.
7. Leave DNS, Rules, Sites, Earnings, and Activity permissions disabled.
7. Name it `CrytoEdge verified analytics (read-only)`, create it, and copy the key once.

Official references:
- [D3 API authentication and key permissions](https://ai.d3.com/docs/api/authentication)
- [D3 usage endpoint](https://ai.d3.com/docs/api/usage)
- [D3 requests endpoint](https://ai.d3.com/docs/api/requests)

## Store it in Cloudflare

Add the key as a Worker secret on the existing Agent Activity Feed Worker:

- Worker: `domacatcher-agent-feed`
- Secret name: `D3_REPORTING_API_KEY`
- Value: the newly created D3 Reporting key

Using Wrangler:

```bash
npx wrangler secret put D3_REPORTING_API_KEY --name domacatcher-agent-feed
```

Do not replace or edit `DNA_API_KEY` on `domacatcher-d3-dna`. They serve different purposes.

## What the public analytics endpoints expose

`GET https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev/d3-verified?days=30`

The Worker calls D3 `GET /v1/usage` with `host=www.crytoedge.xyz` and `window=24h|7d|30d` for the aggregated verified-request total. It also calls `/usage?by=time` for the daily breakdown and `/requests?trust=verified&limit=1` for the latest verified-request timestamp. Results are cached in memory for 60 seconds per window to stay within D3 rate limits.

It returns aggregate request counts, daily counts, the latest verified-request timestamp and the time window used. It does **not** expose individual request records, paths, IP addresses, agent labels, or the reporting key. If the secret is not configured, the endpoint reports `available: false`; it never fabricates a zero.

`GET https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev/d3-agents?days=30`

The Worker calls D3 `GET /v1/agents` with `host=www.crytoedge.xyz` and `window=24h|7d|30d`. This is the authoritative source for which distinct agents were observed for the host and each one's best-known trust classification (Verified / Name only / Unverified). It returns the per-agent label, trust tier, request counts and last-seen timestamp, plus aggregate counts. It does **not** expose IP addresses, request paths or request records. If the reporting key lacks **Agents: Read**, the endpoint reports `available: false` with the D3 reason; it never fabricates agent data.

`GET https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev/d3-readiness`

A local configuration check (no D3 API call). Reports whether the D3 Reporting API key is configured and documents the D3 verification model: a request is Verified only with a valid Web Bot Auth (RFC 9421) signature, an ERC-8004 wallet signature, or an operator-published IP range accepted by D3. A User-Agent name alone is not proof.

This is a count of Verified HTTP requests, not unique agents. `agents` from the D3 Usage API is a separate usage count, not a verified-only agent count. D3 remains the source of truth for request identity and trust classification. The Agent Activity feed's MCP sessions, client IDs, browser actions and page views remain separate metrics.
