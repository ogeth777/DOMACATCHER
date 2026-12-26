# CrytoEdge production deployment

CrytoEdge production is served by the Cloudflare Worker `domacatcher-preview` (the Worker name is historical; the `crytoedge.xyz` hostnames are production).

## One-time GitHub setup

In the repository settings, open **Secrets and variables → Actions → New repository secret** and add:

- `CLOUDFLARE_ACCOUNT_ID` — the Cloudflare account ID that owns the production Worker.
- `CLOUDFLARE_API_TOKEN` — a scoped API token with permission to read and edit Workers Scripts and upload/deploy Worker versions and assets for this account.

Do not put the token in source code, workflow YAML, commit messages, issue comments or chat. Do not use a global API key.

## What happens after setup

Every push to `main` first runs the Site Integrity workflow. Only after all checks pass does the deployment job:

1. Read the currently deployed Worker version and its source commit annotation.
2. Refuse an asset-only deployment if Worker runtime files changed since that deployed commit.
3. Build an allowlisted manifest from tracked public pages, machine-readable manifests, public skills, styles, scripts and knowledge articles.
4. Upload changed assets to Cloudflare.
5. Create a new Worker version while preserving the existing Worker module, D1 binding, secrets, plain-text bindings and asset-routing configuration.
6. Roll out the new version to 100% and verify key production pages.

The workflow does not modify DNS, Worker routes, D1 data, secrets or the DOMA CATCHER game logic. It does not silently deploy changed API/Worker runtime code through the static asset path.

If the secrets are absent, CI still validates the site but the production deployment is skipped. Check the Actions run summary for the explicit warning.

## Manual validation

The asset manifest can be checked locally with:

```bash
node scripts/deploy-cloudflare-assets.mjs --dry-run
```

A successful dry run validates the tracked public-file allowlist; it does not deploy anything.
