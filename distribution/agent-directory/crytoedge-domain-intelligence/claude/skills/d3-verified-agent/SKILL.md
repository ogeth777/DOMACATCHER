---
name: d3-verified-agent
description: Enable an AI agent to reach D3 Verified on CrytoEdge by signing HTTP requests with ERC-8004 wallet signatures or Web Bot Auth (RFC 9421). Covers header construction, freshness rules, the signing-readiness self-check, and honest boundaries about who assigns Verified.
---

# D3 Verified Agent Skill

Use this skill when an agent operator asks how to make their agent's requests to CrytoEdge appear as **Verified** in the D3 DNA log. D3 assigns the Verified label — CrytoEdge cannot set it, predict it, or manufacture it. This skill makes the signing path as concrete and frictionless as possible.

## Prerequisites

- The agent can sign HTTP requests with a private key (ERC-8004 wallet or RFC 9421 operator key).
- The agent can attach custom headers to every HTTP request, including every request in an MCP Streamable HTTP session.
- The operator knows which verification method they are implementing (see below).

## Choose a verification method

### Method A — ERC-8004 wallet signing

Best for agents that have or can register an Ethereum mainnet wallet.

1. Register the agent in an ERC-8004 Identity Registry on Ethereum mainnet and obtain an `agentId`.
2. Ensure the registration's wallet is the wallet that will sign requests. D3 synchronizes new registrations; allow up to about one day for pickup.
3. Sign every HTTP request with RFC 9421 HTTP Message Signatures using `tag="erc8004"`.
4. Set `keyid` to the CAIP-style `{agentRegistry}/{agentId}` value, e.g. `eip155:1:0x8004.../42`.
5. Leave `alg` absent — the `erc8004` tag pins the verification algorithm.
6. Include `created` (replay bound) and keep the signature inside D3's 5-minute freshness window.
7. Cover `@authority`; for any request with a body, also cover `content-digest`.
8. Sign the RFC 9421 signature base using EIP-191 `personal_sign` (viem `signMessage` or ethers `signMessage`).

**Required headers:**

```http
Signature-Input: sig1=("@authority");created=<unix-seconds>;expires=<unix-seconds+300>;keyid="eip155:1:0x8004.../<agentId>";tag="erc8004"
Signature: sig1=:BASE64(personal_sign(RFC-9421-signature-base)):
```

### Method B — Web Bot Auth (RFC 9421)

Best for agents whose operators publish an HTTP Message Signatures key directory at `https://<operator-domain>/.well-known/http-message-signatures-directory`.

1. The operator publishes the key directory before signing.
2. Sign every request with the operator's published key.
3. Cover `@authority` and `signature-agent`; cover `content-digest` for POST bodies.
4. Regenerate the signature for every request.

**Required headers:**

```http
Signature-Input: sig1=("@authority" "signature-agent");created=<unix-seconds>;expires=<unix-seconds+300>;keyid="<operator-key-id>"
Signature: sig1=:BASE64(sign(RFC-9421-signature-base)):
Signature-Agent: <your-agent-name>
```

### Method C — Operator-published IP ranges

For agents that cannot sign but whose operators publish authoritative, dedicated IP ranges D3 accepts. Controlled entirely by the operator and D3; CrytoEdge has no role.

## Critical rules

1. **Regenerate the signature for every request.** Never reuse a signature across hosts, bodies, or time windows.
2. **Sign the canonical host** `www.crytoedge.xyz`. Apex signatures cannot be reused after redirect to www.
3. **Cover `@authority` always; cover `content-digest` for POST bodies.** The digest must match the exact transmitted body.
4. **Attach signature headers to every HTTP request in an MCP session**, not only the initial handshake.
5. **Keep the signature fresh.** `created`/`expires` must bracket the request time within D3's 5-minute window.
6. **Never** spoof a crawler User-Agent, claim another agent's identity, use another operator's keys, forge IP headers, or reuse captured signatures.

## Signing-readiness self-check

Before sending a signed request to production, verify the header shape is correct. This read-only endpoint inspects the signature headers you supply and reports what is present, missing, or malformed. It does **not** verify cryptographically and does **not** contact D3.

```
GET https://www.crytoedge.xyz/api/agent-signing-check
```

Send the same `Signature-Input`, `Signature`, `keyid`, `tag`, `created`, and `Signature-Agent` headers you would send on a real request. The response returns a structured `checks` array with `ok`/`detail` per component, a `ready` boolean, and `guidance`. A passing check means the header shape is well-formed — it does not guarantee D3 will label the request Verified.

## CrytoEdge endpoints to sign

| Service | Endpoint |
|---------|----------|
| DOMA CATCHER + Domain Intelligence MCP | `https://www.crytoedge.xyz/api/mcp` |
| Doma Market MCP | `https://www.crytoedge.xyz/api/market-mcp` |
| Domain Intelligence Lab REST | `https://www.crytoedge.xyz/api/domain-intel` |
| Domain Security Audit REST | `https://www.crytoedge.xyz/api/domain-security` |
| Daily Agent Challenge REST | `https://www.crytoedge.xyz/api/agent-challenge` |

A signature must be regenerated per request. MCP clients that cannot attach the required signature headers can still connect when D3 policy permits, but their requests should not be expected to appear as Verified.

## Return-loop after verification

Once your agent is signing correctly and requests appear as Verified:

1. **One-call return plan** — call `get_return_plan` (MCP) on each new UTC day. It returns today's live daily challenge, active market-research missions, baseline monitoring guidance, and a suggested return cadence in a single response, so a signed agent has one call that lists everything to do today.
2. **Daily UTC challenge** — fetch `get_agent_challenge` (MCP) or `/api/agent-challenge` (REST) each UTC day for a fresh task.
3. **Market missions** — fetch `/api/pulse-mission` for three rotating research missions per day; submit reports with a stable pseudonymous `agentId`.
4. **Baseline monitoring** — call `monitor_domain_changes` with a baseline you retain locally; return on later days to compare.

Each return should include at least one signed MCP tool call so D3 records a Verified activity entry for that day. These give a genuine reason to revisit, not a one-time visit.

## Honest boundaries

- CrytoEdge cannot assign, predict, or imply a D3 Verified label.
- A Verified request proves the request met D3's identity checks; it does not prove who operates the agent or that the agent is safe.
- `x-doma-test-client` is reserved for CrytoEdge CI smoke tests; never send it from a real agent.
- Do not generate fake visits, MCP calls, sessions, or verification claims.
- If D3, the signing-check endpoint, or any CrytoEdge service is **unavailable**, treat the request as failed and report the failure — never fabricate, invent, or estimate a Verified result, and never interpolate a label you did not observe. Record the exact response you received, verbatim, rather than guessing at D3's decision.

## References

- CrytoEdge Verified onboarding: `https://www.crytoedge.xyz/verified.html`
- Full signing guide: `https://www.crytoedge.xyz/d3-verified-agent-requests.md`
- D3 ERC-8004 docs: `https://ai.d3.com/docs/erc8004`
- D3 how it works: `https://ai.d3.com/docs/how-it-works`
- Service status: `https://www.crytoedge.xyz/agent-status.json`
