-- Persistent inventory of canonical Spot shards that have ever been activated.
-- Rows are intentionally retained so owner shutdown can enumerate every shard,
-- including currently idle or previously active Durable Objects.
CREATE TABLE IF NOT EXISTS spot_instrument_shards (
  canonical_id TEXT PRIMARY KEY REFERENCES instruments(canonical_id),
  raw_symbol TEXT NOT NULL,
  first_seen_at_ms INTEGER NOT NULL,
  last_seen_at_ms INTEGER NOT NULL,
  CHECK(length(raw_symbol) BETWEEN 5 AND 24)
);
CREATE INDEX IF NOT EXISTS spot_instrument_shards_last_seen
  ON spot_instrument_shards(last_seen_at_ms DESC);
