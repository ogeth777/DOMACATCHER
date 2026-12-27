-- Applied to the production D1 database on 2026-12-27.
-- Supports per-agent activity history, 30-day timelines and mission evidence checks.
-- Safe to re-run: every index is created conditionally.

CREATE INDEX IF NOT EXISTS agent_activity_agent_created_idx
  ON agent_activity(agent_id_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS agent_activity_agent_id_idx
  ON agent_activity(agent_id_hash, id DESC);

CREATE INDEX IF NOT EXISTS agent_activity_mission_evidence_idx
  ON agent_activity(
    agent_id_hash,
    source,
    event_name,
    substr(created_at, 1, 10),
    tool_name
  );

CREATE INDEX IF NOT EXISTS agent_mission_reports_agent_updated_idx
  ON agent_mission_reports(agent_id_hash, utc_day DESC, updated_at DESC);
