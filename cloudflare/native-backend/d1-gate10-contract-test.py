import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MIGRATIONS = sorted((ROOT / "migrations").glob("*.sql"))
assert len(MIGRATIONS) == 18, f"Expected 18 ordered D1 migrations, got {len(MIGRATIONS)}"

db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")
for migration in MIGRATIONS:
    db.executescript(migration.read_text(encoding="utf-8"))

# Preserve the schema/readiness contract rather than checking table names alone.
required_columns = {
    "websocket_tickets": {"origin"},
    "active_quote_hubs": {"id", "canonical_id", "lease_token", "updated_at_ms"},
    "provider_hub_leases": {"hub_key", "lease_token", "updated_at_ms"},
    "ohlcv_provider_mappings": {"publisher_id", "instrument_id", "bucket_policy"},
    "ohlcv_websocket_tickets": {"series_identity_json"},
    "spot_provider_mappings": {"market_type"},
    "spot_market_data_control": {"updated_by"},
    "spot_websocket_tickets": {"raw_symbol", "origin", "consumed_at_ms"},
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
    "mpofae_market_data_control": {"enabled", "revision", "updated_by"},
    "provider_instrument_mappings": {
        "provider", "provider_market_id", "provider_symbol", "market_type",
        "venue", "sequence_mode", "status",
    },
    "mpofae_websocket_tickets": {
        "ticket_hash", "subject_id", "canonical_id", "providers_json",
        "origin", "issued_at_ms", "expires_at_ms", "consumed_at_ms",
    },
}
for table, expected_columns in required_columns.items():
    actual_columns = {row[1] for row in db.execute(f"PRAGMA table_info({table})")}
    missing_columns = sorted(expected_columns - actual_columns)
    assert not missing_columns, f"{table} is missing contract columns: {missing_columns}"

# Global feeds remain fail-closed after a clean migration.
global_websocket = db.execute(
    "SELECT enabled FROM websocket_server_control WHERE id=1"
).fetchone()
global_ohlcv = db.execute(
    "SELECT enabled, revision FROM ohlcv_server_control WHERE id=1"
).fetchone()
assert global_websocket == (0,), global_websocket
assert global_ohlcv == (0, 1), global_ohlcv

mpofae_control = db.execute(
    "SELECT enabled, revision, updated_by FROM mpofae_market_data_control WHERE id=1"
).fetchone()
assert mpofae_control == (0, 1, "system-default-off"), mpofae_control

spot_control = db.execute(
    "SELECT enabled,revision,updated_at_ms,updated_by FROM spot_market_data_control WHERE id=1"
).fetchone()
assert (
    spot_control[0:2] == (1, 2)
    and spot_control[2] > 0
    and spot_control[3] == "account_scoped_feed_rollout"
), spot_control

# Retired cTrader state is retained only for shutdown compatibility and must be OFF.
ctrader_control = db.execute(
    "SELECT enabled, revision, updated_at_ms, updated_by FROM ctrader_market_data_control WHERE id=1"
).fetchone()
assert ctrader_control[0] == 0 and ctrader_control[1] >= 2, ctrader_control
try:
    db.execute("UPDATE ctrader_market_data_control SET enabled=2 WHERE id=1")
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("retired cTrader control accepted an invalid enabled value")
try:
    db.execute(
        "INSERT INTO ctrader_market_data_control(id,enabled,revision,updated_at_ms,updated_by) "
        "VALUES (2,0,0,0,NULL)"
    )
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("cTrader control accepted a second global control row")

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
    ("strike_finance", "L2_AND_TRADES", "pending", 0),
    ("strike_finance", "MBO_L3", "blocked", 0),
], catalog_states

# Account/provider controls are OFF by default, isolated per subject and per provider.
providers = (
    "binance_spot", "binance_perpetual", "biquote", "lighter",
    "strike_finance", "alcor_exchange", "hibachi", "ctrader_open_api",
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
    "FROM account_market_feed_controls WHERE provider='binance_spot' ORDER BY subject_id"
).fetchall()
assert account_controls == [
    ("account-a", "binance_spot", 1, 1, 100),
    ("account-b", "binance_spot", 0, 0, 0),
], account_controls
assert db.execute(
    "SELECT COUNT(*) FROM account_market_feed_controls "
    "WHERE subject_id='account-a' AND provider<>'binance_spot' AND enabled<>0"
).fetchone()[0] == 0

canonical_id = "11111111-1111-4111-8111-111111111111"
db.execute(
    "INSERT INTO instruments VALUES (?, 'crypto', 'spot', 'BTCUSDT', "
    "'Bitcoin / Tether Spot', 'binance', 'BTC', 'USDT', 1, 1, 1)",
    (canonical_id,),
)

# The active hub is a singleton and its lease fencing prevents stale-owner deletion.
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
assert db.execute(
    "SELECT lease_token FROM provider_hub_leases WHERE hub_key=?",
    ("biquote:indicative:global",),
).fetchone() == ("new-token",)
assert db.execute(
    "DELETE FROM provider_hub_leases WHERE hub_key=? AND lease_token=?",
    ("biquote:indicative:global", "new-token"),
).rowcount == 1

# Spot tickets are single-use and cannot be replayed.
ticket_hash = "a" * 64
db.execute(
    "INSERT INTO spot_websocket_tickets "
    "(ticket_hash, subject_id, canonical_id, raw_symbol, origin, expires_at_ms, consumed_at_ms, created_at_ms) "
    "VALUES (?, 'subject-test', ?, 'BTCUSDT', 'https://app.example', 5000, NULL, 1000)",
    (ticket_hash, canonical_id),
)
consume = db.execute(
    "UPDATE spot_websocket_tickets SET consumed_at_ms=? "
    "WHERE ticket_hash=? AND consumed_at_ms IS NULL AND expires_at_ms>?",
    (2000, ticket_hash, 1500),
)
assert consume.rowcount == 1
replay = db.execute(
    "UPDATE spot_websocket_tickets SET consumed_at_ms=? "
    "WHERE ticket_hash=? AND consumed_at_ms IS NULL AND expires_at_ms>?",
    (2500, ticket_hash, 1500),
)
assert replay.rowcount == 0, "consumed Spot ticket was replayable"

# MPOFAE tickets are also single-use, scoped to a subject and provider set.
mpofae_ticket = "d" * 64
db.execute(
    "INSERT INTO mpofae_websocket_tickets "
    "(ticket_hash,subject_id,canonical_id,providers_json,origin,issued_at_ms,expires_at_ms,consumed_at_ms) "
    "VALUES (?, 'owner-test', ?, '[\"lighter\",\"hibachi\"]', 'https://app.example', 1000, 5000, NULL)",
    (mpofae_ticket, canonical_id),
)
mpofae_consume = db.execute(
    "UPDATE mpofae_websocket_tickets SET consumed_at_ms=? "
    "WHERE ticket_hash=? AND consumed_at_ms IS NULL AND expires_at_ms>? AND issued_at_ms<=? "
    "RETURNING subject_id,canonical_id,providers_json",
    (2000, mpofae_ticket, 1500, 2000),
).fetchone()
assert mpofae_consume == (
    "owner-test", canonical_id, '["lighter","hibachi"]'
), mpofae_consume
mpofae_replay = db.execute(
    "UPDATE mpofae_websocket_tickets SET consumed_at_ms=? "
    "WHERE ticket_hash=? AND consumed_at_ms IS NULL AND expires_at_ms>? "
    "RETURNING subject_id",
    (2500, mpofae_ticket, 1500),
).fetchone()
assert mpofae_replay is None, "consumed MPOFAE ticket was replayable"

# Entitlement transitions and daily quota constraints must reject invalid writes.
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
    "INSERT INTO account_market_data_daily_quota"
    "(day_utc,reserved_request_units,reserved_active_ms,exhausted,updated_at_ms) "
    "VALUES ('2026-12-25',10,1000,0,2000)"
)
for column in ("reserved_request_units", "reserved_active_ms"):
    try:
        db.execute(
            f"UPDATE account_market_data_daily_quota SET {column}=-1 WHERE day_utc='2026-12-25'"
        )
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError(f"daily quota accepted negative {column}")

# cTrader is retired: its legacy ticket table remains but migration purges old tickets.
assert db.execute("SELECT COUNT(*) FROM ctrader_websocket_tickets").fetchone() == (0,)

assert not list(db.execute("PRAGMA foreign_key_check")), "D1 foreign-key violations detected"
assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
print(
    f"PASS: {len(MIGRATIONS)} ordered D1 migrations; schema/readiness columns; "
    "global OFF; provider rights defaults; account isolation; lease fencing; "
    "single-use Spot/MPOFAE tickets; entitlement and quota constraints; cTrader retired"
)
