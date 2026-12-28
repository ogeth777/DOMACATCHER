---
name: domain-research
description: Run read-only public DNS, RDAP and DNS-security research for a domain via CrytoEdge Intelligence Ledger (/api/domain-ledger/research) or intel_research_domain.
---

# Domain Research Skill

## Endpoint & Tool
- MCP Tool: `intel_research_domain` on `https://www.crytoedge.xyz/api/intelligence-mcp`
- HTTP Route: `POST https://www.crytoedge.xyz/api/domain-ledger/research`

## Input
```json
{ "domain": "example.com", "store": false }
```

- `store` defaults to `false` (read-only, writes nothing to the Ledger).
- Set `store: true` only when you explicitly intend to persist a snapshot in the shared public Ledger.

## Limitations
- Requires `INTEL_DB` binding and `ENABLE_INTELLIGENCE_LEDGER` in Production.
- When unavailable, returns structured error `ledger_unavailable` (`isError: true`).
- Public DNS/RDAP observations are not proof of legal domain ownership.
