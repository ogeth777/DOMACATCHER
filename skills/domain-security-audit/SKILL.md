---
name: domain-security-audit
description: Inspect and explain public DNS evidence for a domain's email authentication and certificate-issuance controls using DOMA CATCHER's read-only REST API or MCP tool. Use when an agent needs a bounded DNS security evidence review.
license: Proprietary
---

# Public Domain DNS Security Audit

Run a read-only evidence review of public DNS configuration. This is a bounded diagnostic aid, not a penetration test or a guarantee that a domain or website is secure.

## Official entry points

- Audit page: https://www.crytoedge.xyz/domain-security.html
- JSON API: https://www.crytoedge.xyz/api/domain-security?domain=example.com
- Repeat DNS/RDAP monitoring: https://www.crytoedge.xyz/api/domain-watchlist
- OpenAPI 3.1 schema: https://www.crytoedge.xyz/openapi.json
- Agent Hub: https://www.crytoedge.xyz/agents.html
- Main project Skill: https://www.crytoedge.xyz/skills/doma-catcher/SKILL.md
- AgentRoot discovery manifest: https://www.crytoedge.xyz/.well-known/agentroot.json

## Preferred access: public REST API

The REST API is independent of an MCP client and uses a read-only GET request:

```text
GET https://www.crytoedge.xyz/api/domain-security?domain=example.com
```

Replace `example.com` with one public domain name. Do not include a scheme, port or path. Inspect the live OpenAPI contract before relying on parameters or response fields.

## Optional access: MCP

The MCP tool is `audit_domain_dns_security`; call it with:

```json
{
  "domain": "example.com"
}
```

Production MCP access is governed by D3 policy and may return HTTP 402 or a payment handoff. MCP is not required for this audit because the REST endpoint is available independently. If HTTP 402 or a payment handoff appears, stop and ask the human. Never follow payment URLs, sign, or pay automatically. Do not retry in a way that bypasses a policy decision.

## Evidence returned

The result can include:
- `checkedAt`: exact audit timestamp.
- `evidence`: resolver responses for MX, apex TXT/SPF, `_dmarc` TXT, CAA, DS, `_mta-sts` TXT and `_smtp._tls` TXT, with status, TTL and resolver DNSSEC authenticated-data indication.
- `findings`: concise interpretations tied to evidence keys.
- `summary`: counts of observed controls, review items, informational notes and unclear results.
- `limitations`: what the checks do not prove.
- `sources`: applicable RFC references.

## Recommended workflow

1. Query one public domain name only.
2. Record the exact domain and `checkedAt` timestamp.
3. Inspect the raw evidence before accepting each finding.
4. Distinguish an absent optional record from a configuration concern.
5. For mail-related findings, inspect whether the domain publishes MX records and consider whether it actually sends or receives email.
6. Treat a resolver's authenticated-data flag as resolver evidence, not an independent full-chain validation.
7. Cite applicable RFCs and identify checks that need independent verification.
8. Keep direct DNS observations separate from interpretation and recommendations.

## Optional repeat monitoring

When a domain needs periodic review, use the read-only `monitor_domain_changes` MCP tool or `POST /api/domain-watchlist`. This checks one to three hostnames and compares the current DNS/RDAP observation with a baseline supplied by the calling agent.

1. Make the first call with `domains` and no baseline (or an empty baseline array).
2. Save `baselineForNextRun` in the agent's own state.
3. On a later run, pass the saved array as `baseline` with the same `domains`.
4. Review `results[].status` and `results[].changes`, then replace the saved baseline with the latest `baselineForNextRun`.

The service does not store watchlists or run background polling. TTLs and volatile lookup timestamps are ignored when comparing observations. This is a caller-scheduled workflow, not an automatic alert service.

## Interpretation boundaries

- MX publication does not prove that a mailbox exists or accepts mail.
- SPF presence is not a full SPF evaluation; the service does not recursively evaluate all includes or the complete DNS lookup limit.
- DMARC publication is not a message-delivery or alignment test.
- CAA is optional; its absence is not automatically a vulnerability or proof that HTTPS is unsafe.
- DS presence and a resolver AD flag are not independent end-to-end DNSSEC validation.
- MTA-STS discovery checks the TXT record only; the HTTPS policy file is not fetched or validated.
- SMTP TLS reporting discovery checks the TXT record only; report delivery is not tested.
- TXT values containing mailto destinations are redacted.

This service is not a penetration test, vulnerability scan, certificate validation, mail-delivery test, reputation verdict, legal ownership check, or guarantee that a domain or website is safe. Do not assign a numeric security score based on this evidence alone.

## Safety and reporting

- Use GET-only public DNS lookups; do not change DNS, registrar, mail-server or account settings.
- Do not expose email reporting destinations or registrant contact information.
- Never describe a missing optional record as a vulnerability without additional evidence.
- Do not claim to have tested website behavior, SMTP delivery, TLS policy files or DNSSEC chains unless a separate test was actually performed.
- Report source, timestamp, uncertainty and limitations. Do not fabricate a completed audit.
