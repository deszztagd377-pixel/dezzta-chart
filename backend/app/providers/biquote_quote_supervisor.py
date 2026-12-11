"""Reconcile shared authenticated pair demand into the single BIQUOTE source owner.

The Redis pair registry is the cross-replica control plane. Only the replica
holding the BIQUOTE source-owner lease should run this supervisor. Quote
consumers acquire/release registry leases; this process turns the currently
active canonical identities into upstream BIQUOTE subscriptions.
"""
from __future__ import annotations

import asyncio
from typing import Any, Callable

from app.provider_demand import ProviderDemandKey
from app.providers.biquote_quote_owner import BiquoteQuoteDemandOwner
from app.websocket_pair_demand import PairDemandIdentity, RedisPairDemandRegistry


class BiquoteQuoteDemandSupervisor:
    """Poll distributed pair leases and reconcile the local source-owner runtime."""

    def __init__(
        self,
        owner: BiquoteQuoteDemandOwner,
        registry: RedisPairDemandRegistry,
        *,
        poll_interval_seconds: float = 1.0,
        server_master_state: Callable[[], Any] | None = None,
        production: bool = False,
    ) -> None:
        if owner is None or not callable(getattr(owner, "set_pair", None)):
            raise TypeError("owner must provide BIQUOTE pair-demand operations")
        if registry is None or not callable(getattr(registry, "active_pair_identities", None)):
            raise TypeError("registry must provide active_pair_identities()")
        if (
            isinstance(poll_interval_seconds, bool)
            or not isinstance(poll_interval_seconds, (int, float))
            or not 0.1 <= float(poll_interval_seconds) <= 30.0
        ):
            raise ValueError("poll_interval_seconds must be between 0.1 and 30 seconds")
        self._owner = owner
        self._registry = registry
        if server_master_state is not None and not callable(server_master_state):
            raise TypeError("server_master_state must be callable")
        if type(production) is not bool:
            raise TypeError("production must be a boolean")
        self._server_master_state = server_master_state
        self._production = production
        self._poll_interval = float(poll_interval_seconds)
        self._active: dict[str, ProviderDemandKey] = {}
        self._last_server_master_enabled: bool | None = None
        self._stop = asyncio.Event()
        self._task: asyncio.Task[None] | None = None
        self._closed = False
        self.last_error_code: str | None = None

    @staticmethod
    def _pair_id(identity: PairDemandIdentity) -> str:
        # Identity values are validated canonical ASCII fields. Keep the
        # source-owner pair key deterministic across process restarts.
        return "biquote:" + ":".join((
            identity.provider,
            identity.venue,
            identity.dataset,
            identity.canonical_instrument_id,
        ))

    @staticmethod
    def _demand_key(identity: PairDemandIdentity) -> ProviderDemandKey:
        if identity.provider != "biquote":
            raise ValueError("Only BIQUOTE identities may enter this source owner")
        return ProviderDemandKey(
            source="biquote",
            venue=identity.venue,
            dataset=identity.dataset,
            instrument=identity.canonical_instrument_id,
            symbology="canonical_id",
            channel="quote",
        )

    async def reconcile_once(self) -> int:
        """Apply one authoritative Redis snapshot; fail closed on control-plane loss."""
        if self._closed:
            raise RuntimeError("BIQUOTE demand supervisor is closed")
        try:
            identities = await self._registry.active_pair_identities()
        except Exception as exc:
            self.last_error_code = type(exc).__name__[:64]
            # Without a confirmed demand snapshot, retaining subscriptions
            # would turn a Redis outage into an unbounded source-on condition.
            await self._owner.set_server_master(False)
            raise RuntimeError("BIQUOTE distributed demand snapshot is unavailable") from exc

        desired: dict[str, ProviderDemandKey] = {}
        for identity in identities:
            if not isinstance(identity, PairDemandIdentity):
                raise RuntimeError("Redis returned a non-canonical pair identity")
            if identity.provider != "biquote":
                continue
            pair_id = self._pair_id(identity)
            desired[pair_id] = self._demand_key(identity)

        # Add/update desired pairs first. A failed acquire leaves the old
        # active set intact so the next poll can retry without losing ownership.
        for pair_id, key in desired.items():
            if self._active.get(pair_id) != key:
                await self._owner.set_pair(pair_id, key, (), quote_enabled=True)

        for pair_id in tuple(self._active):
            if pair_id not in desired:
                await self._owner.remove_pair(pair_id)

        self._active = desired
        self.last_error_code = None
        return len(desired)

    async def run(self) -> None:
        """Run until stopped; caller must already hold the exclusive source lease."""
        if self._closed:
            raise RuntimeError("BIQUOTE demand supervisor is closed")
        if self._task is not None:
            raise RuntimeError("BIQUOTE demand supervisor is already running")
        self._task = asyncio.current_task()
        try:
            # Server Master is authoritative; OFF never opens the upstream.
            self._last_server_master_enabled = None
            await self._owner.set_server_master(False)
            self._last_server_master_enabled = False
            while not self._stop.is_set():
                enabled = False
                if self._server_master_state is not None:
                    try:
                        state = self._server_master_state()
                        if asyncio.iscoroutine(state):
                            state = await state
                        enabled = (
                            isinstance(state, dict)
                            and state.get("enabled") is True
                            and (not self._production or state.get("scope") == "shared")
                        )
                    except Exception as exc:
                        self.last_error_code = type(exc).__name__[:64]
                        enabled = False
                if enabled != self._last_server_master_enabled:
                    await self._owner.set_server_master(enabled)
                    self._last_server_master_enabled = enabled
                if enabled:
                    await self.reconcile_once()
                try:
                    await asyncio.wait_for(self._stop.wait(), timeout=self._poll_interval)
                except asyncio.TimeoutError:
                    pass
        except asyncio.CancelledError:
            raise
        except Exception:
            self.last_error_code = self.last_error_code or "reconciliation_failed"
            raise
        finally:
            self._task = None
            if self._last_server_master_enabled is not False:
                await self._owner.set_server_master(False)
            self._last_server_master_enabled = False

    async def stop(self) -> None:
        self._stop.set()
        task = self._task
        if task is not None and task is not asyncio.current_task():
            await task

    async def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        self._stop.set()
        task = self._task
        if task is not None and task is not asyncio.current_task():
            await task
        # close() drains any lease retained after a failed pair reconciliation.
        await self._owner.close()
        self._active.clear()


__all__ = ("BiquoteQuoteDemandSupervisor",)
