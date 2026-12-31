-- Expand per-account feed controls for the fixed six-provider MPOFAE roster.
-- New provider feeds remain OFF until a user explicitly opts in and all provider
-- source/terms/zero-cost gates are verified. cTrader remains only for legacy cleanup.
DROP INDEX IF EXISTS account_market_feed_controls_provider_enabled;

CREATE TABLE account_market_feed_controls_new (
  subject_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN (
    'binance_spot',
    'binance_perpetual',
    'biquote',
    'lighter',
    'strike_finance',
    'alcor_exchange',
    'hibachi',
    'ctrader_open_api'
  )),
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  revision INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY(subject_id, provider)
);

INSERT INTO account_market_feed_controls_new
  (subject_id, provider, enabled, revision, updated_at_ms)
SELECT subject_id, provider, enabled, revision, updated_at_ms
FROM account_market_feed_controls;

DROP TABLE account_market_feed_controls;
ALTER TABLE account_market_feed_controls_new RENAME TO account_market_feed_controls;

CREATE INDEX account_market_feed_controls_provider_enabled
  ON account_market_feed_controls(provider, enabled, subject_id);

CREATE TABLE IF NOT EXISTS mpofae_market_data_control (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  revision INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  updated_by TEXT NOT NULL
);
INSERT OR IGNORE INTO mpofae_market_data_control
  (id, enabled, revision, updated_at_ms, updated_by)
VALUES (1, 0, 1, 0, 'system-default-off');

CREATE TABLE IF NOT EXISTS provider_instrument_mappings (
  provider TEXT NOT NULL CHECK (provider IN (
    'lighter', 'strike_finance', 'alcor_exchange', 'hibachi'
  )),
  canonical_id TEXT NOT NULL REFERENCES instruments(canonical_id),
  provider_market_id TEXT,
  provider_symbol TEXT NOT NULL,
  market_type TEXT NOT NULL,
  venue TEXT NOT NULL,
  sequence_mode TEXT NOT NULL CHECK (sequence_mode IN (
    'begin_sequence', 'consecutive', 'none'
  )),
  status TEXT NOT NULL DEFAULT 'unavailable' CHECK (status IN (
    'active', 'unavailable', 'blocked'
  )),
  valid_from_ns TEXT NOT NULL,
  valid_to_ns TEXT,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY(provider, canonical_id, valid_from_ns),
  CHECK(valid_to_ns IS NULL OR valid_to_ns > valid_from_ns),
  CHECK(length(provider_symbol) BETWEEN 1 AND 96),
  CHECK(length(venue) BETWEEN 1 AND 96)
);
CREATE INDEX IF NOT EXISTS provider_instrument_mapping_lookup
  ON provider_instrument_mappings(provider, canonical_id, status, valid_from_ns DESC);
