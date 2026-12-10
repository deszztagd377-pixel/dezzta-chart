"""Owner-staged snapshot installer for a gateway's private mounted snapshot file.

This adapter does not transfer files between hosts. Operators must stage the
snapshot through an authenticated, integrity-preserving private channel. The
replica store still verifies the manifest, digest, source identity and (in
production) the owner-pinned Ed25519 signature before installation.
"""
from __future__ import annotations

import os
import stat
import tempfile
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


def _stage_open_snapshot(source_path: Path, staging_directory: str) -> Path:
    """Copy one no-follow file descriptor into a private immutable-by-name staging file.

    The store consumes a path, so pin the opened source inode first and hand the
    store a private copy. A concurrent path replacement cannot redirect the
    descriptor; content integrity and owner signature are still checked by the
    replica store during installation.
    """
    flags = os.O_RDONLY | getattr(os, "O_CLOEXEC", 0) | getattr(os, "O_NOFOLLOW", 0)
    try:
        source_fd = os.open(source_path, flags)
    except OSError as exc:
        raise ValueError("Gateway snapshot file could not be opened without following links.") from exc

    staged_path: Path | None = None
    try:
        metadata = os.fstat(source_fd)
        if not stat.S_ISREG(metadata.st_mode):
            raise ValueError("Gateway snapshot source must be a regular file.")
        staged_fd, staged_name = tempfile.mkstemp(prefix="snapshot-", suffix=".jsonl", dir=staging_directory)
        staged_path = Path(staged_name)
        with os.fdopen(source_fd, "rb", closefd=True) as source, os.fdopen(staged_fd, "wb", closefd=True) as target:
            source_fd = -1
            while True:
                chunk = source.read(1024 * 1024)
                if not chunk:
                    break
                target.write(chunk)
            target.flush()
            os.fsync(target.fileno())
        return staged_path
    except Exception:
        if staged_path is not None:
            staged_path.unlink(missing_ok=True)
        raise
    finally:
        if source_fd >= 0:
            os.close(source_fd)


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
        # Revalidate the pathname and independently open it with O_NOFOLLOW.
        # The private staged copy prevents a later pathname swap from changing
        # the bytes consumed by install_global_snapshot().
        current_path = _validated_snapshot_path(path)
        if current_path != path:
            raise ValueError("Gateway snapshot path changed after installer construction.")
        with tempfile.TemporaryDirectory(prefix="dezzta-snapshot-") as staging_directory:
            staged_path = _stage_open_snapshot(path, staging_directory)
            return store.install_global_snapshot(
                str(staged_path),
                expected_source_id=expected_source_id,
            )

    return install
