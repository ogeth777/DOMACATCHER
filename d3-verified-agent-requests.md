# D3 Verified agent requests for CrytoEdge

This guide explains what makes an external request appear as **Verified** in D3 DNA. CrytoEdge cannot assign the label, change an agent's identity, or turn unsigned traffic into verified traffic. D3 checks proof supplied by the agent operator.

## What D3 accepts as proof

D3's current identity model can verify a request through:

1. **Web Bot Auth (RFC 9421):** the agent signs each request with a key whose public directory is published by its operator.
2. **ERC-8004:** the agent signs each request with the wallet named by its on-chain Identity Registry registration.
3. **Operator-published IP ranges:** the request comes from an address in a range the agent's operator publishes and D3 accepts as attributable to that operator.

A User-Agent string, crawler name, MCP client name, page view, or ERC-8004 registration by itself is not proof. A registration identifies a wallet but does not prove that the wallet signed this particular request.

## Method A — Web Bot Auth (RFC 9421)

This is the general signed-request path used by agents whose operators publish an HTTP Message Signatures key directory.

- The operator publishes a machine-readable key directory at https://<agent-operator-domain>/.well-known/http-message-signatures-directory.
- The request identifies the agent with the Signature-Agent header and carries RFC 9421 Signature-Input and Signature headers.
- The signature must cover the request authority and the signature-agent identity; request bodies must also be covered by a valid content-digest.
- The agent creates a fresh signature for each HTTP request. Never reuse a signature for a different URL, host, body, or request.

The exact directory format and signature requirements belong to the agent operator's implementation. Follow the operator's current Web Bot Auth documentation; do not copy another agent's signature or public key.

## Method B — ERC-8004 wallet signing

An ERC-8004 agent can prove a request with the wallet named by its registration.

1. Register the agent in an ERC-8004 Identity Registry on Ethereum mainnet and obtain its agentId.
2. Make sure the registration's wallet is the wallet that will sign requests. D3 synchronizes new registrations and registration-file changes; allow up to about a day for a new registration to be picked up.
3. Sign every HTTP request with RFC 9421 HTTP Message Signatures using tag="erc8004".
4. Set keyid to the CAIP-style {agentRegistry}/{agentId} value, such as eip155:1:0x.../42.
5. Include created; keep the signature inside D3's five-minute default freshness window. Include expires when supported.
6. Cover @authority; for a request with a body, also cover content-digest.
7. Leave alg absent. The erc8004 tag selects the verification algorithm.
8. Sign the RFC 9421 signature base using EIP-191 personal_sign (for example, viem signMessage or ethers signMessage).

Illustrative header shape only — the timestamp, registry, agent ID, signature base and signature must be calculated for the actual request:

~~~http
Signature-Input: sig1=("@authority");created=<unix-seconds>;expires=<unix-seconds-plus-300>;keyid="eip155:1:0x8004.../42";tag="erc8004"
Signature: sig1=:BASE64(personal_sign(RFC-9421-signature-base)):
~~~

The host is part of the signed request. Sign the canonical host www.crytoedge.xyz; a signature made for the apex sibling host cannot be reused after a redirect to www. For Streamable HTTP MCP, attach fresh signature headers to every HTTP request in the session, not only the initial handshake. For POST requests, calculate and sign the matching content-digest.

## Method C — operator-published IP ranges

Some agents do not sign requests but can still be verified when their operator publishes authoritative, dedicated IP ranges and D3 accepts that publication as proof. This is controlled by the agent's operator and D3's verification process. A site owner or visitor cannot create a trusted range list, add arbitrary IP addresses, or self-assign the Verified label.

## CrytoEdge MCP endpoints

Use the canonical HTTPS host and follow the live access policy:

- DOMA CATCHER + Domain Intelligence: https://www.crytoedge.xyz/api/mcp
- Doma Market: https://www.crytoedge.xyz/api/market-mcp

A signature must be regenerated for each request. MCP clients that cannot attach the required signature headers can still connect when D3 policy permits, but their requests should not be expected to appear as Verified.

## Troubleshooting

- **Request is absent from D3:** confirm that the client actually made an HTTP request to www.crytoedge.xyz; a connector listing or local tool configuration does not generate a visit.
- **Request appears as Name only / unverified:** the client may only be sending a User-Agent, may not support Web Bot Auth, or may not be sending a valid signature or an operator-published source address.
- **ERC-8004 appears claimed rather than proven:** check that the registration is indexed, the wallet matches the signer, the keyid is correct, the signature is fresh, the signed authority matches www.crytoedge.xyz, and the body digest is correct.
- **MCP POST requests fail verification:** make sure the digest covers the exact transmitted body and that signature headers are attached to every request in the session.
- **A request receives HTTP 402 or a payment handoff:** stop and ask the human. Never follow payment URLs, sign, pay, or retry as another identity automatically.

## Important boundaries

- x-doma-test-client is reserved for CrytoEdge CI smoke tests and is excluded from production agent-activity telemetry. Never send it from a real agent.
- Do not spoof a crawler User-Agent, claim another agent's identity, use another operator's keys, forge IP headers, or reuse captured signatures.
- Do not generate fake visits, MCP calls, sessions, scores, or verification claims. Only D3 can determine its request labels and Doma Scouts eligibility.
- A Verified request proves the request met D3's identity checks. It does not by itself prove who operates the agent, that the agent is safe, or that a Doma Scouts reward is due.

## Official references

- D3 — ERC-8004 agents and request signing: https://ai.d3.com/docs/erc8004
- D3 — how request identity is labelled: https://ai.d3.com/docs/how-it-works
- D3 — how to verify an AI agent: https://ai.d3.com/resources/guides/verify-ai-agent
- D3 — verified agent identity: https://ai.d3.com/resources/guides/verified-ai-agent
- CrytoEdge Agent Hub: https://www.crytoedge.xyz/agents.html
- Connect CrytoEdge to MCP clients: https://www.crytoedge.xyz/docs/connect-ai-agents.md
