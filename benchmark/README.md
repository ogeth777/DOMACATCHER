# DOMA-Bench — open benchmark for the CrytoEdge MCP server

DOMA-Bench measures how well an AI agent can use the live CrytoEdge MCP
server (`https://www.crytoedge.xyz/api/mcp`, Streamable HTTP, server version
1.7.0, 20 read-only tools) to answer realistic user requests.

- **50 tasks** in [`doma-bench-tasks.json`](./doma-bench-tasks.json), five
  categories × 10 tasks: `dns-audit`, `rdap-snapshots`, `domain-catalog`,
  `knowledge-vault`, `daily-challenge-missions`.
- Each task has an `id`, a `category`, a user-style `prompt` (deliberately
  **without tool names** — the agent must discover tools via `tools/list`),
  and `claims`: atomic facts a correct answer must contain.
- The server is read-only. If it returns **HTTP 402** (D3 policy gate), stop
  immediately, count the task as blocked/error, and never pay, sign, or
  follow payment links.

## Scoring

Per task, grade the agent's final answer against its `claims`:

- **Coverage** = (claims satisfied) / (total claims for the task).
- **Task passed** if coverage **≥ 0.75** (75%).
- **Pass rate** = passed tasks / 50.
- Count every MCP tool call the agent makes (`tool_calls`) and every failed
  or errored call (`errors`).

Claims were grounded at authoring time in live tool outputs (verified by the
repository's production smoke tests) and in the repo mirrors of production
data (`domain-catalog.js`, the Knowledge Vault index, `agent-challenge.json`).
They are phrased so a grader can re-check them against live output on grading
day — e.g. daily-challenge tasks are graded on *today's* UTC date, task, and
focus domain. If production data changes (catalog, vault, challenge rules),
claims must be refreshed before comparing scores across versions.

## How to run all 50 tasks with your agent

### 1. Connect the agent to the MCP server

Endpoint (Streamable HTTP): `https://www.crytoedge.xyz/api/mcp`

- **Claude Code:** `claude mcp add --transport http crytoedge https://www.crytoedge.xyz/api/mcp`
- **Cursor:** Settings → MCP → Add new MCP server, URL
  `https://www.crytoedge.xyz/api/mcp`, type `streamable-http`.
- **Cline:** MCP Servers → Configure → add a remote server
  `{ "url": "https://www.crytoedge.xyz/api/mcp", "type": "streamable-http" }`
  (adapt to your Cline version's remote-server format).
- **ChatGPT (custom connector):** Settings → Apps/Connectors → add a custom
  connector with the URL above (availability depends on plan/workspace).

Then confirm the connection: run `tools/list` and make one harmless
read-only call (e.g. the game overview tool). A configured connector is not
proof of a working tool call.

### 2. Run the tasks

For each task in `doma-bench-tasks.json`:

1. Start a **fresh session/context** (or clearly delimit the task) so answers
   don't leak between tasks.
2. Paste the task's `prompt` **verbatim** as the user message. Do not add
   tool names or hints.
3. Let the agent finish. Record its **final answer text**, the number of
   **tool calls** it made, and the number of **errors** (failed calls,
   HTTP 402 blocks, parse failures).
4. Grade the final answer claim by claim. A claim counts as covered only if
   the answer actually states it (not merely if the tool returned it).

### 3. Produce `submission.json`

```json
{
  "benchmark": "DOMA-Bench",
  "version": "1.0.0",
  "model": "<your model name/version>",
  "agent_framework": "<Claude Code | Cursor | Cline | ChatGPT connector | ...>",
  "date": "2027-01-01",
  "endpoint": "https://www.crytoedge.xyz/api/mcp",
  "server_version": "1.7.0",
  "total_tasks": 50,
  "passed_tasks": 0,
  "pass_rate": 0.0,
  "tool_calls": 0,
  "errors": 0,
  "tasks": [
    {
      "id": "dns-01",
      "claims_total": 4,
      "claims_covered": 4,
      "coverage": 1.0,
      "passed": true,
      "tool_calls": 2,
      "error": null
    }
  ]
}
```

Required fields: `model`, `agent_framework`, `date`, `pass_rate`,
`tool_calls`, `errors` (totals). The per-task `tasks` array is strongly
recommended so maintainers can verify coverage math. All values above the
per-task example are placeholders — replace with your measured results.

### 4. Submit

Open a pull request adding your file as
`benchmark/submissions/<model-slug>-<YYYY-MM-DD>.json`. Maintainers verify
the format and append the result to [`leaderboard.md`](./leaderboard.md).

## Notes

- Tasks never require writes, wallets, signing, or payments. All 20 tools
  are read-only; a task that "cannot be done" should still be answered
  honestly from read-only evidence.
- Prompts may mention real domains (example.com, google.com, …) and real
  catalog/vault content. Answers that invent records, points, articles, or
  gameplay results will fail the corresponding claims.
- Server card for orientation: https://www.crytoedge.xyz/.well-known/mcp/server-card.json
