"""Bridge per-series provider demand leases to the shared BIQUOTE socket.

The symbol resolver must use a validated provider mapping. This adapter emits
quote ticks only; it does not synthesize OHLCV bars or traded volume.
"""
from __future__ import annotations

import inspect
import time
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



def registry_symbol_resolver(
    registry: Any,
    *,
    provider_id: str = "biquote",
    now_ns: Callable[[], int] = time.time_ns,
) -> SymbolResolver:
    """Resolve exactly one currently valid registry mapping for a canonical ID.

    ProviderDemandKey.instrument must contain the canonical instrument UUID,
    not a client-supplied raw symbol. Ambiguous, missing, expired, or mismatched
    mappings fail closed.
    """
    if registry is None or not any(
        callable(getattr(registry, method, None))
        for method in ("list_provider_symbol_mappings", "list_provider_mappings")
    ):
        raise TypeError("registry must provide provider symbol mappings for a canonical ID")
    if not isinstance(provider_id, str) or not provider_id or provider_id != provider_id.strip():
        raise ValueError("provider_id must be a canonical non-empty string")
    if not callable(now_ns):
        raise TypeError("now_ns must be callable")

    def resolve(key: ProviderDemandKey) -> str:
        if not isinstance(key, ProviderDemandKey):
            raise TypeError("key must be a ProviderDemandKey")
        if key.source != provider_id:
            raise ValueError("demand key belongs to another provider")
        timestamp_ns = now_ns()
        if type(timestamp_ns) is not int or timestamp_ns <= 0:
            raise ValueError("current mapping timestamp must be a positive integer")
        list_mappings = getattr(registry, "list_provider_symbol_mappings", None)
        if not callable(list_mappings):
            list_mappings = getattr(registry, "list_provider_mappings", None)
        if not callable(list_mappings):
            raise TypeError("registry does not provide provider symbol mappings")
        mappings = list_mappings(key.instrument)
        active = [
            mapping
            for mapping in mappings
            if mapping.provider == provider_id
            and mapping.dataset == key.dataset.upper()
            and mapping.valid_from_ns <= timestamp_ns
            and (mapping.valid_to_ns is None or timestamp_ns < mapping.valid_to_ns)
        ]
        if len(active) != 1:
            raise ValueError("provider mapping is missing, expired, or ambiguous")
        symbol = active[0].raw_symbol
        if not isinstance(symbol, str) or not symbol:
            raise ValueError("provider mapping has no valid raw symbol")
        return symbol

    return resolve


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
        self._close_lock = Lock()
        self._closed = False

    def _lock_for(self, key: ProviderDemandKey) -> Lock:
        return self._locks.setdefault(key, Lock())

    async def start(self, key: ProviderDemandKey) -> None:
        if not isinstance(key, ProviderDemandKey):
            raise TypeError("key must be a ProviderDemandKey")
        if key.source != self._provider_id:
            raise ValueError("demand key belongs to another provider")
        async with self._lock_for(key):
            if self._closed:
                raise RuntimeError("BIQUOTE demand adapter is closed")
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
            # Application shutdown can race a slow SignalR handshake. Never
            # publish a newly acquired lease after close() has started.
            if self._closed:
                await subscription.release()
                raise RuntimeError("BIQUOTE demand adapter closed during startup")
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
        """Close the shared upstream transport after application-wide drain.

        Close is idempotent and serialized. The closed flag is set before the
        first await so concurrent or late starts fail closed. If transport
        shutdown is not confirmed, retain subscription bookkeeping for a
        subsequent close attempt.
        """
        async with self._close_lock:
            self._closed = True
            close = getattr(self._signalr, "close", None)
            if not callable(close):
                raise RuntimeError("BIQUOTE adapter does not support confirmed close")
            await close()
            self._subscriptions.clear()


__all__ = ("BiquoteDemandAdapter", "registry_symbol_resolver")
