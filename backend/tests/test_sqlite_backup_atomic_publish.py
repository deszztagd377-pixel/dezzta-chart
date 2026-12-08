"""Atomic no-overwrite publication race regressions for SQLite snapshots."""

import sqlite3

import pytest

from app import sqlite_backup


def _database(path, value):
    with sqlite3.connect(path) as database:
        database.execute("CREATE TABLE sample (value INTEGER NOT NULL)")
        database.execute("INSERT INTO sample(value) VALUES (?)", (value,))


@pytest.mark.parametrize("operation", ["backup", "restore"])
def test_no_overwrite_publication_preserves_a_concurrent_destination(
    tmp_path, monkeypatch, operation
):
    source = tmp_path / "source.sqlite3"
    backup = tmp_path / "backup.sqlite3"
    destination = backup if operation == "backup" else tmp_path / "restored.sqlite3"
    _database(source, 42)

    if operation == "restore":
        sqlite_backup.create_consistent_sqlite_backup(source, backup)

    original_link = sqlite_backup.os.link
    competing_bytes = b"created-by-another-writer"

    def create_competing_destination_then_link(src, dst, *args, **kwargs):
        destination.write_bytes(competing_bytes)
        return original_link(src, dst, *args, **kwargs)

    monkeypatch.setattr(
        sqlite_backup.os, "link", create_competing_destination_then_link
    )

    with pytest.raises(FileExistsError):
        if operation == "backup":
            sqlite_backup.create_consistent_sqlite_backup(
                source, destination, overwrite=False
            )
        else:
            sqlite_backup.restore_consistent_sqlite_backup(backup, destination)

    assert destination.read_bytes() == competing_bytes
    assert list(tmp_path.glob(f".{destination.name}.*.sqlite-*.tmp")) == []

    with sqlite3.connect(source) as database:
        assert database.execute("SELECT value FROM sample").fetchone() == (42,)

    if operation == "restore":
        with sqlite3.connect(backup) as database:
            assert database.execute("SELECT value FROM sample").fetchone() == (42,)
