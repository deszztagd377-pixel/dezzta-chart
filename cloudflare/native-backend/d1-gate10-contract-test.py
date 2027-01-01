import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MIGRATIONS = sorted((ROOT / "migrations").glob("*.sql"))
assert len(MIGRATIONS) == 17, f"Expected 17 ordered D1 migrations, got {len(MIGRATIONS)}"

db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")
for migration in MIGRATIONS:
    db.executescript(migration.read_text(encoding="utf-8"))

tables = {
    row[0]
    for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")
}
required_tables = {
    "ohlcv_provider_mappings",
    "ohlcv_websocket_tickets",
    "ohlcv_server_control",
    "spot_provider_mappings",
    "spot_market_data_control",
    "spot_websocket_tickets",
    "spot_instrument_shards",
    "ctrader_market_data_control",
    "ctrader_websocket_tickets",
    "account_market_data_daily_quota",
    "account_market_feed_controls",
    "provider_catalog_sync_state",
    "ctrader_provider_mappings",
    "mpofae_market_data_control",
    "provider_instrument_mappings",
    "mpofae_websocket_tickets",
}
assert required_tables <= tables, f"Missing D1 tables: {sorted(required_tables - tables)}"

ohlcv_control = db.execute(
    "SELECT enabled, revision FROM ohlcv_server_control WHERE id=1"
).fetchone()
assert ohlcv_control == (0, 1), f"OHLCV server feed must migrate OFF: {ohlcv_control}"

spot_control = db.execute(
    "SELECT enabled, revision, updated_by FROM spot_market_data_control WHERE id=1"
).fetchone()
assert spot_control == (1, 2, "account_scoped_feed_rollout"), (
    f"Binance Spot provider availability must remain ON while account opt-ins remain OFF: {spot_control}"
)

mpofae_control = db.execute(
    "SELECT enabled, revision FROM mpofae_market_data_control WHERE id=1"
).fetchone()
assert mpofae_control == (0, 1), f"MPOFAE global control must migrate OFF: {mpofae_control}"

legacy_control = db.execute(
    "SELECT enabled, revision FROM ctrader_market_data_control WHERE id=1"
).fetchone()
assert legacy_control == (0, 2), f"Retired cTrader legacy control must remain OFF: {legacy_control}"

catalog_states = db.execute(
    "SELECT provider,dataset,sync_state,item_count "
    "FROM provider_catalog_sync_state ORDER BY provider,dataset"
).fetchall()
assert catalog_states == [
    ("alcor_exchange", "MBO_L3", "blocked", 0),
    ("binance_spot", "SPOT", "pending", 0),
    ("biquote", "INDICATIVE", "pending", 0),
    ("ctrader_open_api", "SPOT_AND_DEPTH", "blocked", 0),
    ("hibachi", "L2_AND_TRADES", "blocked", 0),
    ("lighter", "L2_AND_TRADES", "blocked", 0),
    ("strike_finance", "MBO_L3", "blocked", 0),
], f"Provider catalogue migration must preserve unapproved/retired states: {catalog_states}"

# Per-account feed controls must be OFF by default and isolated by subject/provider.
providers = (
    "binance_spot",
    "binance_perpetual",
    "biquote",
    "lighter",
    "strike_finance",
    "alcor_exchange",
    "hibachi",
)
for subject in ("account-a", "account-b"):
    for provider in providers:
        db.execute(
            "INSERT INTO account_market_feed_controls"
            "(subject_id,provider,enabled,revision,updated_at_ms) VALUES (?,?,?,?,?)",
            (subject, provider, 0, 0, 0),
        )

db.execute(
    "UPDATE account_market_feed_controls "
    "SET enabled=1,revision=revision+1,updated_at_ms=100 "
    "WHERE subject_id=? AND provider=?",
    ("account-a", "binance_spot"),
)
account_controls = db.execute(
    "SELECT subject_id,provider,enabled,revision,updated_at_ms "
    "FROM account_market_feed_controls "
    "WHERE provider='binance_spot' ORDER BY subject_id"
).fetchall()
assert account_controls == [
    ("account-a", "binance_spot", 1, 1, 100),
    ("account-b", "binance_spot", 0, 0, 0),
], f"Account-scoped ON leaked across subjects: {account_controls}"

other_providers_enabled = db.execute(
    "SELECT COUNT(*) FROM account_market_feed_controls "
    "WHERE subject_id='account-a' AND provider<>'binance_spot' AND enabled<>0"
).fetchone()[0]
assert other_providers_enabled == 0, "Enabling one provider changed another provider's feed control"

assert not list(db.execute("PRAGMA foreign_key_check")), "D1 foreign-key violations detected"
assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
print(
    f"PASS: {len(MIGRATIONS)} ordered D1 migrations; required tables; "
    "provider approval defaults; global OFF; per-account/provider isolation"
)
