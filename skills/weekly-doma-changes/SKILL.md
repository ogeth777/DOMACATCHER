---
name: weekly-doma-changes
description: Review captured Doma Market Pulse history and identify observed weekly changes, missing capture days and source freshness. Use for weekly market research and return visits.
---
# Review weekly Doma changes

## Workflow
1. Retrieve the latest report: GET https://www.crytoedge.xyz/api/pulse-weekly-report?days=7.
2. Retrieve source-backed captures: GET https://www.crytoedge.xyz/api/pulse-history?days=30.
3. Record the report period, expected and available days, missing dates, first and last successful captures, capture timestamps and upstream source timestamps.
4. Compare the available observed totals for domains, fractional tokens and active listings. State exact absolute deltas only when both endpoint snapshots exist.
5. Distinguish registry/catalogue totals, fractional-token totals, active listing totals, asking prices, token prices, volume and completed transactions. These are different measures.
6. If a day is missing, say it is missing. Do not estimate, interpolate or backfill it.
7. If a count is unchanged, say “no observed change in this aggregate total”; do not infer that no underlying assets changed.
8. For one specific domain, use the vet-tokenized-domain workflow and domain evidence API. Domain DNS monitoring is a separate data stream from Doma aggregate market snapshots.

## Evidence and limits
- A captured aggregate market metric is not a transaction ledger, completed sale, legal-ownership proof or liquidity guarantee.
- A vanished listing is not proof of a sale.
- Only successful daily captures are included in Market Pulse history.
- The proposed Ledger integration is not active yet. Existing Market Pulse stores aggregate Doma metrics (domain/token/listing counts), not per-domain listing lifecycle, seller activity or completed sales.
- Do not claim that a scheduled agent run happens automatically unless the caller has actually configured and executed a recurring workflow.
- If Doma upstream returns HTTP 402 or a payment handoff, stop and ask the user; never pay or sign.

## Output
Summarize the observed window, coverage gaps, count deltas, source timestamps, and what cannot be concluded. Include the API URLs and exact snapshots that support each number.
