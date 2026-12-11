"""Demand-driven BIQUOTE adapter that relays real indicative quote ticks."""
from __future__ import annotations
import asyncio
from typing import Callable
from app.provider_demand import ProviderDemandKey
from app.providers.biquote_quote_relay import BiquoteQuoteRelay
from app.providers.biquote_signalr import BiquoteSignalRAdapter, BiquoteSubscription, BiquoteTick

SymbolResolver = Callable[[ProviderDemandKey], str]

class BiquoteDemandAdapter:
    """ProviderDemandAdapter backed by one shared BIQUOTE SignalR connection."""
    def __init__(self, signalr: BiquoteSignalRAdapter, relay: BiquoteQuoteRelay, *, resolve_symbol: SymbolResolver) -> None:
        if signalr is None or not callable(getattr(signalr, "acquire", None)):
            raise TypeError("signalr must provide async acquire(symbol, on_tick)")
        if relay is None or not callable(getattr(relay, "publish", None)):
            raise TypeError("relay must provide async publish(key, tick)")
        if not callable(resolve_symbol):
            raise TypeError("resolve_symbol must be callable")
        self._signalr, self._relay, self._resolve_symbol = signalr, relay, resolve_symbol
        self._subscriptions: dict[ProviderDemandKey, BiquoteSubscription] = {}
        self._locks: dict[ProviderDemandKey, asyncio.Lock] = {}
        self._state_lock = asyncio.Lock()
        self.last_error: str | None = None

    async def start(self, key: ProviderDemandKey) -> None:
        if not isinstance(key, ProviderDemandKey) or key.source != "biquote":
            raise ValueError("Only BIQUOTE provider demand keys are supported")
        async with self._state_lock:
            lock = self._locks.setdefault(key, asyncio.Lock())
        async with lock:
            async with self._state_lock:
                if key in self._subscriptions:
                    raise RuntimeError("BIQUOTE demand key is already active")
            symbol = self._resolve_symbol(key)
            if not isinstance(symbol, str) or not symbol or symbol != symbol.strip() or symbol != symbol.upper():
                raise ValueError("Registered BIQUOTE symbol mapping is missing or invalid")
            async def publish_tick(tick: BiquoteTick) -> None:
                if tick.symbol != symbol:
                    self.last_error = "provider_symbol_mismatch"
                    return
                try:
                    await self._relay.publish(key, tick)
                except Exception as exc:
                    self.last_error = type(exc).__name__
            subscription = await self._signalr.acquire(symbol, publish_tick)
            async with self._state_lock:
                self._subscriptions[key] = subscription
                self.last_error = None

    async def stop(self, key: ProviderDemandKey) -> None:
        if not isinstance(key, ProviderDemandKey) or key.source != "biquote":
            raise ValueError("Only BIQUOTE provider demand keys are supported")
        async with self._state_lock:
            lock = self._locks.setdefault(key, asyncio.Lock())
        async with lock:
            async with self._state_lock:
                subscription = self._subscriptions.get(key)
            if subscription is None:
                raise RuntimeError("BIQUOTE demand key is not active")
            await subscription.release()
            async with self._state_lock:
                if self._subscriptions.get(key) is subscription:
                    self._subscriptions.pop(key, None)
                self.last_error = None

    async def close(self) -> None:
        async with self._state_lock:
            keys = tuple(self._subscriptions)
        failures = []
        for key in keys:
            try:
                await self.stop(key)
            except BaseException as exc:
                failures.append(exc)
        if failures:
            self.last_error = "subscription_release_failed"
            raise RuntimeError("BIQUOTE demand shutdown was not fully confirmed") from failures[0]
        close = getattr(self._signalr, "close", None)
        if callable(close):
            await close()

    @property
    def active_keys(self) -> tuple[ProviderDemandKey, ...]:
        return tuple(self._subscriptions)

__all__ = ("BiquoteDemandAdapter",)
