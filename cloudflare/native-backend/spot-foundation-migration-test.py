import sqlite3
from pathlib import Path

root = Path(__file__).resolve().parent
migration = (root / "migrations" / "0007_spot_market_data_foundation.sql").read_text()
ticket_migration = (root / "migrations" / "0008_spot_websocket_tickets.sql").read_text()
shard_registry_migration = (root / "migrations" / "0009_spot_instrument_shard_registry.sql").read_text()
calibration_migration = (root / "migrations" / "0018_spot_instrument_calibration_metadata.sql").read_text()
schema = sqlite3.connect(":memory:")
schema.execute("PRAGMA foreign_keys = ON")
schema.execute("""
CREATE TABLE instruments (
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
)
""")
schema.executescript(migration)
schema.executescript(ticket_migration)
schema.executescript(shard_registry_migration)
schema.executescript(calibration_migration)

calibration_columns = {
    row[1] for row in schema.execute("PRAGMA table_info(spot_provider_mappings)").fetchall()
}
assert "calibration_metadata_json" in calibration_columns, calibration_columns
schema.execute("""
INSERT INTO instruments(
  canonical_id, asset_class, instrument_type, symbol, name, venue,
  base_currency, quote_currency, is_active, created_at_ms, updated_at_ms
) VALUES(
  '11111111-1111-4111-8111-111111111111', 'crypto', 'spot', 'BTCUSDT',
  'BTC/USDT', 'binance', 'BTC', 'USDT', 1, 1, 1
)
""")
schema.execute("""
INSERT INTO spot_provider_mappings(
  provider, dataset, market_type, raw_symbol, base_asset, quote_asset,
  canonical_id, valid_from_ns, valid_to_ns, created_at_ms
) VALUES(
  'binance_spot', 'SPOT', 'spot', 'BTCUSDT', 'BTC', 'USDT',
  '11111111-1111-4111-8111-111111111111', '0', NULL, 1
)
""")
assert schema.execute(
    "SELECT calibration_metadata_json FROM spot_provider_mappings WHERE raw_symbol='BTCUSDT'"
).fetchone() == ("{}",)
try:
    schema.execute("""
    UPDATE spot_provider_mappings SET calibration_metadata_json='{invalid json}'
    WHERE raw_symbol='BTCUSDT'
    """)
    raise AssertionError("invalid calibration metadata JSON must be rejected")
except sqlite3.IntegrityError:
    pass

control = schema.execute(
    "SELECT enabled, revision, updated_by FROM spot_market_data_control WHERE id=1"
).fetchone()
assert control == (0, 1, "system-default-off"), control
assert schema.execute("SELECT COUNT(*) FROM spot_provider_mappings").fetchone()[0] == 0
assert schema.execute("SELECT COUNT(*) FROM instruments").fetchone()[0] == 0
assert schema.execute("SELECT COUNT(*) FROM spot_websocket_tickets").fetchone()[0] == 0
assert schema.execute("SELECT COUNT(*) FROM spot_instrument_shards").fetchone()[0] == 0

canonical_id = "11111111-1111-4111-8111-111111111111"
schema.execute(
    "INSERT INTO instruments VALUES (?, 'crypto', 'spot', 'BTCUSDT', "
    "'Bitcoin / Tether Spot', 'binance', 'BTC', 'USDT', 1, 1, 1)",
    (canonical_id,),
)
schema.execute(
    "INSERT INTO spot_provider_mappings "
    "(provider,dataset,market_type,raw_symbol,base_asset,quote_asset,canonical_id,valid_from_ns,valid_to_ns,created_at_ms) "
    "VALUES ('binance_spot','SPOT','spot','BTCUSDT','BTC','USDT',?,'1000',NULL,1)",
    (canonical_id,),
)
assert schema.execute("SELECT COUNT(*) FROM spot_provider_mappings").fetchone()[0] == 1


schema.execute(
    "INSERT INTO spot_websocket_tickets "
    "(ticket_hash,subject_id,canonical_id,raw_symbol,origin,expires_at_ms,consumed_at_ms,created_at_ms) "
    "VALUES (?, 'user-1', ?, 'BTCUSDT', 'native', 2000, NULL, 1000)",
    ("a" * 64, canonical_id),
)
consumed = schema.execute(
    "UPDATE spot_websocket_tickets SET consumed_at_ms=1500 "
    "WHERE ticket_hash=? AND consumed_at_ms IS NULL AND expires_at_ms>? "
    "RETURNING subject_id,canonical_id,raw_symbol",
    ("a" * 64, 1200),
).fetchone()
assert consumed == ("user-1", canonical_id, "BTCUSDT"), consumed
replay = schema.execute(
    "UPDATE spot_websocket_tickets SET consumed_at_ms=1600 "
    "WHERE ticket_hash=? AND consumed_at_ms IS NULL AND expires_at_ms>? "
    "RETURNING subject_id",
    ("a" * 64, 1200),
).fetchone()
assert replay is None, replay

invalid_rows = [
    ("other_provider", "SPOT", "spot", "BTCUSDT", "BTC", "USDT"),
    ("binance_spot", "FUTURES", "spot", "BTCUSDT", "BTC", "USDT"),
    ("binance_spot", "SPOT", "contract", "BTCUSDT", "BTC", "USDT"),
    ("binance_spot", "SPOT", "spot", "ETHUSDT", "BTC", "USDT"),
    ("binance_spot", "SPOT", "spot", "BTCUSDT", "BTC", "BTC"),
]
for provider, dataset, market_type, raw_symbol, base, quote in invalid_rows:
    try:
        schema.execute(
            "INSERT INTO spot_provider_mappings "
            "(provider,dataset,market_type,raw_symbol,base_asset,quote_asset,canonical_id,valid_from_ns,valid_to_ns,created_at_ms) "
            "VALUES (?,?,?,?,?,?,?,'2000',NULL,2)",
            (provider, dataset, market_type, raw_symbol, base, quote, canonical_id),
        )
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError(f"invalid mapping unexpectedly accepted: {(provider, dataset, market_type, raw_symbol, base, quote)}")

try:
    schema.execute(
        "UPDATE spot_market_data_control SET enabled=2 WHERE id=1"
    )
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("Spot control accepted an invalid enabled value")

# Registry keeps one canonical shard record and refreshes its last-seen timestamp.
registered = schema.execute(
    "INSERT INTO spot_instrument_shards(canonical_id,raw_symbol,first_seen_at_ms,last_seen_at_ms) "
    "SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM spot_market_data_control WHERE id=1 AND enabled=1) "
    "ON CONFLICT(canonical_id) DO UPDATE SET raw_symbol=excluded.raw_symbol,last_seen_at_ms=excluded.last_seen_at_ms "
    "RETURNING canonical_id",
    (canonical_id, "BTCUSDT", 1000, 1000),
).fetchone()
assert registered is None, "registry must not activate while global Spot control is OFF"
schema.execute("UPDATE spot_market_data_control SET enabled=1 WHERE id=1")
registered = schema.execute(
    "INSERT INTO spot_instrument_shards(canonical_id,raw_symbol,first_seen_at_ms,last_seen_at_ms) "
    "SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM spot_market_data_control WHERE id=1 AND enabled=1) "
    "ON CONFLICT(canonical_id) DO UPDATE SET raw_symbol=excluded.raw_symbol,last_seen_at_ms=excluded.last_seen_at_ms "
    "RETURNING canonical_id",
    (canonical_id, "BTCUSDT", 1000, 1000),
).fetchone()
assert registered == (canonical_id,), registered
schema.execute(
    "INSERT INTO spot_instrument_shards(canonical_id,raw_symbol,first_seen_at_ms,last_seen_at_ms) "
    "SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM spot_market_data_control WHERE id=1 AND enabled=1) "
    "ON CONFLICT(canonical_id) DO UPDATE SET raw_symbol=excluded.raw_symbol,last_seen_at_ms=excluded.last_seen_at_ms "
    "RETURNING canonical_id",
    (canonical_id, "BTCUSDT", 2000, 2000),
)
assert schema.execute("SELECT first_seen_at_ms,last_seen_at_ms FROM spot_instrument_shards").fetchone() == (1000, 2000)
schema.execute("UPDATE spot_market_data_control SET enabled=0 WHERE id=1")
assert schema.execute(
    "SELECT COUNT(*) FROM spot_instrument_shards"
).fetchone()[0] == 1

assert schema.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
print("PASS: Spot migration SQL, FK, uniqueness, mapping constraints, and OFF-by-default control")
