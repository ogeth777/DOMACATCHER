---
name: domain-verification
description: Cross-check normalized DNS, RDAP, DNSSEC (reported separately) and optional Doma observations with intel_verify_domain, returning explicit classifications and provenance.
---

# Domain Verification Skill

Use this skill to answer "do the independent public sources agree about this domain?" with an explicit classification rather than a vague opinion.

## Tool
`intel_verify_domain` on `https://www.crytoedge.xyz/api/intelligence-mcp`

```json
{ "domain": "example.com", "max_skew_seconds": 86400 }
```

`max_skew_seconds` must be between 60 and 604800. Values outside that range return `invalid_max_skew_seconds`.

## Classifications
- `match` — normalized observations agree within the temporal alignment window.
- `mismatch` — normalized observations disagree.
- `partial_match` — partial overlap between normalized sets.
- `insufficient_data` — missing source fields, missing/invalid timestamps, or uncomparable layers.
- `unavailable` — sources could not be reached or returned no verified payload.
- `incomplete` — incomplete pagination, excessive temporal skew, or malformed nameserver values.

## Reading the response
- `overall_status` is the roll-up; `checks[]` gives one entry per comparison (`nameservers_dns_vs_rdap`, `dnssec`, `doma_vs_rdap`).
- `sources_available` states which sources actually returned data. An absent Doma source stays `false`; it is never invented.
- `evidence_refs[]` lists the Evidence IDs backing the checks.
- `temporal_alignment` shows the skew window and whether the two observation timestamps are comparable.

## Caveats
- Doma and RDAP are not assumed independent (`sources_independent: false` for that pair).
- DNS delegation and RDAP share registry/registrar authority (`sources_independent: null`).
- DNS `dnssecValidated` (resolver AD flag) and RDAP `dnssec` (registry delegation-signed flag) measure different layers and are reported separately.
- Token holder changes are not proof of legal ownership transfer.
- Different nameservers are not proof of malicious activity.
- Verification compares public observations only; it is not legal ownership advice.

## Availability

`intel_verify_domain` reads verified observations and Evidence IDs from the staged Intelligence Ledger. It is only served when the Ledger is enabled: the service runs on `INTEL_DB` and requires `ENABLE_INTELLIGENCE_LEDGER=true`. When that flag is off, the tool is not available — fall back to comparing `intel_get_domain_current` against the `rdap` field of a live `get_domain_snapshot` result and state that Evidence-backed verification could not be produced.
