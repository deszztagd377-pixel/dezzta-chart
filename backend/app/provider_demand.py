"""Provider-neutral demand leases for shared upstream lifecycle management.

The coordinator is transport-agnostic. The application wires it to the live
provider manager for authorized market-data subscriptions and uses the
in-memory adapter separately for offline fixtures. No network I/O is performed
by this module itself.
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


class DemandDrivenLiveProvider(Protocol):
    """Narrow lifecycle surface exposed by the real provider manager."""

    async def start_live(self) -> bool: ...

    async def stop_live(self) -> None: ...


class ProviderManagerDemandAdapter:
    """Bind one logical configured-symbol upstream to the provider manager."""

    def __init__(self, provider: DemandDrivenLiveProvider, upstream_key: ProviderDemandKey) -> None:
        if provider is None or not callable(getattr(provider, "start_live", None)) or not callable(
            getattr(provider, "stop_live", None)
        ):
            raise TypeError("provider must provide async start_live() and stop_live()")
        if not isinstance(upstream_key, ProviderDemandKey):
            raise TypeError("upstream_key must be a ProviderDemandKey")
        self._provider = provider
        self._upstream_key = upstream_key

    async def start(self, key: ProviderDemandKey) -> None:
        if key != self._upstream_key:
            raise ValueError("provider adapter received an unknown upstream key")
        if await self._provider.start_live() is not True:
            raise RuntimeError("live provider is not eligible to start")

    async def stop(self, key: ProviderDemandKey) -> None:
        if key != self._upstream_key:
            raise ValueError("provider adapter received an unknown upstream key")
        await self._provider.stop_live()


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
    """Serialize acquire/release and start/stop each key on 0↔1 transitions.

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
        self._leases_by_id: dict[str, DemandLease] = {}
        self._lease_ids_by_key: dict[ProviderDemandKey, set[str]] = {}
        self._lease_by_owner: dict[tuple[str, ProviderDemandKey], str] = {}
        self._pending_release_ids: set[str] = set()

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

            current = self._lease_ids_by_key.get(key)
            if not current:
                # Do not publish ownership until upstream startup succeeds.
                await self._adapter.start(key)

            lease = DemandLease(uuid4().hex, subscriber_id, key)
            self._leases_by_id[lease.lease_id] = lease
            self._lease_by_owner[owner] = lease.lease_id
            self._lease_ids_by_key.setdefault(key, set()).add(lease.lease_id)
            return lease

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
            # A copied/forged token must not release another owner's lease.
            # String IDs remain supported for internal recovery paths.
            if isinstance(lease, DemandLease) and current_lease != lease:
                return False
            owners = self._lease_ids_by_key[current_lease.key]
            if len(owners) == 1:
                # Preserve the final lease if stop fails; caller can retry.
                await self._adapter.stop(current_lease.key)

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
        """Retry disconnected owners' retained leases; return successful releases."""
        async with self._lock:
            pending_ids = tuple(sorted(self._pending_release_ids))
        recovered = 0
        for lease_id in pending_ids:
            try:
                if await self.release_with_retry(lease_id, attempts=1):
                    recovered += 1
            except Exception:
                # Keep the lease queued; a later worker tick can retry it.
                continue
        return recovered

    async def release_all(
        self,
        *,
        attempts: int = 3,
        initial_delay: float = 0.05,
    ) -> int:
        """Release every outstanding lease during orderly application shutdown.

        Failed final releases remain registered and queued for the normal
        recovery loop; callers must not assume they were stopped.
        """
        async with self._lock:
            lease_ids = tuple(sorted(self._leases_by_id))
        released = 0
        for lease_id in lease_ids:
            try:
                if await self.release_with_retry(
                    lease_id,
                    attempts=attempts,
                    initial_delay=initial_delay,
                ):
                    released += 1
            except asyncio.CancelledError:
                raise
            except Exception:
                continue
        return released

    @property
    def pending_release_count(self) -> int:
        return len(self._pending_release_ids)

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
    "ProviderManagerDemandAdapter",
    "ProviderDemandCoordinator",
    "ProviderDemandKey",
)
