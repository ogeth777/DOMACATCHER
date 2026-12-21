# DOMA CATCHER on Cloudflare Workers

This branch contains the Cloudflare Worker runtime for the DOMA CATCHER site.

## Deploy

- Worker: `domacatcher-preview`
- Entrypoint: `cloudflare/worker.js`
- Static assets: repository root, excluding files in `.assetsignore`
- D1 binding: `DB` → `domacatcher-leaderboard`
- Preview URL: `https://domacatcher-preview.aleksandrovich-nft.workers.dev`

Cloudflare Workers Builds watches the `cloudflare-migration` branch and automatically runs `npx wrangler deploy` after each push.

## D3 DNA

The Worker is wrapped with the current `@d3-inc/d3-dna-cloudflare-adapter` package and uses its `withD3Edge` export.

DNA remains disabled and transparent until an organization API key is configured. To enable observation:

1. Set your D3 organization API key as a Cloudflare Worker secret named `DNA_API_KEY`.
2. Keep `DNA_FAIL_MODE="open"` for the initial observation rollout.
3. Redeploy and verify that requests appear in the D3 DNA dashboard.

The adapter uses D3's default decision endpoint unless you explicitly set `DNA_ENDPOINT`. Legacy `POLICY_*` variable names remain supported by the adapter, but the current `DNA_*` names are preferred.

Do not put the key in Git, `wrangler.jsonc`, build variables or chat. Do not enable blocking until real traffic has been reviewed.

## Preview safeguards

- `PREVIEW_MODE=true` prevents the preview Worker from writing MCP activity or analytics to the shared D1 database.
- The preview leaderboard route allows read-only requests. The game uses this local route on the preview hostname, so it cannot submit a score to the production leaderboard.
- The D1 binding remains attached for compatibility, but preview code must not write to it.
- `redact_query_string=true` removes URL query values from persisted Worker request logs.
- Static assets receive `noindex`, `nosniff`, referrer, clickjacking, and permissions-policy headers.

The main domain is not attached to this preview Worker.
