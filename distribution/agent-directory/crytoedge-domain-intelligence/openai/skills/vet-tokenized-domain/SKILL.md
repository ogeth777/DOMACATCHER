---
name: vet-tokenized-domain
description: Research a tokenized Doma domain by comparing live Doma catalogue data with current public DNS, registry RDAP and DNS-security evidence. Use before investigating a name or reviewing a marketplace listing.
---
# Vet a tokenized domain

## Purpose
Produce a source-separated, evidence-led review of a domain. Do not treat Doma registration or tokenization as proof of DNS configuration, legal ownership, availability or safety.

## Workflow
1. Normalize the hostname. Reject URLs, ports, credentials, paths, local names and IP addresses.
2. Retrieve current CrytoEdge DNS/RDAP evidence:
   GET https://www.crytoedge.xyz/api/domain-intel?domain={domain}&type=A&type=AAAA&type=MX&type=NS&type=TXT
3. Retrieve selected DNS security evidence:
   GET https://www.crytoedge.xyz/api/domain-security?domain={domain}
4. Query Doma's read-only market service for the matching domain using domains.search.v1. Record the exact returned fields, source and timestamp. Do not infer ownership or market history from a search result.
5. Compare only claims that can be meaningfully cross-checked: tokenized domain name vs DNS hostname; current nameserver/delegation evidence vs Doma-supplied nameserver/registration fields if present; registry registration state vs Doma metadata if present.
6. Report one of match, mismatch or unknown for each comparison. Use unknown whenever either source omits the required field, the source fails, or the fields are not semantically comparable.
7. Cite the source URL, observed timestamp and exact field/value for each conclusion. Preserve failed-source details; never treat a timeout as an absent record. Never fabricate, estimate or interpolate a value that a source did not return — record it as unavailable with the reason.

## Future server-side history — not yet available
The CrytoEdge Intelligence Ledger is staged but its public routes are disabled pending D3 policy review. Do not call its reserved routes, store domains, or promise server-side history. Use the existing caller-managed monitor_domain_changes baseline instead. When a future release enables shared storage, explicitly disclose that saved hostnames/evidence will be public to other users and obtain consent first.
The reserved Ledger routes are not active yet. Continue using the live DNS/RDAP and DNS-security APIs plus the caller-managed monitoring baseline.
## Output format
- Domain and query time
- Doma source and fields actually returned
- DNS/RDAP source and observation time
- DNS security findings and their limitations
- Comparison table with match/mismatch/unknown and evidence
- Missing fields, source errors and freshness
- Clear disclaimer: not legal ownership, trademark, availability, investment or safety advice

## Stop conditions
- If an upstream returns HTTP 402 or a payment handoff, stop and ask the user. Never pay, sign, or follow payment URLs.
- Never describe a vanished listing as a completed sale.
- Never call an agent or visit verified by D3 unless D3 explicitly supplies that verified status.

## Policy stop condition
If any upstream request returns HTTP 402 or a payment handoff, stop and ask the human. Never pay, sign or follow payment URLs.
