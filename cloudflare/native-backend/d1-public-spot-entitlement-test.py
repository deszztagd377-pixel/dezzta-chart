import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MIGRATIONS = sorted((ROOT / "migrations").glob("*.sql"))
assert len(MIGRATIONS) == 15, f"Expected 15 D1 migrations, got {len(MIGRATIONS)}"

db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")
for migration in MIGRATIONS[:-1]:
    db.executescript(migration.read_text(encoding="utf-8"))

active_id = "11111111-1111-4111-8111-111111111111"
inactive_id = "22222222-2222-4222-8222-222222222222"
db.executemany(
    "INSERT INTO instruments(canonical_id,asset_class,instrument_type,symbol,name,venue,base_currency,quote_currency,is_active,created_at_ms,updated_at_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
    [
        (active_id, "crypto", "spot", "BTCUSDT", "BTC/USDT", "binance", "BTC", "USDT", 1, 100, 100),
        (inactive_id, "crypto", "spot", "OLDUSDT", "OLD/USDT", "binance", "OLD", "USDT", 0, 100, 100),
    ],
)
db.executemany(
    "INSERT INTO spot_provider_mappings(provider,dataset,market_type,raw_symbol,base_asset,quote_asset,canonical_id,valid_from_ns,valid_to_ns,created_at_ms) VALUES('binance_spot','SPOT','spot',?,?,?,?, '0',NULL,?)",
    [("BTCUSDT", "BTC", "USDT", active_id, 100), ("OLDUSDT", "OLD", "USDT", inactive_id, 100)],
)
db.execute(
    "INSERT INTO instrument_entitlements(subject_id,canonical_id,status,granted_at_ms,revoked_at_ms) VALUES('firebase-owner',?,'active',100,NULL)",
    (active_id,),
)
db.executescript(MIGRATIONS[-1].read_text(encoding="utf-8"))

public_rows = db.execute(
    "SELECT canonical_id,status,granted_at_ms,revoked_at_ms FROM instrument_entitlements WHERE subject_id='__public__' ORDER BY canonical_id"
).fetchall()
assert public_rows == [(active_id, "active", 100, None)], public_rows
owner_rows = db.execute(
    "SELECT canonical_id,status FROM instrument_entitlements WHERE subject_id='firebase-owner'"
).fetchall()
assert owner_rows == [(active_id, "active")], owner_rows
print("Public Binance Spot entitlement migration PASS: active catalog is available to every authenticated account; inactive symbols excluded.")
