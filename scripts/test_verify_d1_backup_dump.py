import sqlite3
import unittest
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from verify_d1_backup_dump import verify_dump_text


class D1BackupDumpVerificationTests(unittest.TestCase):
    def build_schema_dump(self):
        db = sqlite3.connect(":memory:")
        db.execute("PRAGMA foreign_keys = ON")
        for migration in sorted((ROOT / "cloudflare/native-backend/migrations").glob("*.sql")):
            db.executescript(migration.read_text(encoding="utf-8"))
        dump = "\n".join(db.iterdump())
        db.close()
        return dump

    def test_current_migration_schema_restores_and_passes_integrity(self):
        result = verify_dump_text(self.build_schema_dump())
        self.assertTrue(result["valid"])
        self.assertEqual(result["integrity"], "ok")
        self.assertEqual(result["required_tables"], 20)
        self.assertEqual(result["required_columns"], 29)
        self.assertEqual(result["foreign_key_violations"], 0)
        self.assertEqual(set(result["control_row_counts"]), {
            "websocket_server_control", "ohlcv_server_control",
            "spot_market_data_control", "ctrader_market_data_control",
        })

    def test_dump_size_limit_cannot_be_disabled_or_raised_above_hard_cap(self):
        for invalid_limit in (True, False, 0, -1, 1.5, "512", 512 * 1024 * 1024 + 1):
            with self.subTest(invalid_limit=invalid_limit):
                with self.assertRaisesRegex(ValueError, "backup_dump_size_limit_invalid"):
                    verify_dump_text("SELECT 1;", max_bytes=invalid_limit)

    def test_empty_or_oversized_dump_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "backup_dump_empty"):
            verify_dump_text("  ")
        with self.assertRaisesRegex(ValueError, "backup_dump_exceeds_size_limit"):
            verify_dump_text("SELECT 1;", max_bytes=2)

    def test_incomplete_schema_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "backup_schema_incomplete"):
            verify_dump_text("CREATE TABLE unrelated(id INTEGER);")

    def test_provider_catalogue_tables_are_required_for_current_backup_restore(self):
        for table in ("provider_catalog_sync_state", "ctrader_provider_mappings"):
            with self.subTest(table=table):
                dump = self.build_schema_dump() + f"\nDROP TABLE {table};\n"
                with self.assertRaisesRegex(ValueError, "backup_schema_incomplete"):
                    verify_dump_text(dump)

    def test_backup_rejects_active_hub_schema_missing_lease_fencing_column(self):
        dump = self.build_schema_dump() + """
DROP TABLE active_quote_hubs;
CREATE TABLE active_quote_hubs (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    canonical_id TEXT NOT NULL,
    updated_at_ms INTEGER NOT NULL
);
"""
        with self.assertRaisesRegex(
            ValueError,
            "backup_schema_columns_incomplete:active_quote_hubs:lease_token",
        ):
            verify_dump_text(dump)

    def test_malformed_sql_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "backup_restore_sql_invalid"):
            verify_dump_text("CREATE TABLE broken(")

    def test_restored_backup_with_global_server_control_enabled_is_rejected(self):
        # These are the actual Global OFF controls. Spot and cTrader control
        # rows are provider-availability gates; per-account opt-ins remain OFF.
        control_tables = ("websocket_server_control", "ohlcv_server_control")
        for table in control_tables:
            with self.subTest(table=table):
                dump = self.build_schema_dump() + f"\nUPDATE {table} SET enabled=1 WHERE id=1;\n"
                with self.assertRaisesRegex(ValueError, f"backup_control_not_off:{table}"):
                    verify_dump_text(dump)

    def test_backup_allows_provider_availability_but_rejects_any_enabled_account_feed(self):
        dump = self.build_schema_dump() + """
INSERT INTO account_market_feed_controls
  (subject_id, provider, enabled, revision, updated_at_ms)
VALUES ('account-a', 'binance_spot', 1, 1, 1000);
"""
        with self.assertRaisesRegex(ValueError, "backup_account_feed_not_off"):
            verify_dump_text(dump)

    def test_missing_global_control_columns_are_rejected_explicitly(self):
        dump = self.build_schema_dump() + """
DROP TABLE websocket_server_control;
CREATE TABLE websocket_server_control (
    id INTEGER PRIMARY KEY,
    active INTEGER NOT NULL
);
"""
        with self.assertRaisesRegex(ValueError, "backup_control_schema_invalid:websocket_server_control"):
            verify_dump_text(dump)

    def test_daily_quota_restore_accepts_policy_boundaries(self):
        dump = self.build_schema_dump() + """
INSERT INTO account_market_data_daily_quota
  (day_utc, reserved_request_units, reserved_active_ms, exhausted, updated_at_ms)
VALUES ('2026-12-26', 40000, 14400000, 1, 1000);
"""
        result = verify_dump_text(dump)
        self.assertEqual(result["daily_quota_rows"], 1)

    def test_daily_quota_restore_rejects_values_above_runtime_policy(self):
        invalid_rows = (
            ("2026-12-26", 40001, 0, 0, 1000),
            ("2026-12-26", 0, 14400001, 0, 1000),
        )
        for row in invalid_rows:
            with self.subTest(row=row):
                dump = self.build_schema_dump() + (
                    "\nINSERT INTO account_market_data_daily_quota "
                    "(day_utc, reserved_request_units, reserved_active_ms, exhausted, updated_at_ms) "
                    f"VALUES {row!r};\n"
                )
                with self.assertRaisesRegex(ValueError, "backup_daily_quota_metadata_invalid"):
                    verify_dump_text(dump)

    def test_daily_quota_restore_rejects_noncanonical_day_and_negative_timestamp(self):
        invalid_statements = (
            "INSERT INTO account_market_data_daily_quota "
            "(day_utc, reserved_request_units, reserved_active_ms, exhausted, updated_at_ms) "
            "VALUES ('2026-2-6', 1, 1, 0, 1000);",
            "INSERT INTO account_market_data_daily_quota "
            "(day_utc, reserved_request_units, reserved_active_ms, exhausted, updated_at_ms) "
            "VALUES ('2026-12-26', 1, 1, 0, -1);",
        )
        for statement in invalid_statements:
            with self.subTest(statement=statement):
                with self.assertRaises(ValueError):
                    verify_dump_text(self.build_schema_dump() + "\n" + statement)

    def test_foreign_key_violations_are_rejected_after_restore(self):
        dump = self.build_schema_dump() + """
PRAGMA foreign_keys = OFF;
INSERT INTO provider_symbol_mappings
  (provider, dataset, raw_symbol, canonical_id, valid_from_ns, created_at_ms)
VALUES ('test-provider', 'test-dataset', 'INVALID', 'missing-instrument', '0', 0);
"""
        with self.assertRaisesRegex(ValueError, "backup_foreign_key_integrity_failed"):
            verify_dump_text(dump)


    def test_control_rows_must_use_the_singleton_identity(self):
        control_tables = (
            "websocket_server_control",
            "ohlcv_server_control",
            "spot_market_data_control",
            "ctrader_market_data_control",
        )
        for table in control_tables:
            with self.subTest(table=table):
                # Rebuild without the migration CHECK(id=1) so the validator's
                # own singleton-identity check is exercised independently.
                dump = self.build_schema_dump() + f"""
DROP TABLE {table};
CREATE TABLE {table} (
    id INTEGER PRIMARY KEY,
    enabled INTEGER NOT NULL,
    revision INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL,
    updated_by TEXT
);
INSERT INTO {table} (id, enabled, revision, updated_at_ms, updated_by)
VALUES (2, 0, 0, 0, 'identity-test');
"""
                with self.assertRaisesRegex(ValueError, f"backup_control_identity_invalid:{table}"):
                    verify_dump_text(dump)

    def test_control_revision_and_timestamp_must_be_non_negative_integers(self):
        invalid_updates = (
            ("revision=-1", "backup_control_metadata_invalid"),
            ("updated_at_ms=-1", "backup_control_metadata_invalid"),
            ("revision='invalid'", "backup_control_metadata_invalid"),
            ("updated_at_ms='invalid'", "backup_control_metadata_invalid"),
        )
        for assignment, error in invalid_updates:
            with self.subTest(assignment=assignment):
                dump = self.build_schema_dump() + (
                    "\nUPDATE websocket_server_control SET " + assignment + " WHERE id=1;\n"
                )
                with self.assertRaisesRegex(ValueError, f"{error}:websocket_server_control"):
                    verify_dump_text(dump)

    def test_restore_rejects_database_attachment_without_creating_external_files(self):
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as directory:
            outside = Path(directory) / "attached.sqlite"
            dump = self.build_schema_dump() + (
                f"\nATTACH DATABASE '{outside.as_posix()}' AS external_db;\n"
                "CREATE TABLE external_db.untrusted(value TEXT);\n"
            )
            with self.assertRaisesRegex(ValueError, "backup_restore_sql_invalid"):
                verify_dump_text(dump)
            self.assertFalse(outside.exists())

    def test_restore_rejects_extension_loading_and_dangerous_schema_pragmas(self):
        for statement in (
            "SELECT load_extension('untrusted-extension');",
            "PRAGMA writable_schema=ON;",
            "PRAGMA temp_store_directory='/tmp';",
            "PRAGMA data_store_directory='/tmp';",
        ):
            with self.subTest(statement=statement):
                with self.assertRaisesRegex(ValueError, "backup_restore_sql_invalid"):
                    verify_dump_text(self.build_schema_dump() + "\n" + statement)


if __name__ == "__main__":
    unittest.main()
