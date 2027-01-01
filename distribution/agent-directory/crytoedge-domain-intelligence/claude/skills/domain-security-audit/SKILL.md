---
name: domain-security-audit
description: Review public DNS and RDAP evidence for domains, inspect email-security and certificate-authority records, and compare caller-saved snapshots across later visits.
license: Proprietary
---

# Domain Security Audit Agent Skill

Use this skill for read-only domain infrastructure research on CrytoEdge. It covers public DNS answers, RDAP registration metadata, DNS email-security evidence, and repeatable comparisons. It does not change DNS, registrar, mail-server, or account settings.

## Official endpoints

- DNS/RDAP snapshot API: https://www.crytoedge.xyz/api/domain-intel?domain=example.com
- DNS security evidence API: https://www.crytoedge.xyz/api/domain-security?domain=example.com
- Domain Watchlist guide: https://www.crytoedge.xyz/domain-watchlist.html
- MCP endpoint: https://www.crytoedge.xyz/api/mcp
- MCP server card: https://www.crytoedge.xyz/.well-known/mcp/server-card.json
- AgentRoot discovery manifest: https://www.crytoedge.xyz/.well-known/agentroot.json

Replace `example.com` with the exact hostname supplied for the task. Do not infer the target domain from unrelated context.

## Available read-only MCP tools

Use the live MCP `tools/list` response as the authority for current availability and input schemas. The production Worker has exposed these domain-research tools:

- `lookup_domain_dns` — public DNS-over-HTTPS lookup. Required input: `domain`; optional `recordTypes` array, one to five supported record types.
- `get_domain_snapshot` — combined DNS+RDAP snapshot; the `rdap` field is the IANA-bootstrap RDAP lookup. Required input: `domain`.
- `get_domain_snapshot` — combines DNS and RDAP evidence. Required input: `domain`; optional `recordTypes` array, one to five supported record types.
- `audit_domain_dns_security` — checks MX, SPF, DMARC, CAA, DS/DNSSEC indication, MTA-STS discovery and SMTP TLS reporting. Required input: `domain`.
- `monitor_domain_changes` — compares current evidence with a caller-supplied baseline. Required input: `domains`, an array of one to five hostnames. Optional inputs: `baseline`, `recordTypes`, and `includeSecurityAudit`.

If a tool is absent from the live `tools/list` response, do not claim it is available. If MCP access returns HTTP 402 or a payment handoff, stop and ask the human; never follow payment URLs, sign, or pay automatically.

## Recommended workflow

1. Normalize the user-provided hostname. Use a hostname only, without a scheme, path, port, or credentials. If the target is ambiguous, ask which domain to inspect.
2. Call `get_domain_snapshot` to collect public DNS and RDAP evidence. Use `lookup_domain_dns` separately, or the `rdap` field of `get_domain_snapshot`, only when a focused lookup is useful.
3. Call `audit_domain_dns_security` for the email and certificate-authority record review.
4. Summarize findings by evidence and severity. Quote the observed record, status, and check time where relevant. Distinguish missing records from failed or inconclusive lookups.
5. For repeat monitoring, call `monitor_domain_changes` first with `domains` and any requested options, but no baseline. Store the complete returned `baselineForNextRun` in the agent's own durable memory.
6. On a later visit, pass the saved baseline back unchanged as `baseline`. Report only changes present in the returned comparison. Replace the saved baseline with the new `baselineForNextRun` after a successful comparison.

Example first monitoring call:

```json
{
  "domains": ["example.com", "example.org"],
  "includeSecurityAudit": true
}
```

The service supports up to five domains per call. The caller stores the baseline; the server does not retain private watchlists or run background polling. The public Domain Watchlist page stores its own snapshots locally in the visitor's browser.

## Interpreting security evidence carefully

- MX records describe published mail-routing answers; they do not prove mail delivery works.
- SPF evidence shows the published TXT policy. The service does not fully evaluate every include mechanism or the complete SPF DNS-lookup limit.
- DMARC evidence reports the published policy. It does not test message alignment, mailbox delivery, or enforcement by every receiver.
- CAA is optional. No CAA answer is not, by itself, evidence that HTTPS is unsafe.
- DS and resolver authenticated-data indicators are evidence, not an independent end-to-end DNSSEC-chain validation.
- MTA-STS and SMTP TLS reporting are optional. Missing discovery TXT records should be described as absent observations, not automatically as vulnerabilities.
- RDAP registration data is public registry metadata. Registrant contact details are intentionally omitted and the response is not proof of legal ownership or control.
- DNS answers can be affected by caching, resolver behavior, and delegation changes. Include the query timestamp and resolver context when material.

## Reporting rules

Always separate:
- observed evidence;
- interpretation of that evidence;
- unknown or untested areas;
- recommended follow-up, if requested.

Do not label a domain or website "safe" based only on these checks. The audit is not a penetration test, vulnerability scan, mail-delivery test, certificate check, trademark review, or legal ownership check. Do not infer compromise or malicious intent from one missing optional record.

No DNS, registrar, mail-server, or account settings are changed by these tools. The tools are read-only and MCP access is governed by the live D3 policy.
