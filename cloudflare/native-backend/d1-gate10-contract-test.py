import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MIGRATIONS = sorted((ROOT / "migrations").glob("*.sql"))
assert len(MIGRATIONS) == 15, f"Expected 15 D1 migrations, got {len(MIGRATIONS)}"

db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")
for migration in MIGRATIONS:
    db.executescript(migration.read_text(encoding="utf-8"))

# Keep the fresh migration chain aligned with the exact schema contract used by
# the production Worker /ready route and the encrypted-backup restore verifier.
required_columns = {
    "websocket_tickets": {"origin"},
    "active_quote_hubs": {"lease_token"},
    "provider_hub_leases": {"hub_key", "lease_token", "updated_at_ms"},
    "ohlcv_provider_mappings": {"publisher_id", "instrument_id", "bucket_policy"},
    "ohlcv_websocket_tickets": {"series_identity_json"},
    "spot_provider_mappings": {"market_type"},
    "spot_market_data_control": {"updated_by"},
    "spot_websocket_tickets": {"raw_symbol"},
    "spot_instrument_shards": {"last_seen_at_ms"},
    "ctrader_market_data_control": {"updated_by"},
    "ctrader_websocket_tickets": {"raw_symbol"},
    "provider_catalog_sync_state": {"sync_state", "last_success_at_ms", "last_error_detail"},
    "ctrader_provider_mappings": {"broker_account_key", "canonical_id"},
    "account_market_data_daily_quota": {
        "day_utc", "reserved_request_units", "reserved_active_ms", "exhausted", "updated_at_ms",
    },
    "account_market_feed_controls": {
        "subject_id", "provider", "enabled", "revision", "updated_at_ms",
    },
}
for table, expected_columns in required_columns.items():
    actual_columns = {
        row[1] for row in db.execute(f"PRAGMA table_info({table})")
    }
    missing_columns = sorted(expected_columns - actual_columns)
    assert not missing_columns, f"{table} is missing readiness columns: {missing_columns}"

# Per-account controls are absent/OFF by default and cannot mutate another account.
account_controls = db.execute(
    "SELECT subject_id,provider,enabled,revision,updated_at_ms FROM account_market_feed_controls"
).fetchall()
assert account_controls == [], account_controls
db.executemany(
    "INSERT INTO account_market_feed_controls(subject_id,provider) VALUES(?,?)",
    [
        ("account-a", "binance_spot"),
        ("account-a", "ctrader_open_api"),
        ("account-b", "binance_spot"),
        ("account-b", "ctrader_open_api"),
    ],
)
db.execute(
    "UPDATE account_market_feed_controls SET enabled=1,revision=revision+1,updated_at_ms=100 "
    "WHERE subject_id='account-a' AND provider='binance_spot'"
)
account_controls = db.execute(
    "SELECT subject_id,provider,enabled,revision,updated_at_ms FROM account_market_feed_controls ORDER BY subject_id"
).fetchall()
assert account_controls == [
    ("account-a", "binance_spot", 1, 1, 100),
    ("account-a", "ctrader_open_api", 0, 0, 0),
    ("account-b", "binance_spot", 0, 0, 0),
    ("account-b", "ctrader_open_api", 0, 0, 0),
], account_controls

global_websocket = db.execute(
    "SELECT enabled FROM websocket_server_control WHERE id=1"
).fetchone()
global_ohlcv = db.execute(
    "SELECT enabled FROM ohlcv_server_control WHERE id=1"
).fetchone()
assert global_websocket == (0,), global_websocket
assert global_ohlcv == (0,), global_ohlcv

spot_control = db.execute(
    "SELECT enabled,revision,updated_at_ms,updated_by FROM spot_market_data_control WHERE id=1"
).fetchone()
assert spot_control[0:2] == (1, 2) and spot_control[2] > 0 and spot_control[3] == "account_scoped_feed_rollout", spot_control

lease_token_column = next(
    row for row in db.execute("PRAGMA table_info(active_quote_hubs)")
    if row[1] == "lease_token"
)
assert lease_token_column[2] == "TEXT", lease_token_column
assert lease_token_column[3] == 1, lease_token_column
assert lease_token_column[4] == "''", lease_token_column

catalog_states = db.execute(
    "SELECT provider,dataset,sync_state,item_count FROM provider_catalog_sync_state ORDER BY provider,dataset"
).fetchall()
assert catalog_states == [
    ("binance_spot", "SPOT", "pending", 0),
    ("biquote", "INDICATIVE", "pending", 0),
    ("ctrader_open_api", "SPOT_AND_DEPTH", "pending", 0),
], catalog_states
assert "ctrader_provider_mappings" in {
    row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")
}

canonical_id = "11111111-1111-4111-8111-111111111111"
db.execute(
    "INSERT INTO instruments VALUES (?, 'crypto', 'spot', 'BTCUSDT', "
    "'Bitcoin / Tether Spot', 'binance', 'BTC', 'USDT', 1, 1, 1)",
    (canonical_id,),
)

# The legacy active hub table is a singleton: a second id must be rejected.
db.execute(
    "INSERT INTO active_quote_hubs(id, canonical_id, updated_at_ms, lease_token) "
    "VALUES (1, ?, 1000, 'lease-one')",
    (canonical_id,),
)
second_canonical_id = "22222222-2222-4222-8222-222222222222"
db.execute(
    "INSERT INTO instruments VALUES (?, 'crypto', 'spot', 'ETHUSDT', "
    "'Ether / Tether Spot', 'binance', 'ETH', 'USDT', 1, 1, 1)",
    (second_canonical_id,),
)
try:
    db.execute(
        "INSERT INTO active_quote_hubs(id, canonical_id, updated_at_ms, lease_token) "
        "VALUES (2, ?, 1001, 'lease-two')",
        (second_canonical_id,),
    )
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("active_quote_hubs accepted a second global hub")

# A stale owner cannot delete a lease after a newer owner has replaced its token.
db.execute(
    "INSERT INTO provider_hub_leases(hub_key, lease_token, updated_at_ms) "
    "VALUES ('biquote:indicative:global', 'old-token', 1000)"
)
db.execute(
    "UPDATE provider_hub_leases SET lease_token='new-token', updated_at_ms=2000 "
    "WHERE hub_key='biquote:indicative:global'"
)
stale_delete = db.execute(
    "DELETE FROM provider_hub_leases WHERE hub_key=? AND lease_token=?",
    ("biquote:indicative:global", "old-token"),
)
assert stale_delete.rowcount == 0, "stale lease owner deleted a newer lease"
current = db.execute(
    "SELECT lease_token FROM provider_hub_leases WHERE hub_key=?",
    ("biquote:indicative:global",),
).fetchone()
assert current == ("new-token",), current
current_delete = db.execute(
    "DELETE FROM provider_hub_leases WHERE hub_key=? AND lease_token=?",
    ("biquote:indicative:global", "new-token"),
)
assert current_delete.rowcount == 1, "current lease owner could not release its lease"

# A Spot downstream ticket is single-use and cannot be replayed.
ticket_hash = "a" * 64
db.execute(
    "INSERT INTO spot_websocket_tickets "
    "(ticket_hash, subject_id, canonical_id, raw_symbol, origin, expires_at_ms, consumed_at_ms, created_at_ms) "
    "VALUES (?, 'subject-test', ?, 'BTCUSDT', 'https://app.example', 5000, NULL, 1000)",
    (ticket_hash, canonical_id),
)
consume = db.execute(
    "UPDATE spot_websocket_tickets SET consumed_at_ms=? "
    "WHERE ticket_hash=? AND consumed_at_ms IS NULL AND expires_at_ms>? ",
    (2000, ticket_hash, 1500),
)
assert consume.rowcount == 1, "valid ticket was not consumed exactly once"
replay = db.execute(
    "UPDATE spot_websocket_tickets SET consumed_at_ms=? "
    "WHERE ticket_hash=? AND consumed_at_ms IS NULL AND expires_at_ms>? ",
    (2500, ticket_hash, 1500),
)
assert replay.rowcount == 0, "consumed ticket was replayable"

# D1 entitlement state and daily-quota CHECK constraints reject invalid writes.
db.execute(
    "INSERT INTO instrument_entitlements(subject_id, canonical_id, status, granted_at_ms, revoked_at_ms) "
    "VALUES ('subject-test', ?, 'active', 1000, NULL)",
    (canonical_id,),
)
try:
    db.execute(
        "UPDATE instrument_entitlements SET status='revoked' "
        "WHERE subject_id='subject-test' AND canonical_id=?",
        (canonical_id,),
    )
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("revoked entitlement accepted a NULL revoked_at_ms")
db.execute(
    "UPDATE instrument_entitlements SET status='revoked', revoked_at_ms=2000 "
    "WHERE subject_id='subject-test' AND canonical_id=?",
    (canonical_id,),
)
db.execute(
    "INSERT INTO account_market_data_daily_quota(day_utc, reserved_request_units, reserved_active_ms, exhausted, updated_at_ms) "
    "VALUES ('2026-12-25', 10, 1000, 0, 2000)"
)
try:
    db.execute(
        "UPDATE account_market_data_daily_quota SET reserved_request_units=-1 "
        "WHERE day_utc='2026-12-25'"
    )
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("daily quota accepted a negative request reservation")

# cTrader control and ticket contracts are fail-closed and single-use.
ctrader_control = db.execute(
    "SELECT enabled, revision, updated_at_ms, updated_by FROM ctrader_market_data_control WHERE id=1"
).fetchone()
assert ctrader_control[0:2] == (1, 1) and ctrader_control[2] > 0 and ctrader_control[3] == "account_scoped_feed_rollout", ctrader_control
try:
    db.execute("UPDATE ctrader_market_data_control SET enabled=2 WHERE id=1")
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("cTrader control accepted an invalid enabled value")
try:
    db.execute(
        "INSERT INTO ctrader_market_data_control(id,enabled,revision,updated_at_ms,updated_by) "
        "VALUES (2,0,0,0,NULL)"
    )
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("cTrader control accepted a second global control row")

ctrader_ticket = "b" * 64
db.execute(
    "INSERT INTO ctrader_websocket_tickets "
    "(ticket_hash,subject_id,raw_symbol,origin,expires_at_ms,consumed_at_ms,created_at_ms) "
    "VALUES (?, 'owner-test', 'EURUSD', 'https://app.example', 5000, NULL, 1000)",
    (ctrader_ticket,),
)
ctrader_consume = db.execute(
    "UPDATE ctrader_websocket_tickets SET consumed_at_ms=? "
    "WHERE ticket_hash=? AND consumed_at_ms IS NULL AND expires_at_ms>? RETURNING subject_id,raw_symbol",
    (2000, ctrader_ticket, 1500),
).fetchone()
assert ctrader_consume == ("owner-test", "EURUSD"), ctrader_consume
ctrader_replay = db.execute(
    "UPDATE ctrader_websocket_tickets SET consumed_at_ms=? "
    "WHERE ticket_hash=? AND consumed_at_ms IS NULL AND expires_at_ms>? RETURNING subject_id",
    (2500, ctrader_ticket, 1500),
).fetchone()
assert ctrader_replay is None, "cTrader ticket was replayable"
db.execute(
    "INSERT INTO ctrader_websocket_tickets "
    "(ticket_hash,subject_id,raw_symbol,origin,expires_at_ms,consumed_at_ms,created_at_ms) "
    "VALUES (?, 'owner-test', 'GBPUSD', 'https://app.example', 1000, NULL, 500)",
    ("c" * 64,),
)
expired_consume = db.execute(
    "UPDATE ctrader_websocket_tickets SET consumed_at_ms=? "
    "WHERE ticket_hash=? AND consumed_at_ms IS NULL AND expires_at_ms>? RETURNING subject_id",
    (2000, "c" * 64, 1500),
).fetchone()
assert expired_consume is None, "expired cTrader ticket was accepted"

assert not list(db.execute("PRAGMA foreign_key_check")), "D1 foreign-key violations detected"
assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
print("PASS: D1/DO lease fencing, singleton hub, one-time ticket, entitlement and quota constraints")
