from __future__ import annotations

from decimal import Decimal
from pathlib import Path

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from app.ohlcv import OhlcvBar
from app.ohlcv_snapshot_installer import build_file_snapshot_installer
from app.ohlcv_store import SQLiteOhlcvReplicaStore, SQLiteOhlcvStore
from app.snapshot_attestation import export_raw_public_key


def _signed_snapshot(tmp_path):
    source = SQLiteOhlcvStore(str(tmp_path / "source.sqlite3"))
    assert source.apply(OhlcvBar(
        dataset="GLBX.MDP3",
        publisher_id=1,
        instrument_id=123,
        raw_symbol="ESZ6",
        timeframe="1m",
        ts_start_ns=0,
        open=Decimal("100"),
        high=Decimal("102"),
        low=Decimal("99"),
        close=Decimal("101"),
        volume=Decimal("12"),
        ts_event_ns=1,
        ts_received_ns=2,
        sequence=1,
    )) == "inserted"
    private_key = Ed25519PrivateKey.generate()
    snapshot = tmp_path / "owner.snapshot.jsonl"
    metadata = source.export_global_snapshot(
        str(snapshot), signing_key=private_key, signing_key_id="owner-key",
    )
    return snapshot, metadata, {"owner-key": export_raw_public_key(private_key)}


def test_file_snapshot_installer_installs_owner_signed_snapshot(tmp_path):
    snapshot, metadata, trusted_keys = _signed_snapshot(tmp_path)
    replica = SQLiteOhlcvReplicaStore(
        str(tmp_path / "replica.sqlite3"),
        trusted_snapshot_keys=trusted_keys,
        require_authenticated_snapshots=True,
    )
    installer = build_file_snapshot_installer(
        snapshot, expected_source_id=metadata["source_id"],
    )

    installed = installer(replica)
    checkpoint = replica.checkpoint()
    receipt = replica.snapshot_receipt(
        metadata["source_id"], replica.replica_id(), metadata["generation_id"],
    )

    assert installed["status"] == "installed"
    assert installed["sha256"] == metadata["sha256"]
    assert checkpoint["source_id"] == metadata["source_id"]
    assert checkpoint["applied_cursor"] == metadata["high_water"]
    assert receipt["verification_state"] == "OWNER_SIGNATURE_VERIFIED"
    assert receipt["key_id"] == "owner-key"


def test_file_snapshot_installer_rejects_missing_or_non_absolute_path(tmp_path):
    with pytest.raises(ValueError, match="absolute file path"):
        build_file_snapshot_installer(
            "relative.snapshot.jsonl", expected_source_id="source-1",
        )
    with pytest.raises(ValueError, match="unavailable"):
        build_file_snapshot_installer(
            tmp_path / "missing.snapshot.jsonl", expected_source_id="source-1",
        )


def test_file_snapshot_installer_rejects_symlink(tmp_path):
    snapshot, metadata, _ = _signed_snapshot(tmp_path)
    link = tmp_path / "snapshot-link.jsonl"
    link.symlink_to(snapshot)

    with pytest.raises(ValueError, match="regular non-symlink"):
        build_file_snapshot_installer(
            link, expected_source_id=metadata["source_id"],
        )


def test_file_snapshot_installer_rejects_wrong_store_type(tmp_path):
    snapshot, metadata, _ = _signed_snapshot(tmp_path)
    installer = build_file_snapshot_installer(
        snapshot, expected_source_id=metadata["source_id"],
    )

    with pytest.raises(TypeError, match="SQLiteOhlcvReplicaStore"):
        installer(object())


def test_installer_pins_opened_snapshot_before_path_is_replaced(tmp_path, monkeypatch):
    snapshot, metadata, trusted_keys = _signed_snapshot(tmp_path)
    replica = SQLiteOhlcvReplicaStore(
        str(tmp_path / "replica-pinned.sqlite3"),
        trusted_snapshot_keys=trusted_keys,
        require_authenticated_snapshots=True,
    )
    installer = build_file_snapshot_installer(
        snapshot, expected_source_id=metadata["source_id"],
    )
    original_install = replica.install_global_snapshot
    observed = {}

    def replace_source_then_install(staged_path, *, expected_source_id):
        staged = Path(staged_path)
        observed["staged_path"] = staged
        assert staged != snapshot
        assert staged.is_file()
        snapshot.unlink()
        snapshot.symlink_to(tmp_path / "replacement.snapshot.jsonl")
        return original_install(
            str(staged), expected_source_id=expected_source_id,
        )

    monkeypatch.setattr(replica, "install_global_snapshot", replace_source_then_install)
    installed = installer(replica)

    assert installed["status"] == "installed"
    assert installed["sha256"] == metadata["sha256"]
    assert observed["staged_path"] != snapshot
    assert snapshot.is_symlink()
    assert not observed["staged_path"].exists()
    checkpoint = replica.checkpoint()
    assert checkpoint["source_id"] == metadata["source_id"]
    assert checkpoint["applied_cursor"] == metadata["high_water"]


def test_installer_rejects_symlink_swap_before_open(tmp_path):
    snapshot, metadata, _ = _signed_snapshot(tmp_path)
    installer = build_file_snapshot_installer(
        snapshot, expected_source_id=metadata["source_id"],
    )
    snapshot.unlink()
    replacement = tmp_path / "replacement.snapshot.jsonl"
    replacement.write_text("not an authenticated snapshot", encoding="utf-8")
    snapshot.symlink_to(replacement)
    replica = SQLiteOhlcvReplicaStore(str(tmp_path / "replica-symlink.sqlite3"))

    with pytest.raises(ValueError, match="regular non-symlink"):
        installer(replica)
