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
