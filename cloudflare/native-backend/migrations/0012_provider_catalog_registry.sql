-- Unified provider catalogue registry for Binance Spot, BIQUOTE and cTrader.
-- This migration stores provider identity/mapping metadata only. It never enables
-- market-data controls, creates WebSocket tickets, or starts provider sessions.

CREATE TABLE IF NOT EXISTS provider_catalog_sync_state (
  provider TEXT NOT NULL CHECK (provider IN ('binance_spot', 'biquote', 'ctrader_open_api')),
  dataset TEXT NOT NULL,
  sync_state TEXT NOT NULL DEFAULT 'pending'
    CHECK (sync_state IN ('pending', 'ready', 'blocked', 'failed')),
  item_count INTEGER NOT NULL DEFAULT 0 CHECK (item_count >= 0),
  source_version TEXT,
  content_hash TEXT,
  last_attempt_at_ms INTEGER,
  last_success_at_ms INTEGER,
  last_error_code TEXT,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY (provider, dataset),
  CHECK (
    (sync_state = 'ready' AND last_success_at_ms IS NOT NULL AND item_count > 0)
    OR sync_state <> 'ready'
  )
);

INSERT OR IGNORE INTO provider_catalog_sync_state
  (provider, dataset, sync_state, item_count, updated_at_ms)
VALUES
  ('binance_spot', 'SPOT', 'pending', 0, 0),
  ('biquote', 'INDICATIVE', 'pending', 0, 0),
  ('ctrader_open_api', 'SPOT_AND_DEPTH', 'pending', 0, 0);

CREATE TABLE IF NOT EXISTS ctrader_provider_mappings (
  provider TEXT NOT NULL DEFAULT 'ctrader_open_api'
    CHECK (provider = 'ctrader_open_api'),
  dataset TEXT NOT NULL DEFAULT 'SPOT_AND_DEPTH'
    CHECK (dataset = 'SPOT_AND_DEPTH'),
  broker_account_key TEXT NOT NULL,
  symbol_id TEXT NOT NULL,
  raw_symbol TEXT NOT NULL,
  asset_class TEXT NOT NULL,
  instrument_type TEXT NOT NULL,
  base_currency TEXT,
  quote_currency TEXT,
  digits INTEGER NOT NULL CHECK (digits BETWEEN 0 AND 12),
  canonical_id TEXT NOT NULL REFERENCES instruments(canonical_id),
  valid_from_ns TEXT NOT NULL,
  valid_to_ns TEXT,
  created_at_ms INTEGER NOT NULL,
  PRIMARY KEY (provider, dataset, broker_account_key, symbol_id, valid_from_ns),
  CHECK (length(broker_account_key) BETWEEN 16 AND 128),
  CHECK (length(symbol_id) BETWEEN 1 AND 32),
  CHECK (length(raw_symbol) BETWEEN 1 AND 64),
  CHECK (valid_to_ns IS NULL OR valid_to_ns > valid_from_ns)
);

CREATE INDEX IF NOT EXISTS ctrader_provider_mapping_symbol_lookup
  ON ctrader_provider_mappings(provider, dataset, broker_account_key, raw_symbol, valid_from_ns DESC);

CREATE INDEX IF NOT EXISTS ctrader_provider_mapping_canonical_lookup
  ON ctrader_provider_mappings(canonical_id, valid_from_ns DESC);
