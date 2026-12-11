"""Server/Pair/Seconds demand owner for the BIQUOTE indicative quote source.

This layer owns no fake data and does not create OHLCV bars. It reconciles
explicit pair/timeframe intent into reference-counted provider leases.
"""
from __future__ import annotations

import asyncio
import re
from dataclasses import dataclass, field
from typing import Iterable

from app.config import SUPPORTED_WEBSOCKET_SECOND_TIMEFRAMES
from app.provider_demand import DemandLease, ProviderDemandCoordinator, ProviderDemandKey

_TIMEFRAME = re.compile(r"^[1-9][0-9]*(?:s|m|h|d|w|M)$")


@dataclass
class _PairDemand:
    key: ProviderDemandKey | None = None
    timeframes: frozenset[str] = frozenset()
    lease: DemandLease | None = None
    generation: int = 0
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)


class BiquoteQuoteDemandOwner:
    """Reconcile Server Master, Pair ON/OFF and Seconds ON/OFF into BIQUOTE leases.

    A pair holds one quote lease regardless of how many eligible chart
    timeframes consume it. Disabling seconds releases the upstream lease only
    when that pair has no remaining non-second timeframe demand.
    """

    def __init__(
        self,
        coordinator: ProviderDemandCoordinator,
        *,
        server_master_enabled: bool = False,
        seconds_enabled: bool = False,
    ) -> None:
        if coordinator is None or not callable(getattr(coordinator, "acquire", None)) or not callable(
            getattr(coordinator, "release", None)
        ):
            raise TypeError("coordinator must provide acquire() and release()")
        if not isinstance(server_master_enabled, bool) or not isinstance(seconds_enabled, bool):
            raise TypeError("server_master_enabled and seconds_enabled must be booleans")
        self._coordinator = coordinator
        self._server_master_enabled = server_master_enabled
        self._seconds_enabled = seconds_enabled
        self._pairs: dict[str, _PairDemand] = {}
        self._state_lock = asyncio.Lock()
        self._closed = False

    @staticmethod
    def _validate_pair_id(pair_id: str) -> None:
        if not isinstance(pair_id, str) or not pair_id or pair_id != pair_id.strip() or len(pair_id) > 96:
            raise ValueError("pair_id must be a non-empty canonical identifier")

    @staticmethod
    def _validate_timeframes(timeframes: Iterable[str]) -> frozenset[str]:
        if isinstance(timeframes, (str, bytes)):
            raise TypeError("timeframes must be an iterable of timeframe strings")
        try:
            values = tuple(timeframes)
        except TypeError as exc:
            raise TypeError("timeframes must be iterable") from exc
        if len(values) > 32 or any(
            not isinstance(value, str) or not _TIMEFRAME.fullmatch(value)
            for value in values
        ):
            raise ValueError("timeframes contains an invalid timeframe")
        second_values = {value for value in values if value.endswith("s")}
        if not second_values.issubset(SUPPORTED_WEBSOCKET_SECOND_TIMEFRAMES):
            raise ValueError("timeframes contains an unsupported second timeframe")
        return frozenset(values)

    def _has_eligible_demand(self, pair: _PairDemand) -> bool:
        if not self._server_master_enabled or pair.key is None or not pair.timeframes:
            return False
        if self._seconds_enabled:
            return True
        return any(not timeframe.endswith("s") for timeframe in pair.timeframes)

    async def _reconcile(self, pair_id: str, pair: _PairDemand) -> None:
        async with pair.lock:
            while True:
                async with self._state_lock:
                    generation = pair.generation
                    key = pair.key
                    desired = not self._closed and self._has_eligible_demand(pair)
                    lease = pair.lease

                if lease is not None and (not desired or lease.key != key):
                    # Keep the recorded lease until the coordinator confirms
                    # the final upstream release. A failure is retryable.
                    await self._coordinator.release(lease)
                    async with self._state_lock:
                        if pair.lease == lease:
                            pair.lease = None
                    continue

                if desired and lease is None:
                    assert key is not None
                    acquired = await self._coordinator.acquire(f"biquote-pair:{pair_id}", key)
                    async with self._state_lock:
                        still_desired = (
                            not self._closed
                            and pair.generation == generation
                            and self._has_eligible_demand(pair)
                            and pair.key == key
                        )
                        if still_desired:
                            pair.lease = acquired
                            continue
                    # Desired state changed while the provider was connecting.
                    # Compensate before returning; never leave a stale ON lease.
                    await self._coordinator.release(acquired)
                    continue

                async with self._state_lock:
                    if pair.generation != generation:
                        continue
                return

    async def _reconcile_changed_pairs(self, pairs: tuple[tuple[str, _PairDemand], ...]) -> None:
        """Reconcile idle pairs without blocking on an in-flight provider connect.

        A pair reconciliation already holding its lock will observe the bumped
        generation after its current await and compensate any stale acquire.
        Waiting here for that same lock would deadlock control-plane changes
        against a slow upstream connect (Server Master OFF must be able to
        invalidate that pending ON operation).
        """
        failures: list[BaseException] = []
        for pair_id, pair in pairs:
            if pair.lock.locked():
                continue
            try:
                await self._reconcile(pair_id, pair)
            except Exception as exc:
                failures.append(exc)
        if failures:
            raise RuntimeError("BIQUOTE demand reconciliation was not fully confirmed") from failures[0]

    async def set_server_master(self, enabled: bool) -> None:
        if not isinstance(enabled, bool):
            raise TypeError("enabled must be a boolean")
        async with self._state_lock:
            if self._closed and enabled:
                raise RuntimeError("BIQUOTE demand owner is closed")
            self._server_master_enabled = enabled
            pairs = tuple(self._pairs.items())
            for _, pair in pairs:
                pair.generation += 1
        await self._reconcile_changed_pairs(pairs)

    async def set_seconds_enabled(self, enabled: bool) -> None:
        if not isinstance(enabled, bool):
            raise TypeError("enabled must be a boolean")
        async with self._state_lock:
            if self._closed and enabled:
                raise RuntimeError("BIQUOTE demand owner is closed")
            self._seconds_enabled = enabled
            pairs = tuple(self._pairs.items())
            for _, pair in pairs:
                pair.generation += 1
        await self._reconcile_changed_pairs(pairs)

    async def set_pair(
        self,
        pair_id: str,
        key: ProviderDemandKey | None,
        timeframes: Iterable[str] = (),
    ) -> None:
        self._validate_pair_id(pair_id)
        if key is not None and (
            not isinstance(key, ProviderDemandKey) or key.source != "biquote"
        ):
            raise ValueError("Pair demand requires a BIQUOTE ProviderDemandKey")
        validated_timeframes = self._validate_timeframes(timeframes)
        if key is None and validated_timeframes:
            raise ValueError("timeframes cannot be enabled without a provider identity")
        async with self._state_lock:
            if self._closed:
                raise RuntimeError("BIQUOTE demand owner is closed")
            pair = self._pairs.setdefault(pair_id, _PairDemand())
            pair.key = key
            pair.timeframes = validated_timeframes
            pair.generation += 1
        await self._reconcile_changed_pairs(((pair_id, pair),))

    async def remove_pair(self, pair_id: str) -> None:
        self._validate_pair_id(pair_id)
        async with self._state_lock:
            pair = self._pairs.get(pair_id)
            if pair is None:
                return
            pair.key = None
            pair.timeframes = frozenset()
            pair.generation += 1
        await self._reconcile_changed_pairs(((pair_id, pair),))
        async with self._state_lock:
            if pair.lease is None and self._pairs.get(pair_id) is pair:
                self._pairs.pop(pair_id, None)

    async def close(self) -> None:
        async with self._state_lock:
            self._closed = True
            self._server_master_enabled = False
            pairs = tuple(self._pairs.items())
            for _, pair in pairs:
                pair.generation += 1
        results = await asyncio.gather(
            *(self._reconcile(pair_id, pair) for pair_id, pair in pairs),
            return_exceptions=True,
        )
        failures = [result for result in results if isinstance(result, BaseException)]
        if failures:
            raise RuntimeError("BIQUOTE demand shutdown was not fully confirmed") from failures[0]

    @property
    def status(self) -> dict[str, object]:
        return {
            "provider": "biquote",
            "serverMasterEnabled": self._server_master_enabled,
            "secondsEnabled": self._seconds_enabled,
            "closed": self._closed,
            "pairCount": len(self._pairs),
            "activePairLeaseCount": sum(pair.lease is not None for pair in self._pairs.values()),
        }


__all__ = ("BiquoteQuoteDemandOwner",)
