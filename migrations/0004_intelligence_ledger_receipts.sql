-- Intelligence Ledger v1.1: separate stable content digests from per-observation receipts.
ALTER TABLE intel_observations ADD COLUMN content_hash TEXT;
UPDATE intel_observations SET content_hash = payload_hash WHERE content_hash IS NULL;
ALTER TABLE intel_snapshots ADD COLUMN evidence_json TEXT NOT NULL DEFAULT '[]';
CREATE INDEX IF NOT EXISTS intel_observations_content_idx ON intel_observations(entity_id, source, facet, content_hash, observed_at DESC);
