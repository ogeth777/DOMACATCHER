# Sprint Notes — Agent Acquisition Release Readiness

PR #19 (`arena/69a7214f-domacatcher`, base `main`), head `739cb91`, OPEN.
6 commits this sprint: `3afa516` (CI fix), `f0edf34` (discovery consistency),
`d466cb1` (market MCP + annotations + compat tests), `279749d` (Agent Hub),
`16d62d1` (skills/discovery test wiring), `739cb91` (deploy allowlist).
`package-lock.json` intentionally untracked.
Full `npm run test:intelligence` = 19/19 PASS, exit 0.
Protected files `game.js`, `mcp-tools.json`, `llms-install.md` unchanged vs base `10a71ba`.
Live URL verification blocked by sandbox egress (SL_ERROR_SYSCALL); delegated to CI job.
MCP Registry publisher binary unreachable (release-assets host blocked); server.json structurally valid.
