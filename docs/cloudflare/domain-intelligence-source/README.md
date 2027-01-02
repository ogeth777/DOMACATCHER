# Domain Intelligence source mirror

These modules are a source-controlled, testable reference for the domain research logic currently embedded in the deployed `domacatcher-preview` Worker bundle.

- `domain-intelligence.js`: hostname validation, public DNS lookup, IANA RDAP bootstrap, combined snapshots and DNS security evidence.
- `domain-watchlist.js`: stateless baseline validation, comparison and repeat-visit monitoring.

**Deployment boundary:** these files are bundled into the repo-built Workers that deploy through `.github/workflows/build-d3-dna-workers.yml`: the main MCP Worker (`api/mcp-core.js` tools) and the D3 DNA edge Worker's local `/api/domain-intel` handler (`workers/d3-dna/domain-intel.js`). The legacy `domacatcher-preview` origin bundle is still not built from this repository and the asset-only sync preserves it unchanged; `/api/domain-security` remains on that origin. Any runtime change here must preserve existing bindings/routes and pass the full production smoke suite.

The public APIs remain read-only. DNS and RDAP observations are not proof of legal ownership, domain availability, mail delivery or website safety.
