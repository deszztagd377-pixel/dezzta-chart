"""Provider-neutral demand reference counting for deterministic offline use.

This module is deliberately not wired into ProviderManager or any live source.
It supplies a small, testable ownership primitive for future Stage 2 integration.
"""
from __future__ import annotations

import asyncio
import math
from dataclasses import dataclass
from typing import Protocol
from uuid import uuid4


@dataclass(frozen=True, slots=True, order=True)
class ProviderDemandKey:
    """Identity of one upstream stream, independent of a chart panel."""

    source: str
    venue: str
    dataset: str
    instrument: str
    symbology: str
    channel: str

    def __post_init__(self) -> None:
        # Dataset and input symbology are part of upstream identity: identical
        # instruments in different upstream namespaces must not share a lease.
        for name in ("source", "venue", "dataset", "instrument", "symbology", "channel"):
            value = getattr(self, name)
            if not isinstance(value, str) or not value or value != value.strip():
                raise ValueError(f"{name} must be a non-empty canonical string")
            if len(value) > 128:
                raise ValueError(f"{name} exceeds 128 characters")


class ProviderDemandAdapter(Protocol):
    """Minimal async lifecycle contract; no data or network API is exposed."""

    async def start(self, key: ProviderDemandKey) -> None: ...

    async def stop(self, key: ProviderDemandKey) -> None: ...


@dataclass(frozen=True, slots=True)
class DemandLease:
    """Opaque ownership token; one lease represents one subscriber/key pair."""

    lease_id: str
    subscriber_id: str
    key: ProviderDemandKey


class ProviderDemandCoordinator:
    """Serialize each key independently and start/stop on 0↔1 transitions.

    Duplicate acquire by the same subscriber for the same key is idempotent.
    Releasing an unknown/already-released lease is a no-op returning False.
    If adapter.stop fails, the final lease is retained so callers can retry;
    the coordinator never reports an upstream as stopped when it is not.
    """

    def __init__(self, adapter: ProviderDemandAdapter) -> None:
        if adapter is None or not callable(getattr(adapter, "start", None)) or not callable(
            getattr(adapter, "stop", None)
        ):
            raise TypeError("adapter must provide async start(key) and stop(key)")
        self._adapter = adapter
        self._lock = asyncio.Lock()
        # Slow I/O for one instrument must not block unrelated pair demand.
        self._key_locks: dict[ProviderDemandKey, asyncio.Lock] = {}
        self._leases_by_id: dict[str, DemandLease] = {}
        self._lease_ids_by_key: dict[ProviderDemandKey, set[str]] = {}
        self._lease_by_owner: dict[tuple[str, ProviderDemandKey], str] = {}
        self._pending_release_ids: set[str] = set()
        self._pending_release_tasks: dict[str, asyncio.Task[bool]] = {}
        # A caller can be cancelled after an adapter has begun opening an
        # upstream connection. Keep that startup task visible until it either
        # fails or its compensating stop is confirmed.
        self._orphaned_start_tasks: dict[
            ProviderDemandKey, tuple[str, asyncio.Task[None]]
        ] = {}

    @staticmethod
    def _validate_subscriber(subscriber_id: str) -> None:
        if (
            not isinstance(subscriber_id, str)
            or not subscriber_id
            or subscriber_id != subscriber_id.strip()
            or len(subscriber_id) > 128
        ):
            raise ValueError("subscriber_id must be a non-empty canonical string")

    async def acquire(self, subscriber_id: str, key: ProviderDemandKey) -> DemandLease:
        self._validate_subscriber(subscriber_id)
        if not isinstance(key, ProviderDemandKey):
            raise TypeError("key must be a ProviderDemandKey")
        owner = (subscriber_id, key)
        async with self._lock:
            existing_id = self._lease_by_owner.get(owner)
            if existing_id is not None:
                return self._leases_by_id[existing_id]
            if key in self._orphaned_start_tasks:
                raise RuntimeError("provider startup cleanup is pending for this key")
            key_lock = self._key_locks.setdefault(key, asyncio.Lock())

        # Serialize only this upstream key. A slow connect for pair A must not
        # prevent pair B from acquiring or releasing its independent stream.
        async with key_lock:
            async with self._lock:
                existing_id = self._lease_by_owner.get(owner)
                if existing_id is not None:
                    return self._leases_by_id[existing_id]
                if key in self._orphaned_start_tasks:
                    raise RuntimeError("provider startup cleanup is pending for this key")
                current = self._lease_ids_by_key.get(key)
                if current:
                    lease = DemandLease(uuid4().hex, subscriber_id, key)
                    self._leases_by_id[lease.lease_id] = lease
                    self._lease_by_owner[owner] = lease.lease_id
                    current.add(lease.lease_id)
                    return lease

            # Do not hold the coordinator-wide state lock across network I/O.
            start_task = asyncio.create_task(
                self._adapter.start(key), name="provider-demand-start"
            )
            try:
                await asyncio.shield(start_task)
                async with self._lock:
                    lease = DemandLease(uuid4().hex, subscriber_id, key)
                    self._leases_by_id[lease.lease_id] = lease
                    self._lease_by_owner[owner] = lease.lease_id
                    self._lease_ids_by_key.setdefault(key, set()).add(lease.lease_id)
                    return lease
            except asyncio.CancelledError:
                # If startup succeeded or is still in flight, keep this key
                # unavailable until reconciliation confirms compensating stop.
                async with self._lock:
                    self._orphaned_start_tasks[key] = ("start", start_task)
                raise

    async def release(self, lease: DemandLease | str) -> bool:
        if isinstance(lease, DemandLease):
            lease_id = lease.lease_id
        elif isinstance(lease, str):
            lease_id = lease
        else:
            return False
        if not lease_id:
            return False

        async with self._lock:
            current_lease = self._leases_by_id.get(lease_id)
            if current_lease is None:
                self._pending_release_ids.discard(lease_id)
                return False
            if isinstance(lease, DemandLease) and current_lease != lease:
                return False
            key = current_lease.key
            key_lock = self._key_locks.setdefault(key, asyncio.Lock())

        async with key_lock:
            async with self._lock:
                current_lease = self._leases_by_id.get(lease_id)
                if current_lease is None:
                    self._pending_release_ids.discard(lease_id)
                    return False
                if isinstance(lease, DemandLease) and current_lease != lease:
                    return False
                owners = self._lease_ids_by_key[current_lease.key]
                should_stop = len(owners) == 1

            if should_stop:
                # Retain ownership while stop is pending or fails. Other keys
                # remain independent, while this key cannot be reacquired yet.
                await self._adapter.stop(current_lease.key)

            async with self._lock:
                current_lease = self._leases_by_id.get(lease_id)
                if current_lease is None:
                    return False
                owners = self._lease_ids_by_key[current_lease.key]
                owners.remove(lease_id)
                self._leases_by_id.pop(lease_id, None)
                self._pending_release_ids.discard(lease_id)
                self._lease_by_owner.pop((current_lease.subscriber_id, current_lease.key), None)
                if not owners:
                    self._lease_ids_by_key.pop(current_lease.key, None)
                return True

    async def release_with_retry(
        self,
        lease: DemandLease | str,
        *,
        attempts: int = 3,
        initial_delay: float = 0.05,
    ) -> bool:
        """Retry transient adapter-stop failures without losing lease ownership.

        The final failure is propagated; the lease remains registered so an
        external recovery path can retry it later. Cancellation is never
        swallowed.
        """
        if isinstance(attempts, bool) or not isinstance(attempts, int) or not 1 <= attempts <= 5:
            raise ValueError("attempts must be an integer between 1 and 5")
        if (
            isinstance(initial_delay, bool)
            or not isinstance(initial_delay, (int, float))
            or not math.isfinite(initial_delay)
            or not 0 <= initial_delay <= 1.0
        ):
            raise ValueError("initial_delay must be finite and within [0, 1.0]")

        lease_id = lease.lease_id if isinstance(lease, DemandLease) else lease
        for attempt in range(attempts):
            try:
                return await self.release(lease)
            except asyncio.CancelledError:
                async with self._lock:
                    if isinstance(lease_id, str) and lease_id in self._leases_by_id:
                        self._pending_release_ids.add(lease_id)
                raise
            except Exception:
                if attempt + 1 >= attempts:
                    async with self._lock:
                        if isinstance(lease_id, str) and lease_id in self._leases_by_id:
                            self._pending_release_ids.add(lease_id)
                    raise
                try:
                    await asyncio.sleep(initial_delay * (2**attempt))
                except asyncio.CancelledError:
                    async with self._lock:
                        if isinstance(lease_id, str) and lease_id in self._leases_by_id:
                            self._pending_release_ids.add(lease_id)
                    raise
        return False

    async def retry_pending_releases(self) -> int:
        """Schedule retained cleanup and observe completed results without blocking."""
        recovered = 0
        async with self._lock:
            pending_ids = tuple(sorted(self._pending_release_ids))
            pending_tasks = tuple(self._pending_release_tasks.items())
            orphaned_starts = tuple(self._orphaned_start_tasks.items())

        # Reap completed release attempts first. Failed/cancelled attempts remain
        # in _pending_release_ids and are eligible for a fresh attempt this tick.
        for lease_id, task in pending_tasks:
            if not task.done():
                continue
            try:
                succeeded = task.result()
            except BaseException:
                succeeded = False
            async with self._lock:
                if self._pending_release_tasks.get(lease_id) is task:
                    self._pending_release_tasks.pop(lease_id, None)
                if succeeded:
                    recovered += 1

        for lease_id in pending_ids:
            async with self._lock:
                if lease_id not in self._leases_by_id:
                    self._pending_release_ids.discard(lease_id)
                    continue
                current_task = self._pending_release_tasks.get(lease_id)
                if current_task is not None and not current_task.done():
                    continue
                if current_task is not None:
                    self._pending_release_tasks.pop(lease_id, None)
                cleanup_task = asyncio.create_task(
                    self.release_with_retry(lease_id, attempts=1),
                    name="provider-demand-pending-release",
                )
                self._pending_release_tasks[lease_id] = cleanup_task

            # Let an immediate in-memory/local stop settle in this tick. A
            # stalled network stop remains detached for the next poll cycle.
            await asyncio.sleep(0)
            if not cleanup_task.done():
                continue
            try:
                succeeded = cleanup_task.result()
            except BaseException:
                succeeded = False
            async with self._lock:
                if self._pending_release_tasks.get(lease_id) is cleanup_task:
                    self._pending_release_tasks.pop(lease_id, None)
                if succeeded:
                    recovered += 1

        for key, (phase, task) in orphaned_starts:
            # Reconciliation is a polling worker: never await a potentially
            # stalled network start/stop operation in this loop.
            if not task.done():
                continue

            if phase == "start":
                try:
                    task.result()
                except BaseException:
                    async with self._lock:
                        if self._orphaned_start_tasks.get(key) == (phase, task):
                            self._orphaned_start_tasks.pop(key, None)
                    continue

                cleanup_task = asyncio.create_task(
                    self._adapter.stop(key), name="provider-demand-cancelled-start-stop"
                )
                async with self._lock:
                    if self._orphaned_start_tasks.get(key) != (phase, task):
                        cleanup_task.cancel()
                        continue
                    self._orphaned_start_tasks[key] = ("stop", cleanup_task)
                await asyncio.sleep(0)
                if not cleanup_task.done():
                    continue
                if cleanup_task.cancelled() or cleanup_task.exception() is not None:
                    continue
                cleanup_task.result()
                async with self._lock:
                    current = self._orphaned_start_tasks.get(key)
                    if current is not None and current[1] is cleanup_task:
                        self._orphaned_start_tasks.pop(key, None)
                        recovered += 1
                continue

            if phase != "stop":
                continue

            if task.cancelled() or task.exception() is not None:
                cleanup_task = asyncio.create_task(
                    self._adapter.stop(key), name="provider-demand-cancelled-start-stop-retry"
                )
                async with self._lock:
                    if self._orphaned_start_tasks.get(key) != (phase, task):
                        cleanup_task.cancel()
                        continue
                    self._orphaned_start_tasks[key] = ("stop", cleanup_task)
                await asyncio.sleep(0)
                if not cleanup_task.done():
                    continue
                if cleanup_task.cancelled() or cleanup_task.exception() is not None:
                    continue
                cleanup_task.result()
                async with self._lock:
                    current = self._orphaned_start_tasks.get(key)
                    if current is not None and current[1] is cleanup_task:
                        self._orphaned_start_tasks.pop(key, None)
                        recovered += 1
                continue

            try:
                task.result()
            except BaseException:
                continue
            async with self._lock:
                current = self._orphaned_start_tasks.get(key)
                if current is not None and current[1] is task:
                    self._orphaned_start_tasks.pop(key, None)
                    recovered += 1
        return recovered

    @property
    def pending_release_count(self) -> int:
        return len(self._pending_release_ids) + len(self._orphaned_start_tasks)

    def subscriber_count(self, key: ProviderDemandKey) -> int:
        return len(self._lease_ids_by_key.get(key, ()))

    @property
    def active_keys(self) -> tuple[ProviderDemandKey, ...]:
        return tuple(sorted(self._lease_ids_by_key))

    @property
    def active_lease_count(self) -> int:
        return len(self._leases_by_id)


class InMemoryOfflineProviderAdapter:
    """Deterministic test adapter: records lifecycle only and performs no I/O."""

    def __init__(self) -> None:
        self.active: set[ProviderDemandKey] = set()
        self.start_calls: list[ProviderDemandKey] = []
        self.stop_calls: list[ProviderDemandKey] = []
        self.start_error: BaseException | None = None
        self.stop_error: BaseException | None = None

    async def start(self, key: ProviderDemandKey) -> None:
        if self.start_error is not None:
            raise self.start_error
        if key in self.active:
            raise RuntimeError("offline adapter received duplicate start")
        self.start_calls.append(key)
        self.active.add(key)

    async def stop(self, key: ProviderDemandKey) -> None:
        if self.stop_error is not None:
            raise self.stop_error
        if key not in self.active:
            raise RuntimeError("offline adapter received stop for inactive key")
        self.stop_calls.append(key)
        self.active.remove(key)


__all__ = (
    "DemandLease",
    "InMemoryOfflineProviderAdapter",
    "ProviderDemandAdapter",
    "ProviderDemandCoordinator",
    "ProviderDemandKey",
)
