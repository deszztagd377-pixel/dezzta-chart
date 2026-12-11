"""Bridge per-series provider demand leases to the shared BIQUOTE socket.

The symbol resolver must use a validated provider mapping. This adapter emits
quote ticks only; it does not synthesize OHLCV bars or traded volume.
"""
from __future__ import annotations

import inspect
from asyncio import Lock
from typing import Any, Callable

from app.provider_demand import ProviderDemandKey
from app.providers.biquote_signalr import (
    BiquoteSignalRAdapter,
    BiquoteSubscription,
    BiquoteTick,
)


SymbolResolver = Callable[[ProviderDemandKey], str]
TickSink = Callable[[ProviderDemandKey, BiquoteTick], Any]


class BiquoteDemandAdapter:
    """Adapt coordinator start/stop calls to BIQUOTE symbol subscriptions.

    One instance is shared by all demand keys. The SignalR adapter multiplexes
    symbols over one upstream socket; the coordinator controls the 0↔1
    transition for each fully qualified ProviderDemandKey.
    """

    def __init__(
        self,
        signalr: BiquoteSignalRAdapter,
        *,
        symbol_for_key: SymbolResolver,
        on_tick: TickSink,
        provider_id: str = "biquote",
    ) -> None:
        if signalr is None or not callable(getattr(signalr, "acquire", None)):
            raise TypeError("signalr must provide async acquire(symbol, on_tick)")
        if not callable(symbol_for_key):
            raise TypeError("symbol_for_key must be callable")
        if not callable(on_tick):
            raise TypeError("on_tick must be callable")
        if not isinstance(provider_id, str) or not provider_id or provider_id != provider_id.strip():
            raise ValueError("provider_id must be a canonical non-empty string")
        self._signalr = signalr
        self._symbol_for_key = symbol_for_key
        self._on_tick = on_tick
        self._provider_id = provider_id
        self._subscriptions: dict[ProviderDemandKey, BiquoteSubscription] = {}
        self._locks: dict[ProviderDemandKey, Lock] = {}

    def _lock_for(self, key: ProviderDemandKey) -> Lock:
        return self._locks.setdefault(key, Lock())

    async def start(self, key: ProviderDemandKey) -> None:
        if not isinstance(key, ProviderDemandKey):
            raise TypeError("key must be a ProviderDemandKey")
        if key.source != self._provider_id:
            raise ValueError("demand key belongs to another provider")
        async with self._lock_for(key):
            if key in self._subscriptions:
                return
            symbol = self._symbol_for_key(key)
            if not isinstance(symbol, str) or not symbol:
                raise ValueError("validated provider mapping did not resolve a symbol")

            async def dispatch(tick: BiquoteTick) -> None:
                result = self._on_tick(key, tick)
                if inspect.isawaitable(result):
                    await result

            subscription = await self._signalr.acquire(symbol, dispatch)
            self._subscriptions[key] = subscription

    async def stop(self, key: ProviderDemandKey) -> None:
        if not isinstance(key, ProviderDemandKey):
            raise TypeError("key must be a ProviderDemandKey")
        async with self._lock_for(key):
            subscription = self._subscriptions.get(key)
            if subscription is None:
                return
            # Keep the subscription recorded if upstream unsubscribe/close is
            # unconfirmed. The coordinator can retry without losing ownership.
            await subscription.release()
            if self._subscriptions.get(key) is subscription:
                self._subscriptions.pop(key, None)

    async def close(self) -> None:
        """Close the shared upstream transport after application-wide drain."""
        close = getattr(self._signalr, "close", None)
        if not callable(close):
            raise RuntimeError("BIQUOTE adapter does not support confirmed close")
        await close()
        self._subscriptions.clear()


__all__ = ("BiquoteDemandAdapter",)
