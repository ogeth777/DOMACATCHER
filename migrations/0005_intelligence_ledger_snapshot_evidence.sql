-- Intelligence Ledger v1.2: preserve each facet's evidence with its snapshot.
CREATE TABLE IF NOT EXISTS intel_snapshot_evidence (
  snapshot_id TEXT NOT NULL REFERENCES intel_snapshots(snapshot_id) ON DELETE CASCADE,
  observation_id TEXT NOT NULL REFERENCES intel_observations(id) ON DELETE CASCADE,
  PRIMARY KEY(snapshot_id, observation_id)
);
CREATE INDEX IF NOT EXISTS intel_snapshot_evidence_observation_idx ON intel_snapshot_evidence(observation_id, snapshot_id);
