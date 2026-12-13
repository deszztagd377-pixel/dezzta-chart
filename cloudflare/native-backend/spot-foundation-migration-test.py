import sqlite3
from pathlib import Path

root = Path(__file__).resolve().parent
migration = (root / "migrations" / "0007_spot_market_data_foundation.sql").read_text()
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

control = schema.execute(
    "SELECT enabled, revision, updated_by FROM spot_market_data_control WHERE id=1"
).fetchone()
assert control == (0, 1, "system-default-off"), control
assert schema.execute("SELECT COUNT(*) FROM spot_provider_mappings").fetchone()[0] == 0
assert schema.execute("SELECT COUNT(*) FROM instruments").fetchone()[0] == 0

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

assert schema.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
print("PASS: Spot migration SQL, FK, uniqueness, mapping constraints, and OFF-by-default control")
