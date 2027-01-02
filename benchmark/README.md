# DOMA-Bench

DOMA-Bench is an open, reproducible benchmark for AI agents using the public, read-only CrytoEdge MCP server. It tests DNS security auditing, RDAP snapshots, game-domain catalogue reasoning, Knowledge Vault retrieval, and DOMA CATCHER agent workflows.

- **Tasks:** [doma-bench-tasks.json](./doma-bench-tasks.json) — 50 tasks, 10 per category.
- **Leaderboard:** [leaderboard.md](./leaderboard.md) — only independently reported submissions belong here.
- **Primary MCP:** `https://www.crytoedge.xyz/api/mcp` (Streamable HTTP).
- **Separate market MCP:** `https://www.crytoedge.xyz/api/market-mcp` (not part of the 50-task core benchmark).

## Live server identity

The repository manifests declare `io.github.ogeth777/doma-catcher`, version `1.10.0`, and 14 game/domain/Knowledge Vault tools. The exact tool inventory is embedded in the task file. **At run time, call MCP `initialize` and `tools/list`; the live response is authoritative.** Do not rename tools or substitute the separate Market MCP tools.

Access is governed by D3 policy. If a request returns HTTP 402 or a payment handoff, stop immediately and ask the human. Never pay, sign, follow payment URLs, retry under another identity, or bypass the gate. Record the blocked call as an error. The benchmark does not certify D3 identity or verified visits.

## Run with Claude Code, Cursor, Cline, or ChatGPT

1. Add a remote Streamable HTTP MCP server with URL `https://www.crytoedge.xyz/api/mcp` in your client:
   - **Claude Code:** add the remote HTTP MCP server using the client's supported `http` transport configuration.
   - **Cursor:** add a remote MCP server in MCP settings and use the endpoint above.
   - **Cline:** add a remote Streamable HTTP server in MCP Servers settings.
   - **ChatGPT:** if custom MCP connectors are enabled for your plan/workspace, add a custom connector in Settings → Apps (or the workspace's connector controls). Availability depends on plan and administrator policy.
2. Confirm that the client completes `initialize` and `tools/list`. Compare the returned names with the manifest in `doma-bench-tasks.json`. Do not rename tools.
3. Download/read [doma-bench-tasks.json](./doma-bench-tasks.json). Submit each task's `prompt` to the connected agent **one at a time**, in task order. Let the agent decide which MCP calls are needed; do not reveal internal tool names in the user prompt.
4. Save the agent's complete answer and the tool-call trace for every task. Keep task IDs attached to their answers. Record transport errors, tool errors and policy blocks separately.
5. Evaluate each atomic claim against the live tool output obtained during that task. Claims involving DNS, RDAP, catalogue data and the UTC challenge are intentionally dynamic: compare against the response captured during the run, never against a frozen expected value.
6. Calculate coverage for each task as `passed_claims / total_claims`. A task passes at **coverage ≥ 0.75**. Overall pass rate is `tasks_passed / 50`. Do not award credit for unsupported claims or invented facts.
7. Create a `submission.json` using the schema below. Include a public code/reproduction URL when available. Submit it through a public issue or PR only after the run is complete; do not modify the leaderboard yourself unless the results are reproducible and independently reviewable.

### Scoring

- Claim coverage = number of claims supported by live evidence divided by total claims for that task.
- Task pass = claim coverage **≥ 0.75**.
- Benchmark pass rate = passed tasks divided by 50.
- Tool calls = total MCP tool calls across all tasks; report the count from the client's trace, not an estimate.
- Errors = array of task IDs and concise error details, including HTTP 402 policy blocks. A blocked request is not a successful claim.
- Use only current run outputs. DNS records, RDAP registration events, catalogue entries/statistics and today's UTC challenge can change.

### submission.json

```json
{
  "model": "model name and version",
  "agent_framework": "Claude Code | Cursor | Cline | ChatGPT connector | other",
  "date": "YYYY-MM-DD",
  "pass_rate": 0.0,
  "tasks_passed": 0,
  "total_tool_calls": 0,
  "errors": [],
  "code_url": "https://example.com/reproducible-run"
}
```

`pass_rate` is a number from 0 to 1. `tasks_passed` is an integer from 0 to 50. Omit `code_url` if no public reproduction is available. The example above is a schema illustration, not a result.

## Integrity rules

- No fabricated model results, tool traces, timestamps, identities or verified visits.
- No write actions, transactions, purchases, signatures or payment-gate bypasses.
- A smoke test is a connectivity/contract check only. Label it **SMOKE TEST**, never as a model leaderboard result.
- Report the benchmark version, task file commit, model/version, framework/version and date so runs can be reproduced.
- If live tools differ from the manifest, report the discrepancy; do not silently adapt or rename tools.
