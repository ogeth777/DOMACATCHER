# DOMA CATCHER on Cloudflare Workers

This branch contains the Cloudflare Worker runtime for the DOMA CATCHER site.

## Deploy

- Worker: `domacatcher-preview`
- Entrypoint: `cloudflare/worker.js`
- Static assets: repository root, excluding files in `.assetsignore`
- D1 binding: `DB` → `domacatcher-leaderboard`
- Public staging URL: `https://domacatcher-preview.aleksandrovich-nft.workers.dev`

Cloudflare Workers Builds watches the `cloudflare-migration` branch. The deploy command is `npx wrangler deploy`.

## D3 DNA

The Worker is wrapped with `withD3Edge` from `@d3-inc/d3-edge-cloudflare-adapter`. It remains a transparent pass-through until the runtime variables are configured.

To enable D3 DNA observation:
1. Set the org API key as a Cloudflare Worker secret named `POLICY_ADAPTER_KEY`.
2. Set the non-secret Worker variable `POLICY_WORKER_URL` to `https://edge-api.d3.com/v1/decision`.
3. Redeploy and verify requests in the D3 DNA dashboard.

Do not put the key in Git, `wrangler.jsonc`, build variables, or chat. Keep `FAIL_MODE=open` for the initial observation rollout. Do not enable blocking until real traffic has been reviewed.

## Staging safeguards

The `_headers` file applies `X-Robots-Tag: noindex, nofollow` to the staging site. Remove or replace this rule only when preparing the production custom-domain Worker.
