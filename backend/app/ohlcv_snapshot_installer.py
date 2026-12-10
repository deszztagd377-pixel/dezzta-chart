"""Owner-staged snapshot installer for a gateway's private mounted snapshot file.

This adapter does not transfer files between hosts. Operators must stage the
snapshot through an authenticated, integrity-preserving private channel. The
replica store still verifies the manifest, digest, source identity and (in
production) the owner-pinned Ed25519 signature before installation.
"""
from __future__ import annotations

import os
import stat
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any

from app.ohlcv_store import SQLiteOhlcvReplicaStore


def _validated_snapshot_path(value: str | os.PathLike[str]) -> Path:
    raw = os.fspath(value)
    if not isinstance(raw, str) or not raw or not os.path.isabs(raw):
        raise ValueError("Gateway snapshot path must be an absolute file path.")
    path = Path(raw)
    try:
        resolved = path.resolve(strict=True)
        metadata = path.lstat()
    except OSError as exc:
        raise ValueError("Gateway snapshot file is unavailable.") from exc
    if resolved != path or stat.S_ISLNK(metadata.st_mode) or not stat.S_ISREG(metadata.st_mode):
        raise ValueError("Gateway snapshot path must resolve to a regular non-symlink file.")
    return path


def build_file_snapshot_installer(
    snapshot_path: str | os.PathLike[str],
    *,
    expected_source_id: str,
) -> Callable[[SQLiteOhlcvReplicaStore], Mapping[str, Any]]:
    """Build a fail-closed installer for a snapshot already staged on this host."""
    if not isinstance(expected_source_id, str) or not expected_source_id.strip():
        raise ValueError("An authoritative snapshot source ID is required.")
    if len(expected_source_id) > 128:
        raise ValueError("The authoritative snapshot source ID is too long.")
    path = _validated_snapshot_path(snapshot_path)

    def install(store: SQLiteOhlcvReplicaStore) -> Mapping[str, Any]:
        if not isinstance(store, SQLiteOhlcvReplicaStore):
            raise TypeError("Snapshot installation requires a SQLiteOhlcvReplicaStore.")
        current_path = _validated_snapshot_path(path)
        if current_path != path:
            raise ValueError("Gateway snapshot path changed after installer construction.")
        return store.install_global_snapshot(
            str(current_path),
            expected_source_id=expected_source_id,
        )

    return install
