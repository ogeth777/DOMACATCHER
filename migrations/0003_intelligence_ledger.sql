-- CrytoEdge Intelligence Ledger v1.
-- Isolated from game leaderboard, Doma World and Agent Activity databases.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS intel_entities (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('domain','market_metric')),
  canonical_key TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  tracking_enabled INTEGER NOT NULL DEFAULT 0 CHECK (tracking_enabled IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS intel_observations (
  id TEXT PRIMARY KEY,
  entity_id TEXT NOT NULL REFERENCES intel_entities(id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK (source IN ('dns','rdap','dns_security','doma_market')),
  facet TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok','partial','unavailable')),
  observed_at TEXT NOT NULL,
  source_updated_at TEXT,
  payload_hash TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  collector_version TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(entity_id, source, facet, payload_hash)
);
CREATE INDEX IF NOT EXISTS intel_observations_entity_time_idx ON intel_observations(entity_id, observed_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS intel_observations_source_facet_idx ON intel_observations(source, facet, observed_at DESC);

CREATE TABLE IF NOT EXISTS intel_current_state (
  entity_id TEXT NOT NULL REFERENCES intel_entities(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  facet TEXT NOT NULL,
  observation_id TEXT REFERENCES intel_observations(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('ok','partial','unavailable')),
  last_checked_at TEXT NOT NULL,
  last_success_at TEXT,
  checked_count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(entity_id, source, facet)
);

CREATE TABLE IF NOT EXISTS intel_snapshots (
  snapshot_id TEXT PRIMARY KEY,
  entity_id TEXT NOT NULL REFERENCES intel_entities(id) ON DELETE CASCADE,
  captured_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok','partial','unavailable')),
  dns_observation_id TEXT REFERENCES intel_observations(id) ON DELETE SET NULL,
  rdap_observation_id TEXT REFERENCES intel_observations(id) ON DELETE SET NULL,
  security_observation_id TEXT REFERENCES intel_observations(id) ON DELETE SET NULL,
  coverage_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS intel_snapshots_entity_time_idx ON intel_snapshots(entity_id, captured_at DESC);

CREATE TABLE IF NOT EXISTS intel_change_events (
  event_id TEXT PRIMARY KEY,
  entity_id TEXT NOT NULL REFERENCES intel_entities(id) ON DELETE CASCADE,
  facet TEXT NOT NULL,
  event_type TEXT NOT NULL,
  previous_observation_id TEXT REFERENCES intel_observations(id) ON DELETE SET NULL,
  current_observation_id TEXT NOT NULL REFERENCES intel_observations(id) ON DELETE CASCADE,
  detected_at TEXT NOT NULL,
  rule_version TEXT NOT NULL,
  details_json TEXT NOT NULL,
  UNIQUE(entity_id, facet, event_type, current_observation_id)
);
CREATE INDEX IF NOT EXISTS intel_change_events_entity_time_idx ON intel_change_events(entity_id, detected_at DESC, event_id DESC);

CREATE TABLE IF NOT EXISTS intel_collector_runs (
  run_id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('running','ok','partial','failed')),
  attempted INTEGER NOT NULL DEFAULT 0,
  succeeded INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  cursor TEXT,
  details_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS intel_collector_runs_source_time_idx ON intel_collector_runs(source, started_at DESC);

CREATE TABLE IF NOT EXISTS intel_tracked_domains (
  domain TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  created_at TEXT NOT NULL,
  last_checked_at TEXT,
  next_check_at TEXT NOT NULL,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  last_status TEXT NOT NULL DEFAULT 'pending',
  last_error_code TEXT
);
CREATE INDEX IF NOT EXISTS intel_tracked_domains_due_idx ON intel_tracked_domains(enabled, next_check_at, domain);

CREATE TABLE IF NOT EXISTS intel_rate_limits (
  key_hash TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  request_count INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS intel_daily_limits (
  day TEXT PRIMARY KEY,
  new_domains INTEGER NOT NULL DEFAULT 0,
  checks INTEGER NOT NULL DEFAULT 0
);
