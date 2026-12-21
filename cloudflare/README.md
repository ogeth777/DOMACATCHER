# DOMA CATCHER on Cloudflare Workers

This branch contains the Cloudflare Worker runtime for the DOMA CATCHER site.

## Deploy

- Worker: `domacatcher-preview`
- Entrypoint: `cloudflare/worker.js`
- Static assets: repository root, excluding files in `.assetsignore`
- D1 binding: none (the preview Worker is intentionally unbound)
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

- The preview Worker uses a separate, empty D1 database named `domacatcher-preview-activity`. It is not bound to the production leaderboard database.
- Real MCP tool calls are counted in this preview-only database; CI smoke-test requests carrying `x-doma-test-client: 1` are excluded.
- `PREVIEW_MODE=true` keeps browser analytics and leaderboard writes disabled on preview.
- The preview leaderboard route allows read-only requests. The game uses this local route on the preview hostname, so it cannot submit a score to the production leaderboard.
- `redact_query_string=true` removes URL query values from persisted Worker request logs.
- Static assets receive `noindex`, `nosniff`, referrer, clickjacking, and permissions-policy headers.

The main domain is not attached to this preview Worker.

## Doma Scouts qualification check

Doma's current Scouts FAQ says sites that already use DNA are not eligible for this campaign; only sites new to DNA by D3 count. The original production branch contained a Vercel D3 middleware entry point, so confirm whether DNA had actually been activated on crytoedge.xyz before its nomination. A package or middleware file alone does not prove that the D3 key and policy URL were configured. Do not promise Scouts points until Doma/D3 confirms eligibility.

The site has also appeared in a third-party PhishDestroy threat feed. This is an external, unverified threat-intelligence signal, not proof of malicious behavior. Before the production traffic push, request a free false-positive review at https://phishdestroy.io/appeals/ and keep the appeal ID and outcome.
