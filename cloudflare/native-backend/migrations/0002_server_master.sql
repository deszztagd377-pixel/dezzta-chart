-- Enforce a single globally active provider hub.
-- Migration 0001 created a per-canonical-instrument primary key; CREATE TABLE
-- IF NOT EXISTS would leave that old shape unchanged. Rebuild the table so
-- the singleton id constraint is actually applied on upgraded databases.
ALTER TABLE active_quote_hubs RENAME TO active_quote_hubs_legacy;

CREATE TABLE active_quote_hubs (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  canonical_id TEXT NOT NULL UNIQUE REFERENCES instruments(canonical_id),
  updated_at_ms INTEGER NOT NULL
);

INSERT INTO active_quote_hubs (id, canonical_id, updated_at_ms)
SELECT 1, canonical_id, updated_at_ms
FROM active_quote_hubs_legacy
ORDER BY updated_at_ms DESC
LIMIT 1;

DROP TABLE active_quote_hubs_legacy;
