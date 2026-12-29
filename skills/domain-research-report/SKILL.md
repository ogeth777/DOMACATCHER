---
name: domain-research-report
description: Produce a cited, source-separated domain research report by combining CrytoEdge DNS/RDAP evidence, DNS-security findings, cross-source verification and Evidence IDs.
---

# Domain Research Report Skill

Use this skill to turn raw lookups into a reproducible report that a reader can independently check.

## Inputs
- One public hostname (no URL, port, credentials, path or IP address).
- Optional: a previous baseline or snapshot ID for change comparison.
- Optional: the caller's purpose (ownership question, deliverability question, change monitoring).

## Procedure

1. **Normalize.** Lowercase, strip a trailing dot, reject non-hostnames. Record the normalized name.
2. **Collect current evidence.**
   - `intel_get_domain_current` (or `GET /api/domain-intel?domain=<host>&type=A&type=AAAA&type=MX&type=NS&type=TXT`).
   - `GET /api/domain-security?domain=<host>` for SPF, DMARC, CAA, DNSSEC and related public controls.
3. **Compare sources.** Call `intel_verify_domain` with `max_skew_seconds` appropriate to the question (default `86400`). Record `overall_status` and every entry in `checks[]`.
4. **Retrieve receipts.** For each facet used in a claim, call `intel_get_evidence` with the Evidence ID and record the receipt verbatim.
5. **Compare over time (if a baseline exists).** Use `intel_get_domain_changes` with `since` set to a stored snapshot ID or ISO timestamp, then `intel_get_domain_history` for the full page set. Follow `next_cursor` until it is absent.
6. **Assemble the report** with the sections below.

## Report structure

```
# Domain research report: <normalized hostname>

## Scope
What was asked, what was measured, and what this report does not cover.

## Sources
| Source | URL / tool | Retrieved at (UTC) | Status |
Each row must be a source actually queried.

## Observations
DNS records, RDAP registration metadata, DNS-security controls.
State the normalized values exactly as returned.

## Verification
overall_status: <classification>
Per-check table with status, values compared and provenance.

## Changes since <snapshot|timestamp>
Facet, previous value, current value, detected_at, Evidence ID.
If no baseline exists, write: "No stored baseline available; change analysis not performed."

## Evidence receipts
| Evidence ID | Source | Facet | Observed at (UTC) |

## Limits and unavailable data
Every field that could not be retrieved, with the exact reason.
```

## Rules
- Never fill a gap with an estimate. Write "unavailable" and give the reason.
- Never present a token holder or listing as proof of legal ownership.
- Never present different nameservers as proof of malicious activity.
- Never mix DNS resolver validation (`dnssecValidated`) with registry delegation signing (RDAP `dnssec`); they measure different layers.
- **Ledger availability.** Change history, Evidence receipts and cross-source verification are staged on `INTEL_DB` and are only served when `ENABLE_INTELLIGENCE_LEDGER=true`. If the Ledger is staged or disabled, those steps are unavailable; fall back to the live `/api/domain-intel`, `/api/domain-security` and `/api/domain-lookup` routes and state in the report that change history could not be retrieved.
- MCP access is governed by D3 policy. On HTTP 402 or a payment handoff, stop and ask the human.

## Related skills
`domain-research`, `domain-verification`, `evidence-retrieval`, `domain-history`, `vet-tokenized-domain`.
