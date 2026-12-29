---
name: domain-research
description: Run read-only public DNS, RDAP and DNS-security research for a domain via intel_research_domain or GET /api/domain-intel, and record source URLs and retrieval timestamps.
---

# Domain Research Skill

Use this skill to answer "what is publicly observable about this domain right now?" without changing anything.

## Primary tool
`intel_research_domain` on `https://www.crytoedge.xyz/api/intelligence-mcp` (Streamable HTTP, read-only by default).

```json
{ "domain": "example.com", "store": false }
```

- `store` defaults to `false` — nothing is written to the shared Ledger.
- Set `store: true` only when the caller explicitly wants the snapshot persisted in the shared public Ledger.
- `track: true` requires `store: true`; otherwise the Ledger returns `explicit_storage_required`.

## Equivalent live HTTP route (always available)
`GET https://www.crytoedge.xyz/api/domain-intel?domain=example.com&type=A&type=AAAA&type=MX&type=NS&type=TXT`
`GET https://www.crytoedge.xyz/api/domain-security?domain=example.com`

These live routes do not depend on Ledger enablement and are the correct fallback when the Ledger is unavailable.

## What to record
- The normalized hostname actually queried.
- Every source URL and the retrieval timestamp.
- Which sources returned usable payloads and which did not.
- The `status` value (`ok`, partial coverage, or `unavailable`).

## Limitations
- Staged: `intel_research_domain` with `store: true` and all stored-history reads require `INTEL_DB` and `ENABLE_INTELLIGENCE_LEDGER=true` in Production. When unavailable the tool returns a structured error (`isError: true`), never a fabricated snapshot.
- Public DNS/RDAP observations are not proof of legal domain ownership, availability or safety.
- Do not invent missing fields; report them as unavailable.
