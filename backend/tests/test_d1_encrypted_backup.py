from pathlib import Path
import sqlite3
import sys

import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[1]
REPOSITORY_ROOT = BACKEND_ROOT.parent
sys.path.insert(0, str(REPOSITORY_ROOT))

from app.backup_encryption import encrypt_backup_file
from scripts.verify_d1_backup_dump import verify_encrypted_dump_file


PASSPHRASE = b"gate10-test-passphrase-32-bytes"


def _d1_schema_dump(*, account_enabled=False):
    database = sqlite3.connect(":memory:")
    database.execute("PRAGMA foreign_keys = ON")
    migrations = sorted((REPOSITORY_ROOT / "cloudflare/native-backend/migrations").glob("*.sql"))
    for migration in migrations:
        database.executescript(migration.read_text(encoding="utf-8"))
    if account_enabled:
        database.execute(
            "INSERT INTO account_market_feed_controls(subject_id,provider,enabled,revision,updated_at_ms) "
            "VALUES('account-a','binance_spot',1,1,1)"
        )
    dump = "\n".join(database.iterdump())
    database.close()
    return dump


def test_encrypted_d1_dump_authenticates_and_restores(tmp_path):
    plaintext = tmp_path / "d1-export.sql"
    encrypted = tmp_path / "d1-export.sql.enc"
    plaintext.write_text(_d1_schema_dump(), encoding="utf-8")
    encrypt_backup_file(plaintext, encrypted, PASSPHRASE)
    result = verify_encrypted_dump_file(encrypted, PASSPHRASE)
    assert result["valid"] is True
    assert result["integrity"] == "ok"
    assert result["foreign_key_violations"] == 0


def test_encrypted_d1_dump_rejects_wrong_passphrase_and_tampering(tmp_path):
    plaintext = tmp_path / "d1-export.sql"
    encrypted = tmp_path / "d1-export.sql.enc"
    plaintext.write_text(_d1_schema_dump(), encoding="utf-8")
    encrypt_backup_file(plaintext, encrypted, PASSPHRASE)

    with pytest.raises(ValueError, match="backup_authentication_failed"):
        verify_encrypted_dump_file(encrypted, b"wrong-passphrase-32-bytes-long")

    damaged = bytearray(encrypted.read_bytes())
    damaged[len(damaged) // 2] ^= 1
    encrypted.write_bytes(damaged)
    with pytest.raises(ValueError, match="backup_authentication_failed"):
        verify_encrypted_dump_file(encrypted, PASSPHRASE)


def test_encrypted_d1_dump_rejects_an_enabled_account_feed(tmp_path):
    plaintext = tmp_path / "d1-export.sql"
    encrypted = tmp_path / "d1-export.sql.enc"
    plaintext.write_text(_d1_schema_dump(account_enabled=True), encoding="utf-8")
    encrypt_backup_file(plaintext, encrypted, PASSPHRASE)
    with pytest.raises(ValueError, match="backup_account_feed_not_off"):
        verify_encrypted_dump_file(encrypted, PASSPHRASE)
