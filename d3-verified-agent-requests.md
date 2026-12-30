# D3 Verified agent requests for CrytoEdge

This guide explains what an external agent must do for its requests to appear as **Verified** in D3 DNA. CrytoEdge cannot assign this label itself; D3 evaluates each request.

## What produces a Verified request

D3's ERC-8004 integration uses the agent's registered wallet to prove that the wallet signed the specific HTTP request.

1. Register the agent in an ERC-8004 Identity Registry on Ethereum mainnet. D3 reads the registry and synchronizes new registrations or file changes within about a day.
2. Sign **each HTTP request** with the wallet named by that registration. Registration alone does not make a request Verified.
3. Use RFC 9421 HTTP Message Signatures with `tag="erc8004"`.
4. Set `keyid` to the registration's CAIP-style `{agentRegistry}/{agentId}` value, for example `eip155:1:0x.../42`.
5. Include `created`; D3's default freshness window is five minutes. Include `expires` as well when your signing library supports it.
6. Cover `@authority` in the signature. For a request with a body, also cover `content-digest`.
7. Leave the `alg` parameter absent; the `erc8004` tag selects the verification algorithm.
8. Sign the RFC 9421 signature base using EIP-191 `personal_sign` (for example, viem's or ethers' `signMessage`).

Example header shape (illustrative only; replace the timestamp, registry and agent ID, and calculate the signature base and signature for each request):

```http
Signature-Input: sig1=("@authority");created=<unix-seconds>;expires=<unix-seconds-plus-300>;keyid="eip155:1:0x8004.../42";tag="erc8004"
Signature: sig1=:BASE64(personal_sign(RFC-9421-signature-base)):
```

The signature is request-specific: the host and freshness window are signed. A signature made for `www.crytoedge.xyz` cannot be reused for the apex sibling host. CrytoEdge redirects the apex host to the canonical `www.crytoedge.xyz`; use and sign the canonical host directly.

## Apply signatures to MCP

For Streamable HTTP MCP clients, attach fresh `Signature-Input` and `Signature` headers to every HTTP request in the session, not only the initial connection. For POST requests, include the required `content-digest` component in the signature.

- DOMA CATCHER MCP: `https://www.crytoedge.xyz/api/mcp`
- Doma Market MCP: `https://www.crytoedge.xyz/api/market-mcp`

A request signed for the wrong host, with a stale signature, an unknown wallet or a body that does not match its digest will not reach the proven tier. D3 may label unsigned requests as Name only, No name, or another applicable category. CrytoEdge does not rewrite these labels.

## Important boundaries

- `x-doma-test-client` is reserved for CrytoEdge CI smoke tests and is excluded from agent-activity telemetry. **Do not send it from a real agent.**
- Do not spoof a crawler User-Agent, claim another agent's identity or reuse captured signatures.
- An agent that cannot sign can still use the public read-only MCP endpoints when D3 policy permits; it simply should not expect a Verified label.
- A Verified request proves that the registered wallet signed the request. It does not by itself prove who operates the agent.

## Official references

- [D3 DNA — ERC-8004 agents](https://ai.d3.com/docs/erc8004)
- [D3 DNA — how request identity is labelled](https://ai.d3.com/docs)
- [CrytoEdge Agent Hub](https://www.crytoedge.xyz/agents.html)
- [Connect CrytoEdge to MCP clients](https://www.crytoedge.xyz/docs/connect-ai-agents.md)
