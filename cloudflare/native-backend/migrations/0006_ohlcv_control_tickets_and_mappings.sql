-- Independent OHLCV mapping, one-time tickets and OFF control.
-- No market data or synthetic catalogue is seeded by this migration.
CREATE TABLE IF NOT EXISTS ohlcv_provider_mappings (
  provider TEXT NOT NULL,
  dataset TEXT NOT NULL,
  publisher_id INTEGER NOT NULL CHECK (publisher_id > 0),
  instrument_id INTEGER NOT NULL CHECK (instrument_id > 0),
  raw_symbol TEXT NOT NULL,
  series_type TEXT NOT NULL CHECK (series_type = 'contract'),
  canonical_id TEXT NOT NULL REFERENCES instruments(canonical_id),
  bucket_policy TEXT NOT NULL CHECK (bucket_policy IN ('UTC_LEGACY','UTC_FIXED_V1','CME_SESSION_V1')),
  calendar_id TEXT NOT NULL DEFAULT '',
  calendar_version TEXT NOT NULL DEFAULT '',
  valid_from_ns TEXT NOT NULL,
  valid_to_ns TEXT,
  created_at_ms INTEGER NOT NULL,
  PRIMARY KEY(provider, dataset, publisher_id, instrument_id, valid_from_ns),
  CHECK(valid_to_ns IS NULL OR valid_to_ns > valid_from_ns),
  CHECK((bucket_policy = 'CME_SESSION_V1' AND calendar_id <> '' AND calendar_version <> '') OR
        (bucket_policy <> 'CME_SESSION_V1' AND calendar_id = '' AND calendar_version = ''))
);
CREATE INDEX IF NOT EXISTS ohlcv_provider_mapping_lookup
  ON ohlcv_provider_mappings(provider, dataset, publisher_id, instrument_id, valid_from_ns DESC);

CREATE TABLE IF NOT EXISTS ohlcv_websocket_tickets (
  ticket_hash TEXT PRIMARY KEY NOT NULL,
  subject_id TEXT NOT NULL,
  canonical_id TEXT NOT NULL REFERENCES instruments(canonical_id),
  purpose TEXT NOT NULL CHECK (purpose = 'market-data'),
  origin TEXT NOT NULL,
  series_identity_json TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  consumed_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ohlcv_websocket_tickets_expiry
  ON ohlcv_websocket_tickets(expires_at_ms, consumed_at_ms);

CREATE TABLE IF NOT EXISTS ohlcv_server_control (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  revision INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  updated_by TEXT NOT NULL
);
INSERT OR IGNORE INTO ohlcv_server_control
  (id, enabled, revision, updated_at_ms, updated_by)
VALUES (1, 0, 1, 0, 'system-default-off');
