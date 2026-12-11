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
  canonical_id TEXT PRIMARY KEY NOT NULL REFERENCES instruments(canonical_id),
  updated_at_ms INTEGER NOT NULL
);
