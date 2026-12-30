-- 0006_verified_visits.sql
-- Verified-visit records written by the D3 DNA edge Worker when it makes a
-- "pass" policy decision. The D3 edge Worker is the sole verification
-- authority — this table only stores what D3 has already confirmed.
--
-- Idempotent: safe to re-apply.

CREATE TABLE IF NOT EXISTS verified_visits (
  id            TEXT PRIMARY KEY,
  agent_id      TEXT NOT NULL,
  session_id    TEXT,
  path          TEXT,
  user_agent    TEXT,
  source_host   TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_verified_visits_agent
  ON verified_visits (agent_id, created_at);

CREATE INDEX IF NOT EXISTS idx_verified_visits_created
  ON verified_visits (created_at);
