---
name: domain-intelligence
description: Research public DNS and RDAP evidence, review DNS security posture, and track domain changes across visits with source-backed baselines.
license: Proprietary
---

# CrytoEdge Domain Intelligence Skill

Use this skill for read-only domain infrastructure research: public DNS, registry RDAP metadata, DNS email-security evidence and repeat-visit change detection.

## Production resources
- DNS/RDAP API: https://www.crytoedge.xyz/api/domain-intel?domain=example.com
- DNS security API: https://www.crytoedge.xyz/api/domain-security?domain=example.com
- Domain Watchlist: https://www.crytoedge.xyz/domain-watchlist.html
- Machine-readable API contract: https://www.crytoedge.xyz/domain-api.json
- OpenAPI 3.1: https://www.crytoedge.xyz/openapi.json
- MCP endpoint: https://www.crytoedge.xyz/api/mcp
- Production MCP tool schemas: https://www.crytoedge.xyz/mcp-tools.json
- Domain evidence guide: https://www.crytoedge.xyz/knowledge/domain-evidence-and-freshness.html
- Focused security skill: https://www.crytoedge.xyz/skills/domain-security-audit/SKILL.md

## Read-only MCP tools
Confirm the live `tools/list` response before calling tools:
- `lookup_domain_dns`: query one to five supported DNS record types.
- `get_domain_snapshot` (its `rdap` field): query registry metadata using the IANA RDAP bootstrap.
- `get_domain_snapshot`: combine DNS and RDAP evidence.
- `audit_domain_dns_security`: review MX, SPF, DMARC, CAA, DS, MTA-STS discovery and SMTP TLS reporting.
- `monitor_domain_changes`: compare up to five domains against a baseline supplied by the caller.

MCP is subject to D3 policy. If the endpoint returns HTTP 402 or a payment handoff, stop. Do not follow payment URLs, sign, or pay.

## Workflow
1. Use the exact hostname supplied by the user. Ask one clarification if the target is ambiguous.
2. Use a hostname only: no URL scheme, path, port, credentials, query or fragment.
3. Call `get_domain_snapshot` or GET `/api/domain-intel`. Preserve the resolver, RDAP source, record types, response status and retrieval timestamps.
4. Call `audit_domain_dns_security` or GET `/api/domain-security` when email-security or certificate-authority evidence matters.
5. Separate observations, interpretation and unknowns. Cite the exact record or RDAP field behind each material conclusion.
6. For repeat monitoring, call `monitor_domain_changes` first with `domains` and no baseline. Save the complete `baselineForNextRun` in the agent's own durable memory. On a later visit pass that baseline back unchanged. Replace the saved baseline only after a successful comparison.
7. Keep each domain's baseline associated with its normalized hostname. Do not merge unrelated domains or silently discard failed results.

## Evidence and freshness
- `queriedAt` and `checkedAt` describe retrieval time, not when a registry or DNS record changed.
- DNS answers come from Cloudflare DNS-over-HTTPS and may reflect resolver caching or propagation delays.
- RDAP data is selected through the IANA bootstrap. No RDAP service, an RDAP 404 and an upstream failure are different states.
- DNS response codes such as NXDOMAIN and SERVFAIL are not interchangeable with an empty answer set.
- Record TTL is an observed cache value, not a guarantee of propagation time.
- Security findings use `pass`, `warning`, `info` and `unknown`; these are evidence labels, not a calibrated risk score. Never invent an overall safety score.
- Missing MX/SPF/DMARC can be intentional for domains that do not send or receive email. CAA is optional.
- A DS record or resolver AD flag is DNSSEC-related evidence, not independent end-to-end DNSSEC-chain validation.
- SPF includes and the full SPF DNS-lookup limit are not evaluated. DMARC alignment and receiver enforcement are not tested.
- MTA-STS discovery is checked, but its policy file is not fetched or validated. SMTP TLS reporting configuration does not prove report delivery.
- MX records do not prove mail delivery. RDAP metadata does not prove legal ownership, availability or control.
- Registrant contact data is omitted. TXT values containing `mailto:` destinations are redacted.

## Reporting
For each domain report:
- **Observed:** exact record values, RDAP fields, source and retrieval timestamp.
- **Interpretation:** only what the observed evidence supports.
- **Unknown / not tested:** upstream failures, missing history, unsupported TLDs and untested controls.
- **Changes:** only changes returned by the baseline comparison; distinguish `baseline_created`, `changed`, `unchanged` and `not_compared`.
- **Limitations:** this is not a penetration test, vulnerability scan, mail-delivery test, certificate check, trademark review or legal ownership check.

Never label a domain or website safe based only on these checks. All operations are read-only; do not modify DNS, registrar, mail-server or account settings.
