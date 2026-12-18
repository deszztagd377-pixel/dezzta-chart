CREATE TABLE IF NOT EXISTS account_market_data_daily_quota (
  day_utc TEXT PRIMARY KEY NOT NULL,
  reserved_request_units INTEGER NOT NULL DEFAULT 0 CHECK (reserved_request_units >= 0),
  reserved_active_ms INTEGER NOT NULL DEFAULT 0 CHECK (reserved_active_ms >= 0),
  exhausted INTEGER NOT NULL DEFAULT 0 CHECK (exhausted IN (0, 1)),
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
