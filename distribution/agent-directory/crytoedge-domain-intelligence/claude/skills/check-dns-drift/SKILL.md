---
name: check-dns-drift
description: Check a domain's current public DNS and RDAP records, DNS-security controls and differences from a caller-owned baseline or explicitly stored CrytoEdge snapshot.
---
# Check DNS drift

## Default stateless workflow
1. Validate the input as a public hostname only.
2. Fetch GET https://www.crytoedge.xyz/api/domain-intel?domain={domain}&type=A&type=AAAA&type=MX&type=NS&type=TXT.
3. Fetch GET https://www.crytoedge.xyz/api/domain-security?domain={domain} when security settings are relevant.
4. If the caller has a previous baseline, use the existing monitor_domain_changes tool with the previous complete baseline object. Keep and return the complete baselineForNextRun without altering its structure.
5. If no server-side snapshot exists, say so. A live lookup alone cannot show what changed in the past.

## Server-side history status
The CrytoEdge Ledger is staged but public routes are disabled pending D3 policy review. Do not call reserved Ledger endpoints or claim server-side history is available. Continue using the current caller-managed monitor_domain_changes baseline and preserve its complete baselineForNextRun. A future release may add explicit shared/public storage; that will require separate user consent because other users could query stored hostnames and evidence.

## Interpretation
- DNS TTL changes alone are not reported as content changes.
- Repeated identical observations do not create duplicate change events.
- A state reverting to a previously observed value is a new change event with a new observation receipt.
- Failed DNS/RDAP lookups are unavailable/partial, never silently reported as a deleted record.
- DNS/RDAP observations are technical evidence, not proof of ownership, domain availability, trademark clearance or website safety.

## Policy stop condition
If a source or MCP request returns HTTP 402 or a payment handoff, stop and ask the human. Never pay, sign or follow payment URLs.
