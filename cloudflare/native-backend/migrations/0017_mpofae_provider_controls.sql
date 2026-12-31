-- Expand account-scoped controls and provider catalogue state for the fixed MPOFAE roster.
-- New provider feeds and the MPOFAE global master remain OFF until explicit opt-in,
-- live protocol verification, and provider redistribution rights are approved.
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

CREATE TABLE provider_catalog_sync_state_new (
  provider TEXT NOT NULL CHECK (provider IN (
    'binance_spot', 'binance_perpetual', 'biquote',
    'lighter', 'strike_finance', 'alcor_exchange', 'hibachi',
    'ctrader_open_api'
  )),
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
  last_error_detail TEXT
    CHECK (last_error_detail IS NULL OR length(last_error_detail) <= 2048),
  PRIMARY KEY (provider, dataset),
  CHECK (
    (sync_state = 'ready' AND last_success_at_ms IS NOT NULL AND item_count > 0)
    OR sync_state <> 'ready'
  )
);

INSERT INTO provider_catalog_sync_state_new
  (provider, dataset, sync_state, item_count, source_version, content_hash,
   last_attempt_at_ms, last_success_at_ms, last_error_code, updated_at_ms, last_error_detail)
SELECT provider, dataset, sync_state, item_count, source_version, content_hash,
       last_attempt_at_ms, last_success_at_ms, last_error_code, updated_at_ms, last_error_detail
FROM provider_catalog_sync_state;

DROP TABLE provider_catalog_sync_state;
ALTER TABLE provider_catalog_sync_state_new RENAME TO provider_catalog_sync_state;

INSERT OR IGNORE INTO provider_catalog_sync_state
  (provider, dataset, sync_state, item_count, last_error_code, updated_at_ms, last_error_detail)
VALUES
  ('lighter', 'L2_AND_TRADES', 'blocked', 0, 'rights_verification_required', unixepoch() * 1000, 'Public API access is not redistribution approval.'),
  ('strike_finance', 'MBO_L3', 'blocked', 0, 'rights_verification_required', unixepoch() * 1000, 'Public L3 access is not redistribution approval.'),
  ('alcor_exchange', 'MBO_L3', 'blocked', 0, 'rights_verification_required', unixepoch() * 1000, 'Public DEX book access is not redistribution approval.'),
  ('hibachi', 'L2_AND_TRADES', 'blocked', 0, 'rights_verification_required', unixepoch() * 1000, 'Public market-data access is not redistribution approval.');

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

CREATE TABLE IF NOT EXISTS mpofae_websocket_tickets (
  ticket_hash TEXT PRIMARY KEY CHECK (length(ticket_hash) = 64),
  subject_id TEXT NOT NULL,
  canonical_id TEXT NOT NULL REFERENCES instruments(canonical_id),
  providers_json TEXT NOT NULL CHECK (json_valid(providers_json) AND length(providers_json) <= 512),
  origin TEXT NOT NULL CHECK (length(origin) BETWEEN 1 AND 512),
  issued_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  consumed_at_ms INTEGER,
  CHECK (expires_at_ms > issued_at_ms)
);
CREATE INDEX IF NOT EXISTS mpofae_websocket_tickets_subject_expiry
  ON mpofae_websocket_tickets(subject_id, expires_at_ms);
