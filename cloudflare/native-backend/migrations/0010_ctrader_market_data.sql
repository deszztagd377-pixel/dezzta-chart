CREATE TABLE IF NOT EXISTS ctrader_market_data_control (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  revision INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT
);
INSERT OR IGNORE INTO ctrader_market_data_control(id, enabled, revision, updated_at_ms, updated_by)
VALUES (1, 0, 0, 0, NULL);

CREATE TABLE IF NOT EXISTS ctrader_websocket_tickets (
  ticket_hash TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
  raw_symbol TEXT NOT NULL,
  origin TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  consumed_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL,
  CHECK(length(ticket_hash) = 64),
  CHECK(length(raw_symbol) BETWEEN 1 AND 32)
);
CREATE INDEX IF NOT EXISTS ctrader_websocket_tickets_expiry
  ON ctrader_websocket_tickets(expires_at_ms);
