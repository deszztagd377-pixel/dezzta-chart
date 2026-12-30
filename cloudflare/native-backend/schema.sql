PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS instruments (
  canonical_id TEXT PRIMARY KEY NOT NULL,
  asset_class TEXT NOT NULL,
  instrument_type TEXT NOT NULL,
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  venue TEXT NOT NULL,
  base_currency TEXT,
  quote_currency TEXT,
  is_active INTEGER NOT NULL CHECK (is_active IN (0, 1)),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS instruments_canonical_identity
  ON instruments(asset_class, venue, symbol);

CREATE TABLE IF NOT EXISTS provider_symbol_mappings (
  provider TEXT NOT NULL,
  dataset TEXT NOT NULL,
  raw_symbol TEXT NOT NULL,
  canonical_id TEXT NOT NULL REFERENCES instruments(canonical_id),
  valid_from_ns TEXT NOT NULL,
  valid_to_ns TEXT,
  created_at_ms INTEGER NOT NULL,
  PRIMARY KEY(provider, dataset, raw_symbol, valid_from_ns),
  CHECK(valid_to_ns IS NULL OR valid_to_ns > valid_from_ns)
);

CREATE INDEX IF NOT EXISTS provider_symbol_mapping_lookup
  ON provider_symbol_mappings(provider, dataset, raw_symbol, valid_from_ns DESC);

CREATE TABLE IF NOT EXISTS instrument_entitlements (
  subject_id TEXT NOT NULL,
  canonical_id TEXT NOT NULL REFERENCES instruments(canonical_id),
  status TEXT NOT NULL CHECK (status IN ('active', 'revoked')),
  granted_at_ms INTEGER NOT NULL,
  revoked_at_ms INTEGER,
  PRIMARY KEY(subject_id, canonical_id),
  CHECK((status = 'active' AND revoked_at_ms IS NULL) OR
        (status = 'revoked' AND revoked_at_ms IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS instrument_entitlements_subject_status
  ON instrument_entitlements(subject_id, status, canonical_id);

CREATE TABLE IF NOT EXISTS websocket_tickets (
  ticket_hash TEXT PRIMARY KEY NOT NULL,
  subject_id TEXT NOT NULL,
  canonical_id TEXT NOT NULL REFERENCES instruments(canonical_id),
  purpose TEXT NOT NULL CHECK (purpose = 'biquote-quote'),
  origin TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  consumed_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS websocket_tickets_expiry
  ON websocket_tickets(expires_at_ms, consumed_at_ms);

CREATE TABLE IF NOT EXISTS websocket_server_control (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  revision INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  updated_by TEXT NOT NULL
);
INSERT OR IGNORE INTO websocket_server_control
  (id, enabled, revision, updated_at_ms, updated_by)
VALUES (1, 0, 1, 0, 'system-default-off');

CREATE TABLE IF NOT EXISTS active_quote_hubs (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  canonical_id TEXT NOT NULL UNIQUE REFERENCES instruments(canonical_id),
  updated_at_ms INTEGER NOT NULL,
  lease_token TEXT NOT NULL DEFAULT ''
);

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

-- Single-use, short-lived tickets for authenticated Binance Spot downstream WSS.
-- Single-use, short-lived tickets for authenticated Binance Spot downstream WSS.
-- No tickets are seeded; market-data control remains OFF by default.
CREATE TABLE IF NOT EXISTS spot_websocket_tickets (
  ticket_hash TEXT PRIMARY KEY NOT NULL,
  subject_id TEXT NOT NULL,
  canonical_id TEXT NOT NULL REFERENCES instruments(canonical_id),
  raw_symbol TEXT NOT NULL,
  origin TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  consumed_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS spot_websocket_tickets_expiry
  ON spot_websocket_tickets(expires_at_ms, consumed_at_ms);

-- Shared account-level quota across every provider and Durable Object shard.
-- Per-account operational feed state; absent rows default OFF.
CREATE TABLE IF NOT EXISTS account_market_feed_controls (
  subject_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('binance_spot', 'ctrader_open_api')),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  updated_at_ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(subject_id, provider)
);
CREATE INDEX IF NOT EXISTS account_market_feed_controls_provider_enabled
  ON account_market_feed_controls(provider, enabled, updated_at_ms);

CREATE TABLE IF NOT EXISTS account_market_data_daily_quota (
  day_utc TEXT PRIMARY KEY NOT NULL,
  reserved_request_units INTEGER NOT NULL DEFAULT 0 CHECK (reserved_request_units >= 0),
  reserved_active_ms INTEGER NOT NULL DEFAULT 0 CHECK (reserved_active_ms >= 0),
  exhausted INTEGER NOT NULL DEFAULT 0 CHECK (exhausted IN (0, 1)),
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
