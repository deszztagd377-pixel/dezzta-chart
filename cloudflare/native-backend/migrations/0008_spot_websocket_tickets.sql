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
