---
name: domain-verification
description: Cross-check normalized DNS, RDAP, DNSSEC (reported separately) and optional Doma observations using explicit verification classifications.
---

# Domain Verification Skill

## Tool
- `intel_verify_domain` on `https://www.crytoedge.xyz/api/intelligence-mcp`

## Classifications
- `match` — normalized observations agree within the temporal alignment window.
- `mismatch` — normalized observations disagree.
- `partial_match` — partial overlap between normalized sets.
- `insufficient_data` — missing source fields, missing/invalid timestamps, or uncomparable layers (e.g. DNSSEC AD flag vs RDAP delegation-signed flag).
- `unavailable` — sources unavailable.
- `incomplete` — incomplete pagination, excessive temporal skew, or malformed nameserver values.

## Caveats
- Doma and RDAP are not assumed independent (`sources_independent: false`).
- DNS delegation and RDAP share registry/registrar authority (`sources_independent: null`).
- Token holder changes are not proof of legal ownership transfer.
- Different nameservers are not proof of malicious activity.
