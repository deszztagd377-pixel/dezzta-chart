#!/usr/bin/env python3
"""Validate a decrypted D1 SQL export in an isolated in-memory SQLite restore.

The caller is responsible for obtaining the export and decrypting it with the
owner-controlled key process. This utility never uploads, deploys, or changes
a Cloudflare database and never prints row contents.
"""
from __future__ import annotations

import argparse
from datetime import date
import json
import sqlite3
import tempfile
from pathlib import Path

MAX_DUMP_BYTES = 512 * 1024 * 1024
MAX_DAILY_QUOTA_REQUEST_UNITS = 40_000
MAX_DAILY_QUOTA_ACTIVE_MS = 4 * 60 * 60 * 1_000
REQUIRED_TABLES = {
    "instruments",
    "provider_symbol_mappings",
    "instrument_entitlements",
    "websocket_tickets",
    "websocket_server_control",
    "active_quote_hubs",
    "provider_hub_leases",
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
    "provider_catalog_sync_state",
    "ctrader_provider_mappings",
    "account_market_feed_controls",
}


REQUIRED_COLUMNS = {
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
    "provider_catalog_sync_state": {"sync_state", "last_success_at_ms"},
    "ctrader_provider_mappings": {"broker_account_key", "canonical_id"},
    "account_market_data_daily_quota": {
        "day_utc", "reserved_request_units", "reserved_active_ms", "exhausted", "updated_at_ms",
    },
    "account_market_feed_controls": {
        "subject_id", "provider", "enabled", "revision", "updated_at_ms",
    },
}


def _restore_authorizer(action: int, arg1: str | None, arg2: str | None,
                       database_name: str | None, trigger_name: str | None) -> int:
    """Keep untrusted SQL dumps inside the isolated in-memory restore database."""
    if action in (sqlite3.SQLITE_ATTACH, sqlite3.SQLITE_DETACH):
        return sqlite3.SQLITE_DENY
    if action == sqlite3.SQLITE_FUNCTION and (arg2 or arg1 or "").lower() == "load_extension":
        return sqlite3.SQLITE_DENY
    if action == sqlite3.SQLITE_PRAGMA and (arg1 or "").lower() in {
        "writable_schema", "temp_store_directory", "data_store_directory",
    }:
        return sqlite3.SQLITE_DENY
    return sqlite3.SQLITE_OK


def verify_dump_text(sql_dump: str, *, max_bytes: int = MAX_DUMP_BYTES) -> dict:
    if type(max_bytes) is not int or not 1 <= max_bytes <= MAX_DUMP_BYTES:
        raise ValueError("backup_dump_size_limit_invalid")
    if not isinstance(sql_dump, str) or not sql_dump.strip():
        raise ValueError("backup_dump_empty")
    encoded = sql_dump.encode("utf-8")
    if len(encoded) > max_bytes:
        raise ValueError("backup_dump_exceeds_size_limit")
    if "\x00" in sql_dump:
        raise ValueError("backup_dump_contains_nul")

    restored = sqlite3.connect(":memory:")
    try:
        restored.set_authorizer(_restore_authorizer)
        restored.execute("PRAGMA foreign_keys = ON")
        try:
            restored.executescript(sql_dump)
        except sqlite3.Error as exc:
            raise ValueError("backup_restore_sql_invalid") from exc

        tables = {
            row[0] for row in restored.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            )
        }
        missing = sorted(REQUIRED_TABLES - tables)
        if missing:
            raise ValueError("backup_schema_incomplete:" + ",".join(missing))

        # Match the exact minimum column contract consumed by Worker /ready.
        # A table-only restore check would accept an obsolete D1 schema.
        for table, required_columns in REQUIRED_COLUMNS.items():
            columns = {
                row[1] for row in restored.execute(f"PRAGMA table_info({table})")
            }
            missing_columns = sorted(required_columns - columns)
            if missing_columns:
                raise ValueError(
                    f"backup_schema_columns_incomplete:{table}:" + ",".join(missing_columns)
                )

        integrity = restored.execute("PRAGMA integrity_check").fetchone()
        if not integrity or integrity[0] != "ok":
            raise ValueError("backup_sqlite_integrity_failed")

        foreign_key_violations = list(restored.execute("PRAGMA foreign_key_check"))
        if foreign_key_violations:
            raise ValueError("backup_foreign_key_integrity_failed")

        control_tables = (
            "websocket_server_control",
            "ohlcv_server_control",
            "spot_market_data_control",
            "ctrader_market_data_control",
        )
        control_rows = {}
        required_control_columns = {"id", "enabled", "revision", "updated_at_ms"}
        for table in control_tables:
            columns = {
                row[1] for row in restored.execute(f"PRAGMA table_info({table})")
            }
            if not required_control_columns.issubset(columns):
                raise ValueError(f"backup_control_schema_invalid:{table}")
            rows = restored.execute(
                f"SELECT id, enabled, revision, updated_at_ms FROM {table} ORDER BY id"
            ).fetchall()
            if len(rows) != 1:
                raise ValueError(f"backup_control_cardinality_invalid:{table}")
            control_id, enabled, revision, updated_at_ms = rows[0]
            if control_id != 1:
                raise ValueError(f"backup_control_identity_invalid:{table}")
            if enabled not in (0, 1):
                raise ValueError(f"backup_control_enabled_value_invalid:{table}")
            if table in ("websocket_server_control", "ohlcv_server_control") and enabled != 0:
                raise ValueError(f"backup_control_not_off:{table}")
            if (type(revision) is not int or revision < 0 or
                    type(updated_at_ms) is not int or updated_at_ms < 0):
                raise ValueError(f"backup_control_metadata_invalid:{table}")
            control_rows[table] = len(rows)

        account_feed_rows = restored.execute(
            "SELECT subject_id, provider, enabled, revision, updated_at_ms FROM account_market_feed_controls"
        ).fetchall()
        for subject_id, provider, enabled, revision, updated_at_ms in account_feed_rows:
            if (not isinstance(subject_id, str) or not subject_id.strip() or
                    provider not in ("binance_spot", "ctrader_open_api") or
                    type(enabled) is not int or enabled != 0 or
                    type(revision) is not int or revision < 0 or
                    type(updated_at_ms) is not int or updated_at_ms < 0):
                raise ValueError("backup_account_feed_not_off")

        quota_rows = restored.execute(
            "SELECT day_utc, reserved_request_units, reserved_active_ms, exhausted, updated_at_ms "
            "FROM account_market_data_daily_quota ORDER BY day_utc"
        ).fetchall()
        for day_utc, request_units, active_ms, exhausted, updated_at_ms in quota_rows:
            try:
                canonical_day = date.fromisoformat(day_utc).isoformat()
            except (TypeError, ValueError):
                raise ValueError("backup_daily_quota_day_invalid") from None
            if (canonical_day != day_utc or type(request_units) is not int or
                    request_units < 0 or request_units > MAX_DAILY_QUOTA_REQUEST_UNITS or
                    type(active_ms) is not int or active_ms < 0 or
                    active_ms > MAX_DAILY_QUOTA_ACTIVE_MS or
                    type(exhausted) is not int or exhausted not in (0, 1) or
                    type(updated_at_ms) is not int or updated_at_ms < 0):
                raise ValueError("backup_daily_quota_metadata_invalid")

        return {
            "valid": True,
            "table_count": len(tables),
            "required_tables": len(REQUIRED_TABLES),
            "required_columns": sum(len(columns) for columns in REQUIRED_COLUMNS.values()),
            "foreign_key_violations": 0,
            "integrity": "ok",
            "control_row_counts": control_rows,
            "account_feed_rows": len(account_feed_rows),
            "daily_quota_rows": len(quota_rows),
        }
    finally:
        restored.close()


def verify_encrypted_dump_file(encrypted_path: str | Path, passphrase: bytes) -> dict:
    """Authenticate, decrypt privately, and validate an encrypted D1 SQL export."""
    from app.backup_encryption import decrypt_backup_file
    from cryptography.exceptions import InvalidTag

    encrypted = Path(encrypted_path).expanduser()
    encrypted_size = encrypted.stat().st_size
    if encrypted_size <= 0 or encrypted_size > MAX_DUMP_BYTES + 52:
        raise ValueError("backup_dump_size_invalid")
    with tempfile.TemporaryDirectory(prefix="dezzta-d1-restore-") as directory:
        plaintext = Path(directory) / "d1-export.sql"
        try:
            decrypt_backup_file(encrypted, plaintext, passphrase)
        except InvalidTag:
            raise ValueError("backup_authentication_failed") from None
        if plaintext.stat().st_size <= 0 or plaintext.stat().st_size > MAX_DUMP_BYTES:
            raise ValueError("backup_dump_size_invalid")
        try:
            sql_dump = plaintext.read_text(encoding="utf-8")
        except UnicodeError as exc:
            raise ValueError("backup_restore_encoding_invalid") from exc
        return verify_dump_text(sql_dump)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--dump", type=Path,
                        help="Path to a decrypted D1 SQL export")
    source.add_argument("--encrypted-dump", type=Path,
                        help="Path to an authenticated encrypted D1 SQL export")
    args = parser.parse_args()
    try:
        if args.encrypted_dump is not None:
            from getpass import getpass
            passphrase = getpass("D1 backup passphrase: ").encode("utf-8")
            result = verify_encrypted_dump_file(args.encrypted_dump, passphrase)
        else:
            size = args.dump.stat().st_size
            if size <= 0 or size > MAX_DUMP_BYTES:
                raise ValueError("backup_dump_size_invalid")
            result = verify_dump_text(args.dump.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, ValueError) as exc:
        print(json.dumps({"valid": False, "error": str(exc)}, sort_keys=True))
        return 1
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
