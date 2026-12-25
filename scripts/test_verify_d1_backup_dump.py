import sqlite3
import tempfile
import unittest
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "backend"))
from verify_d1_backup_dump import verify_dump_text, verify_encrypted_dump_file
from app.backup_encryption import encrypt_backup_file


class D1BackupDumpVerificationTests(unittest.TestCase):
    def build_schema_dump(self):
        db = sqlite3.connect(":memory:")
        db.execute("PRAGMA foreign_keys = ON")
        for migration in sorted((ROOT / "cloudflare/native-backend/migrations").glob("*.sql")):
            db.executescript(migration.read_text(encoding="utf-8"))
        dump = "\n".join(db.iterdump())
        db.close()
        return dump

    def test_all_eleven_migrations_restore_and_pass_integrity(self):
        result = verify_dump_text(self.build_schema_dump())
        self.assertTrue(result["valid"])
        self.assertEqual(result["integrity"], "ok")
        self.assertEqual(result["required_tables"], 17)
        self.assertEqual(result["foreign_key_violations"], 0)
        self.assertEqual(set(result["control_row_counts"]), {
            "websocket_server_control", "ohlcv_server_control",
            "spot_market_data_control", "ctrader_market_data_control",
        })

    def test_empty_or_oversized_dump_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "backup_dump_empty"):
            verify_dump_text("  ")
        with self.assertRaisesRegex(ValueError, "backup_dump_exceeds_size_limit"):
            verify_dump_text("SELECT 1;", max_bytes=2)

    def test_incomplete_schema_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "backup_schema_incomplete"):
            verify_dump_text("CREATE TABLE unrelated(id INTEGER);")

    def test_malformed_sql_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "backup_restore_sql_invalid"):
            verify_dump_text("CREATE TABLE broken(")

    def test_restored_backup_with_any_global_control_enabled_is_rejected(self):
        control_tables = (
            "websocket_server_control",
            "ohlcv_server_control",
            "spot_market_data_control",
            "ctrader_market_data_control",
        )
        for table in control_tables:
            with self.subTest(table=table):
                dump = self.build_schema_dump() + f"\nUPDATE {table} SET enabled=1 WHERE id=1;\n"
                with self.assertRaisesRegex(ValueError, f"backup_control_not_off:{table}"):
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

    def test_encrypted_d1_dump_authenticates_and_restores(self):
        with tempfile.TemporaryDirectory() as directory:
            tmp_path = Path(directory)
            plaintext = tmp_path / "d1-export.sql"
            encrypted = tmp_path / "d1-export.sql.enc"
            plaintext.write_text(self.build_schema_dump(), encoding="utf-8")
            encrypt_backup_file(plaintext, encrypted, b"gate10-test-passphrase-32-bytes")
            result = verify_encrypted_dump_file(encrypted, b"gate10-test-passphrase-32-bytes")
            self.assertTrue(result["valid"])
            self.assertEqual(result["integrity"], "ok")

    def test_encrypted_d1_dump_rejects_wrong_passphrase_and_tampering(self):
        with tempfile.TemporaryDirectory() as directory:
            tmp_path = Path(directory)
            plaintext = tmp_path / "d1-export.sql"
            encrypted = tmp_path / "d1-export.sql.enc"
            plaintext.write_text(self.build_schema_dump(), encoding="utf-8")
            encrypt_backup_file(plaintext, encrypted, b"gate10-test-passphrase-32-bytes")
            with self.assertRaisesRegex(ValueError, "backup_authentication_failed"):
                verify_encrypted_dump_file(encrypted, b"wrong-passphrase-32-bytes-long")
            damaged = bytearray(encrypted.read_bytes())
            damaged[len(damaged) // 2] ^= 1
            encrypted.write_bytes(damaged)
            with self.assertRaisesRegex(ValueError, "backup_authentication_failed"):
                verify_encrypted_dump_file(encrypted, b"gate10-test-passphrase-32-bytes")

    def test_foreign_key_violations_are_rejected_after_restore(self):
        dump = self.build_schema_dump() + """
PRAGMA foreign_keys = OFF;
INSERT INTO provider_symbol_mappings
  (provider, dataset, raw_symbol, canonical_id, valid_from_ns, created_at_ms)
VALUES ('test-provider', 'test-dataset', 'INVALID', 'missing-instrument', '0', 0);
"""
        with self.assertRaisesRegex(ValueError, "backup_foreign_key_integrity_failed"):
            verify_dump_text(dump)


if __name__ == "__main__":
    unittest.main()
