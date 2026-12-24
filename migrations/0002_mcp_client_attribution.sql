-- PREPARED ONLY — do not apply to production until explicitly approved.
-- Adds MCP client attribution without collecting IP addresses.
-- Apply once to the production D1 database during an approved release.

ALTER TABLE agent_activity ADD COLUMN client_name TEXT;
ALTER TABLE agent_activity ADD COLUMN user_agent TEXT;

CREATE TABLE IF NOT EXISTS mcp_client_sessions (
  session_hash TEXT PRIMARY KEY,
  client_name TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_agent_activity_source_created
  ON agent_activity(source, created_at);

CREATE INDEX IF NOT EXISTS idx_agent_activity_tool_created
  ON agent_activity(tool_name, created_at);
