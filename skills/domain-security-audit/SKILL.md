---
name: domain-security-audit
description: Inspect and explain public DNS evidence for a domain's email authentication and certificate-issuance controls using DOMA CATCHER's read-only REST API or MCP tool. Use when an agent needs an evidence-based MX, SPF, DMARC, CAA, DNSSEC-related DS, MTA-STS or SMTP TLS reporting review.
license: Proprietary
---

# Public Domain DNS Security Audit

This skill describes how to run and interpret a read-only DNS evidence audit. It does not scan a website, test mail delivery, alter DNS, or guarantee that a domain is secure.

## Official entry points

- Audit page: https://www.crytoedge.xyz/domain-security.html
- JSON API: https://www.crytoedge.xyz/api/domain-security?domain=example.com
- OpenAPI 3.1 schema: https://www.crytoedge.xyz/openapi.json
- MCP endpoint: https://www.crytoedge.xyz/api/mcp
- Agent Hub: https://www.crytoedge.xyz/agents.html

## MCP tool

Call \`audit_domain_dns_security\` with:

\`\`\`json
{
  "domain": "example.com"
}
\`\`\`

The result contains:
- \`checkedAt\`: the timestamp of the audit.
- \`evidence\`: resolver responses for MX, apex TXT/SPF, _dmarc TXT, CAA, DS, _mta-sts TXT and _smtp._tls TXT, including status, TTL and resolver DNSSEC authenticated-data indication.
- \`findings\`: short interpretations linked to evidence keys.
- \`summary\`: counts of observed controls, review items, informational notes and unclear results.
- \`limitations\`: what the checks do not prove.
- \`sources\`: applicable RFC references.

The equivalent REST request is:

\`\`\`text
GET https://www.crytoedge.xyz/api/domain-security?domain=example.com
\`\`\`

## Recommended workflow

1. Query one public domain name only; do not include a scheme, port or path.
2. Record the domain and exact \`checkedAt\` timestamp.
3. Inspect the raw evidence before accepting each finding.
4. Distinguish an absent optional record from a configuration concern.
5. For mail-related findings, inspect whether the domain publishes MX records and consider whether it actually sends or receives email.
6. Treat DNSSEC's authenticated-data flag as evidence reported by the selected resolver, not as an independent full-chain validation.
7. Cite the applicable RFCs in your report and identify any checks that need independent verification.

## Interpretation boundaries

- MX indicates mail-routing publication; it does not prove that a mailbox exists or accepts mail.
- SPF presence is not a full SPF evaluation. The service does not recursively evaluate all includes or the complete DNS lookup limit.
- DMARC publication is not a message-delivery or alignment test.
- CAA is optional. Its absence is not automatically a vulnerability or proof that HTTPS is unsafe.
- DS presence and a resolver AD flag are not an independent end-to-end DNSSEC validation.
- MTA-STS discovery is checked by TXT record only; the HTTPS policy file is not fetched or validated.
- SMTP TLS reporting discovery is checked by TXT record only; report delivery is not tested.
- TXT values containing mailto destinations are redacted in the API response.

This service is not a penetration test, vulnerability scan, certificate validation, mail-delivery test, reputation verdict, legal ownership check, or guarantee that a domain or website is safe. Do not assign a numeric security score based on this evidence alone.

## Safety and reporting

- Use GET-only public DNS lookups; do not change DNS, registrar, mail-server or account settings.
- Do not expose email reporting destinations or registrant contact information.
- Never describe a missing optional record as a vulnerability without additional evidence.
- Separate direct DNS observations from interpretation and recommendation.
- Do not claim to have tested website behavior, SMTP delivery, TLS policy files or DNSSEC chains unless a separate test was actually performed.
