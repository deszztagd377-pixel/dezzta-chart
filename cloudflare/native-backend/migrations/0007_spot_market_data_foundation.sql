-- Binance Spot identity/mapping foundation. No seed rows and no provider ingest.
-- Existing OHLCV contract mappings remain derivatives-only.
CREATE TABLE IF NOT EXISTS spot_provider_mappings (
  provider TEXT NOT NULL CHECK (provider = 'binance_spot'),
  dataset TEXT NOT NULL CHECK (dataset = 'SPOT'),
  market_type TEXT NOT NULL CHECK (market_type = 'spot'),
  raw_symbol TEXT NOT NULL,
  base_asset TEXT NOT NULL,
  quote_asset TEXT NOT NULL,
  canonical_id TEXT NOT NULL REFERENCES instruments(canonical_id),
  valid_from_ns TEXT NOT NULL,
  valid_to_ns TEXT,
  created_at_ms INTEGER NOT NULL,
  PRIMARY KEY(provider, dataset, raw_symbol, valid_from_ns),
  CHECK(raw_symbol = base_asset || quote_asset),
  CHECK(base_asset <> quote_asset),
  CHECK(valid_to_ns IS NULL OR valid_to_ns > valid_from_ns)
);
CREATE INDEX IF NOT EXISTS spot_provider_mapping_lookup
  ON spot_provider_mappings(provider, dataset, raw_symbol, valid_from_ns DESC);

CREATE TABLE IF NOT EXISTS spot_market_data_control (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  revision INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  updated_by TEXT NOT NULL
);
INSERT OR IGNORE INTO spot_market_data_control
  (id, enabled, revision, updated_at_ms, updated_by)
VALUES (1, 0, 1, 0, 'system-default-off');
