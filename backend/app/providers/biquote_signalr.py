"""BIQUOTE SignalR market-data adapter.

This adapter is deliberately demand-driven: it opens one upstream SignalR
connection only while at least one local consumer holds a symbol lease.
It emits validated quote ticks; it does not claim OHLCV or traded volume.
"""
from __future__ import annotations

import asyncio
import json
import math
import re
from datetime import datetime, timezone
from dataclasses import dataclass
from typing import Any, Callable

import websockets

_SIGNALR_RECORD_SEPARATOR = "\x1e"
_SYMBOL = re.compile(r"^[A-Z0-9][A-Z0-9._-]{0,31}$")
DEFAULT_HUB_URL = "wss://biquote.io/hubs/tick"


@dataclass(frozen=True, slots=True)
class BiquoteTick:
    symbol: str
    bid: float
    ask: float
    mid: float
    timestamp: int


TickHandler = Callable[[BiquoteTick], Any]


def parse_signalr_frames(payload: str) -> list[dict[str, Any]]:
    """Decode SignalR JSON protocol records; reject malformed frames."""
    if not isinstance(payload, str):
        raise TypeError("SignalR JSON transport must return text frames")
    frames: list[dict[str, Any]] = []
    for raw in payload.split(_SIGNALR_RECORD_SEPARATOR):
        if not raw:
            continue
        value = json.loads(raw)
        if not isinstance(value, dict):
            raise ValueError("SignalR frame must be a JSON object")
        frames.append(value)
    return frames


def _parse_handshake_response(payload: str) -> tuple[dict[str, Any], ...]:
    """Validate the SignalR handshake response and preserve coalesced frames."""
    replies = parse_signalr_frames(payload)
    if not replies or replies[0] != {}:
        # The JSON protocol handshake response is exactly an empty object on
        # success. Treating an arbitrary application frame as the response
        # would silently discard it and falsely mark the connection ready.
        raise ConnectionError("BIQUOTE SignalR handshake rejected")
    return tuple(replies[1:])


def parse_biquote_tick(value: Any) -> BiquoteTick:
    """Validate the documented ReceiveTick payload without fabricating fields."""
    if not isinstance(value, dict):
        raise ValueError("ReceiveTick payload must be an object")
    symbol = value.get("symbol")
    if not isinstance(symbol, str) or not _SYMBOL.fullmatch(symbol):
        raise ValueError("ReceiveTick has an invalid symbol")

    def finite_number(name: str) -> float:
        number = value.get(name)
        if isinstance(number, bool) or not isinstance(number, (int, float)):
            raise ValueError(f"ReceiveTick {name} must be numeric")
        parsed = float(number)
        if not math.isfinite(parsed) or parsed <= 0:
            raise ValueError(f"ReceiveTick {name} must be finite and positive")
        return parsed

    bid = finite_number("bid")
    ask = finite_number("ask")
    if bid > ask:
        raise ValueError("ReceiveTick bid cannot exceed ask")
    raw_timestamp = value.get("timestamp")
    if not isinstance(raw_timestamp, str) or not raw_timestamp.strip():
        raise ValueError("ReceiveTick timestamp must be an ISO 8601 UTC string")
    try:
        parsed_timestamp = datetime.fromisoformat(raw_timestamp.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError("ReceiveTick timestamp is not valid ISO 8601") from exc
    if parsed_timestamp.tzinfo is None or parsed_timestamp.utcoffset() != timezone.utc.utcoffset(parsed_timestamp):
        raise ValueError("ReceiveTick timestamp must include a UTC timezone")
    if parsed_timestamp.microsecond:
        raise ValueError("ReceiveTick timestamp must have whole-second precision")
    timestamp = int(parsed_timestamp.timestamp())
    if timestamp <= 0:
        raise ValueError("ReceiveTick timestamp must be positive")
    mid = (bid + ask) / 2.0
    return BiquoteTick(symbol=symbol, bid=bid, ask=ask, mid=mid, timestamp=timestamp)


def provider_quote_age_seconds(
    provider_timestamp: int,
    received_at: datetime,
    *,
    max_future_skew_seconds: float = 5.0,
) -> float:
    """Return signed provider-quote age; reject implausible future timestamps.

    A small clock skew is tolerated, but future timestamps are never clamped to
    zero because doing so can incorrectly classify a bad quote as fresh.
    """
    if not isinstance(provider_timestamp, int) or isinstance(provider_timestamp, bool) or provider_timestamp <= 0:
        raise ValueError("provider timestamp must be a positive Unix timestamp")
    if not isinstance(received_at, datetime) or received_at.tzinfo is None:
        raise ValueError("received_at must be timezone-aware")
    if max_future_skew_seconds < 0:
        raise ValueError("max_future_skew_seconds cannot be negative")
    provider_time = datetime.fromtimestamp(provider_timestamp, timezone.utc)
    age_seconds = (received_at.astimezone(timezone.utc) - provider_time).total_seconds()
    if age_seconds < -max_future_skew_seconds:
        raise ValueError("provider timestamp is in the future beyond allowed clock skew")
    return age_seconds

class BiquoteSubscription:
    """Idempotent handle for one consumer's demand on a symbol."""

    def __init__(self, adapter: "BiquoteSignalRAdapter", symbol: str, token: int):
        self._adapter = adapter
        self.symbol = symbol
        self._token = token
        self._released = False
        self._release_lock = asyncio.Lock()

    async def release(self) -> None:
        # Mark the handle released only after upstream release is confirmed.
        # If unsubscribe/close times out, a later call must be able to retry.
        async with self._release_lock:
            if self._released:
                return
            await self._adapter._release(self.symbol, self._token)
            self._released = True


class BiquoteSignalRAdapter:
    """One shared SignalR socket with reference-counted symbol subscriptions.

    Call acquire() only after server-side authorization and pair-ON checks.
    The final release unsubscribes the symbol; the final symbol release closes
    the upstream socket. No idle polling or periodic reconnect is performed.
    """

    def __init__(
        self,
        hub_url: str = DEFAULT_HUB_URL,
        *,
        connect: Callable[..., Any] | None = None,
        connect_timeout: float = 12.0,
        invoke_timeout: float = 8.0,
        reconnect_delays: tuple[float, ...] = (1.0, 2.0, 4.0, 8.0, 16.0),
    ) -> None:
        if not isinstance(hub_url, str) or not hub_url.startswith("wss://"):
            raise ValueError("BIQUOTE hub URL must use wss://")
        if connect_timeout <= 0 or invoke_timeout <= 0:
            raise ValueError("timeouts must be positive")
        if not reconnect_delays or any(delay <= 0 for delay in reconnect_delays):
            raise ValueError("reconnect delays must be positive")
        self._url = hub_url
        self._connect = connect or websockets.connect
        self._connect_timeout = connect_timeout
        self._invoke_timeout = invoke_timeout
        self._reconnect_delays = reconnect_delays
        self._lock = asyncio.Lock()
        self._command_lock = asyncio.Lock()
        self._callbacks: dict[str, dict[int, TickHandler]] = {}
        self._ready: dict[str, asyncio.Event] = {}
        self._next_token = 0
        self._next_invocation = 0
        self._pending: dict[str, asyncio.Future[None]] = {}
        self._wire_symbols: set[str] = set()
        self._ws: Any = None
        self._worker: asyncio.Task[None] | None = None
        self._reader: asyncio.Task[None] | None = None
        self._connected = asyncio.Event()
        self._changed = asyncio.Event()
        self._wire_changed = asyncio.Event()
        self._closed_event = asyncio.Event()
        self._closed = False
        self.last_error: str | None = None

    @property
    def status(self) -> dict[str, object]:
        """Expose shutdown evidence for Server Master acknowledgements."""
        return {
            "connected": self._connected.is_set(),
            "workerRunning": self._worker is not None and not self._worker.done(),
            "activeSymbolCount": len(self._callbacks),
            "wireSymbolCount": len(self._wire_symbols),
            "closed": self._closed,
        }

    async def _wait_for_event_or_close(
        self, event: asyncio.Event, timeout: float
    ) -> None:
        """Wait for activation or fail immediately when the adapter closes."""
        event_waiter = asyncio.create_task(event.wait())
        closed_waiter = asyncio.create_task(self._closed_event.wait())
        try:
            done, _ = await asyncio.wait(
                {event_waiter, closed_waiter},
                timeout=timeout,
                return_when=asyncio.FIRST_COMPLETED,
            )
            if not done:
                raise asyncio.TimeoutError
            if self._closed or closed_waiter in done:
                raise RuntimeError("BIQUOTE adapter closed while waiting for activation")
            if event_waiter not in done:
                raise RuntimeError("BIQUOTE activation ended without readiness")
        finally:
            for waiter in (event_waiter, closed_waiter):
                if not waiter.done():
                    waiter.cancel()
            await asyncio.gather(event_waiter, closed_waiter, return_exceptions=True)

    async def acquire(self, symbol: str, on_tick: TickHandler) -> BiquoteSubscription:
        if self._closed:
            raise RuntimeError("BIQUOTE adapter is closed")
        if not isinstance(symbol, str) or not _SYMBOL.fullmatch(symbol):
            raise ValueError("symbol must be a canonical BIQUOTE symbol")
        if not callable(on_tick):
            raise TypeError("on_tick must be callable")
        async with self._lock:
            if self._closed:
                raise RuntimeError("BIQUOTE adapter is closed")
            self._next_token += 1
            token = self._next_token
            self._callbacks.setdefault(symbol, {})[token] = on_tick
            ready_event = self._ready.setdefault(symbol, asyncio.Event())
            ready_event.clear()
            if self._worker is None or self._worker.done():
                self._worker = asyncio.create_task(self._run(), name="biquote-signalr")
            self._changed.set()
        try:
            await self._wait_for_event_or_close(self._connected, self._connect_timeout)
            await self._wait_for_event_or_close(ready_event, self._connect_timeout)
            async with self._lock:
                if self._closed or token not in self._callbacks.get(symbol, {}):
                    raise RuntimeError("BIQUOTE subscription was closed before activation")
        except BaseException:
            try:
                await asyncio.shield(self._release(symbol, token))
            except BaseException:
                pass
            raise
        return BiquoteSubscription(self, symbol, token)

    async def _release(self, symbol: str, token: int) -> None:
        async with self._lock:
            # Closing the adapter closes the shared transport itself, which
            # releases every upstream symbol even if no Unsubscribe frame can
            # be sent (for example, while the handshake is still pending).
            if self._closed:
                return
            consumers = self._callbacks.get(symbol)
            if consumers is not None:
                consumers.pop(token, None)
                if not consumers:
                    self._callbacks.pop(symbol, None)
                    self._ready.pop(symbol, None)
            symbol_still_demanded = symbol in self._callbacks
            self._changed.set()
            idle = not self._callbacks
        if not symbol_still_demanded and self._worker is not None:
            if idle:
                try:
                    await asyncio.wait_for(asyncio.shield(self._worker), timeout=10.0)
                except asyncio.TimeoutError:
                    self.last_error = "upstream_close_unconfirmed"
                    raise RuntimeError("BIQUOTE upstream shutdown was not confirmed")
            else:
                try:
                    while symbol in self._wire_symbols:
                        self._wire_changed.clear()
                        if symbol not in self._wire_symbols:
                            break
                        await asyncio.wait_for(self._wire_changed.wait(), timeout=10.0)
                except asyncio.TimeoutError as exc:
                    self.last_error = "symbol_unsubscribe_unconfirmed"
                    raise RuntimeError("BIQUOTE symbol unsubscribe was not confirmed") from exc

    async def close(self) -> None:
        self._closed = True
        self._closed_event.set()
        async with self._lock:
            self._callbacks.clear()
            self._ready.clear()
            self._changed.set()
        worker = self._worker
        if worker is not None and not worker.done():
            # A worker may be blocked before a socket is established (DNS,
            # TCP/TLS, or SignalR handshake). Waiting for its normal reconnect
            # timeout can leave close() hanging after all demand is gone.
            # Cancellation unwinds the websockets context manager and closes
            # an established transport; no provider subscription survives it.
            worker.cancel()
        if worker is not None:
            try:
                await asyncio.wait_for(asyncio.shield(worker), timeout=10.0)
            except asyncio.CancelledError:
                if not worker.cancelled():
                    raise
            except asyncio.TimeoutError as exc:
                self.last_error = "upstream_close_unconfirmed"
                raise RuntimeError("BIQUOTE upstream shutdown was not confirmed") from exc

    async def _invoke(self, target: str, arguments: list[Any]) -> None:
        ws = self._ws
        if ws is None:
            raise ConnectionError("BIQUOTE SignalR socket is not connected")
        self._next_invocation += 1
        invocation_id = str(self._next_invocation)
        future = asyncio.get_running_loop().create_future()
        self._pending[invocation_id] = future
        frame = {
            "type": 1,
            "invocationId": invocation_id,
            "target": target,
            "arguments": arguments,
        }
        try:
            await ws.send(json.dumps(frame, separators=(",", ":")) + _SIGNALR_RECORD_SEPARATOR)
            await asyncio.wait_for(future, timeout=self._invoke_timeout)
        finally:
            self._pending.pop(invocation_id, None)

    async def _sync_subscriptions(self) -> None:
        async with self._command_lock:
            async with self._lock:
                desired = set(self._callbacks)
            add = sorted(desired - self._wire_symbols)
            remove = sorted(self._wire_symbols - desired)
            if add:
                await self._invoke("Subscribe", [add])
                self._wire_symbols.update(add)
            if remove:
                await self._invoke("Unsubscribe", [remove])
                self._wire_symbols.difference_update(remove)
            async with self._lock:
                for symbol in desired:
                    event = self._ready.get(symbol)
                    if event is not None:
                        event.set()
            self._wire_changed.set()

    async def _handle_frame(self, frame: dict[str, Any]) -> None:
        """Dispatch one decoded SignalR frame."""
        kind = frame.get("type")
        if kind == 3:
            invocation_id = frame.get("invocationId")
            future = self._pending.get(str(invocation_id))
            if future is not None and not future.done():
                error = frame.get("error")
                if error:
                    future.set_exception(RuntimeError("BIQUOTE invocation failed"))
                else:
                    future.set_result(None)
        elif kind == 1 and frame.get("target") == "ReceiveTick":
            args = frame.get("arguments")
            if not isinstance(args, list) or len(args) != 1:
                raise ValueError("Malformed BIQUOTE ReceiveTick event")
            tick = parse_biquote_tick(args[0])
            async with self._lock:
                callbacks = tuple(self._callbacks.get(tick.symbol, {}).values())
            for callback in callbacks:
                try:
                    result = callback(tick)
                    if asyncio.iscoroutine(result):
                        await result
                except Exception:
                    # One consumer callback must not terminate other consumers.
                    continue
        elif kind == 7:
            raise ConnectionError("BIQUOTE SignalR server closed the connection")

    async def _reader_loop(
        self, ws: Any, initial_frames: tuple[dict[str, Any], ...] = ()
    ) -> None:
        # SignalR permits application frames to follow the handshake response
        # in the same transport message. Preserve and dispatch them instead of
        # silently discarding the remainder of that first WebSocket payload.
        for frame in initial_frames:
            await self._handle_frame(frame)
        async for payload in ws:
            for frame in parse_signalr_frames(payload):
                await self._handle_frame(frame)

    async def _run(self) -> None:
        attempt = 0
        while True:
            async with self._lock:
                if not self._callbacks:
                    break
            try:
                async with self._connect(
                    self._url,
                    ping_interval=20,
                    ping_timeout=20,
                    close_timeout=5,
                    max_size=1_048_576,
                ) as ws:
                    await ws.send(
                        json.dumps({"protocol": "json", "version": 1}, separators=(",", ":"))
                        + _SIGNALR_RECORD_SEPARATOR
                    )
                    handshake = await asyncio.wait_for(ws.recv(), timeout=self._connect_timeout)
                    post_handshake_frames = _parse_handshake_response(handshake)
                    self._ws = ws
                    self._wire_symbols.clear()
                    self._reader = asyncio.create_task(
                        self._reader_loop(ws, post_handshake_frames),
                        name="biquote-signalr-reader",
                    )
                    self._connected.set()
                    await self._sync_subscriptions()
                    attempt = 0
                    while True:
                        async with self._lock:
                            idle = not self._callbacks
                        if idle:
                            break
                        changed = asyncio.create_task(
                            self._changed.wait(),
                            name="biquote-signalr-change-wait",
                        )
                        try:
                            done, _ = await asyncio.wait(
                                {self._reader, changed},
                                return_when=asyncio.FIRST_COMPLETED,
                            )
                            if self._reader in done:
                                self._reader.result()
                                raise ConnectionError("BIQUOTE SignalR reader stopped")
                            changed.result()
                            self._changed.clear()
                            await self._sync_subscriptions()
                        finally:
                            # Cancellation/reader failure must not orphan a
                            # waiter on the shared change event across reconnects.
                            if not changed.done():
                                changed.cancel()
                            await asyncio.gather(changed, return_exceptions=True)
                    if self._wire_symbols:
                        await self._sync_subscriptions()
                    break
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self.last_error = type(exc).__name__
                # Consume stale state changes from the failed connection before
                # checking demand. Any later acquire/release sets the event again.
                self._changed.clear()
                async with self._lock:
                    active = bool(self._callbacks)
                if not active:
                    break
                delay = self._reconnect_delays[min(attempt, len(self._reconnect_delays) - 1)]
                attempt += 1
                # Wake immediately when the final lease is released or a new
                # demand arrives; never keep an idle reconnect timer alive.
                try:
                    await asyncio.wait_for(self._changed.wait(), timeout=delay)
                except asyncio.TimeoutError:
                    pass
                self._changed.clear()
            finally:
                self._connected.clear()
                self._ws = None
                self._wire_symbols.clear()
                reader, self._reader = self._reader, None
                if reader is not None and not reader.done():
                    reader.cancel()
                    await asyncio.gather(reader, return_exceptions=True)
                for future in tuple(self._pending.values()):
                    if not future.done():
                        future.set_exception(ConnectionError("BIQUOTE connection reset"))
        self._connected.clear()
        # An acquire can arrive after the idle check but while the socket
        # context is closing. In that window it sees this task as active and
        # does not start another worker. Reconcile demand after teardown so
        # that such a lease cannot be stranded until its activation timeout.
        current_task = asyncio.current_task()
        async with self._lock:
            if self._worker is current_task:
                self._worker = None
                if self._callbacks and not self._closed:
                    self._worker = asyncio.create_task(
                        self._run(), name="biquote-signalr"
                    )


__all__ = (
    "BiquoteSignalRAdapter",
    "BiquoteSubscription",
    "BiquoteTick",
    "parse_biquote_tick",
    "parse_signalr_frames",
)
