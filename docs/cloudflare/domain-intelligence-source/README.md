# Domain Intelligence source mirror

These modules are a source-controlled, testable reference for the domain research logic currently embedded in the deployed `domacatcher-preview` Worker bundle.

- `domain-intelligence.js`: hostname validation, public DNS lookup, IANA RDAP bootstrap, combined snapshots and DNS security evidence.
- `domain-watchlist.js`: stateless baseline validation, comparison and repeat-visit monitoring.

**Deployment boundary:** the Production Worker is currently deployed as a bundled module and is not built from these mirror files. Editing this mirror does not alter Production. Any runtime change must be deliberately integrated into the Worker bundle, preserve all existing bindings/routes and pass the full production smoke suite. The mirror exists to make the current domain logic reviewable and regression-testable; it is not represented as a deployable Worker entrypoint.

The public APIs remain read-only. DNS and RDAP observations are not proof of legal ownership, domain availability, mail delivery or website safety.
