# CrytoEdge production deployment

CrytoEdge production is served by the Cloudflare Worker `domacatcher-preview` (the Worker name is historical; the `crytoedge.xyz` hostnames are production).

## One-time GitHub setup

In the repository settings, open **Secrets and variables → Actions → New repository secret** and add:

- `CLOUDFLARE_ACCOUNT_ID` — the Cloudflare account ID that owns the production Worker.
- `CLOUDFLARE_API_TOKEN` — a scoped API token with permission to read and edit Workers Scripts and upload/deploy Worker versions and assets for this account.

Do not put the token in source code, workflow YAML, commit messages, issue comments or chat. Do not use a global API key.

## What happens after setup

Every push runs the Site Integrity checks. Production deployment **never** runs automatically on push or PR merge: the `deploy-production-assets` job runs only when the workflow is dispatched manually (`workflow_dispatch`) with `deploy_production=true` against `main`. On an approved manual run, after all checks pass, the deployment job:

1. Read the currently deployed Worker version and its source commit annotation.
2. Refuse an asset-only deployment if Worker runtime files changed since that deployed commit.
3. Build an allowlisted manifest from tracked public pages, machine-readable manifests, public skills, styles, scripts and knowledge articles.
4. Upload changed assets to Cloudflare.
5. Create a new Worker version while preserving the existing Worker module and asset-routing configuration. Bindings are preserved by name: the `ASSETS` binding is explicit, every other binding type present on the deployed version (D1, plain-text, KV, service, ...) plus the secret types (`secret_text`/`secret_key`) is inherited via the version metadata `keep_bindings` list, and post-deployment verification fails if any pre-existing binding name was dropped. Secret values are never read by the deploy scripts.
6. Roll out the new version to 100% and verify key production pages.

The workflow does not modify DNS, Worker routes, D1 data, secrets or the DOMA CATCHER game logic. It does not silently deploy changed API/Worker runtime code through the static asset path.

If the secrets are absent, CI still validates the site but the production deployment is skipped. Check the Actions run summary for the explicit warning.

## Manual validation

The asset manifest can be checked locally with:

```bash
node scripts/deploy-cloudflare-assets.mjs --dry-run
```

A successful dry run validates the tracked public-file allowlist; it does not deploy anything.
