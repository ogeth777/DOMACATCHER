-- PREPARED ONLY — apply to the preview D1 database for validation.
-- Production D1 must not be changed without explicit approval.
-- Stores only the MCP request User-Agent; no IP or client/session identity.

ALTER TABLE agent_activity ADD COLUMN user_agent TEXT;

CREATE INDEX IF NOT EXISTS idx_agent_activity_source_created
  ON agent_activity(source, created_at);

CREATE INDEX IF NOT EXISTS idx_agent_activity_tool_created
  ON agent_activity(tool_name, created_at);
