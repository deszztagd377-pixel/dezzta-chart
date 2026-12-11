import json

import pytest

from app.providers.biquote_signalr import (
    BiquoteTick,
    _parse_handshake_response,
    parse_biquote_tick,
    parse_signalr_frames,
)


def test_parse_signalr_json_records():
    frames = parse_signalr_frames('{"type":6}\x1e{"type":1,"target":"ReceiveTick","arguments":[]}\x1e')
    assert frames == [
        {"type": 6},
        {"type": 1, "target": "ReceiveTick", "arguments": []},
    ]




def test_signalr_handshake_requires_empty_success_response_and_preserves_following_frames():
    tick_frame = {
        "type": 1,
        "target": "ReceiveTick",
        "arguments": [{
            "symbol": "EURUSD",
            "bid": 1.08,
            "ask": 1.10,
            "timestamp": "2026-02-24T10:30:00Z",
        }],
    }
    assert _parse_handshake_response("{}\x1e" + json.dumps(tick_frame) + "\x1e") == (tick_frame,)

    with pytest.raises(ConnectionError, match="handshake rejected"):
        _parse_handshake_response(json.dumps(tick_frame) + "\x1e")
    with pytest.raises(ConnectionError, match="handshake rejected"):
        _parse_handshake_response('{"error":"unsupported protocol"}\x1e')
    with pytest.raises(ConnectionError, match="handshake rejected"):
        _parse_handshake_response("")


def test_parse_signalr_rejects_non_object_and_invalid_json():
    with pytest.raises(ValueError):
        parse_signalr_frames('[]\x1e')
    with pytest.raises(json.JSONDecodeError):
        parse_signalr_frames('{broken\x1e')
    with pytest.raises(TypeError):
        parse_signalr_frames(b'{"type":6}\x1e')


def test_parse_biquote_tick_uses_midpoint_and_preserves_source_timestamp():
    tick = parse_biquote_tick({
        "symbol": "EURUSD",
        "bid": 1.08,
        "ask": 1.10,
        "timestamp": "2026-02-24T10:30:00Z",
    })
    assert tick == BiquoteTick(
        symbol="EURUSD",
        bid=1.08,
        ask=1.10,
        mid=1.09,
        timestamp=1_771_929_000,
    )


@pytest.mark.parametrize("payload", [
    None,
    [],
    {"symbol": "EURUSD", "bid": True, "ask": 1.1, "timestamp": 1_765_000_000},
    {"symbol": "EURUSD", "bid": 1.2, "ask": 1.1, "timestamp": 1_765_000_000},
    {"symbol": "EURUSD", "bid": float("nan"), "ask": 1.1, "timestamp": 1_765_000_000},
    {"symbol": "EURUSD", "bid": 1.0, "ask": 1.1, "timestamp": True},
    {"symbol": "EURUSD", "bid": 1.0, "ask": 1.1, "timestamp": "2026-02-24T10:30:00"},
    {"symbol": "EURUSD", "bid": 1.0, "ask": 1.1, "timestamp": "2026-02-24T11:30:00+01:00"},
    {"symbol": "EURUSD", "bid": 1.0, "ask": 1.1, "timestamp": "2026-02-24T10:30:00.500Z"},
    {"symbol": "EURUSD", "bid": 1.0, "ask": 1.1, "timestamp": "not-a-date"},
    {"symbol": "bad symbol", "bid": 1.0, "ask": 1.1, "timestamp": 1_765_000_000},
])
def test_parse_biquote_tick_fails_closed(payload):
    with pytest.raises((TypeError, ValueError)):
        parse_biquote_tick(payload)


class _FakeSignalRSocket:
    def __init__(self):
        import asyncio
        self.queue = asyncio.Queue()
        self.sent = []
        self.closed = asyncio.Event()

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        self.closed.set()
        await self.queue.put(None)

    async def send(self, payload):
        self.sent.append(payload)
        frame = parse_signalr_frames(payload)[0]
        if frame.get("type") == 1:
            await self.queue.put(json.dumps({
                "type": 3,
                "invocationId": frame["invocationId"],
            }) + "\x1e")

    async def recv(self):
        return getattr(self, "handshake_payload", "{}\x1e")

    def __aiter__(self):
        return self

    async def __anext__(self):
        payload = await self.queue.get()
        if payload is None:
            raise StopAsyncIteration
        return payload

    async def emit_tick(self, payload):
        await self.queue.put(json.dumps({
            "type": 1,
            "target": "ReceiveTick",
            "arguments": [payload],
        }) + "\x1e")


def _invocations(socket, target):
    return [
        frame
        for payload in socket.sent
        for frame in parse_signalr_frames(payload)
        if frame.get("type") == 1 and frame.get("target") == target
    ]


@pytest.mark.asyncio
async def test_shared_symbol_lease_subscribes_once_and_closes_after_final_release():
    import asyncio
    from app.providers.biquote_signalr import BiquoteSignalRAdapter

    socket = _FakeSignalRSocket()
    adapter = BiquoteSignalRAdapter(
        connect=lambda *args, **kwargs: socket,
        connect_timeout=1,
        invoke_timeout=1,
    )
    received = []
    first = await adapter.acquire("EURUSD", received.append)
    second = await adapter.acquire("EURUSD", received.append)

    assert len(_invocations(socket, "Subscribe")) == 1
    await socket.emit_tick({
        "symbol": "EURUSD",
        "bid": 1.08,
        "ask": 1.10,
        "timestamp": "2026-02-24T10:30:00Z",
    })
    for _ in range(10):
        if received:
            break
        await asyncio.sleep(0)
    assert len(received) == 2

    await first.release()
    assert not _invocations(socket, "Unsubscribe")
    await second.release()
    await asyncio.wait_for(socket.closed.wait(), timeout=1)
    assert len(_invocations(socket, "Unsubscribe")) == 1
    assert _invocations(socket, "Unsubscribe")[0]["arguments"] == [["EURUSD"]]


@pytest.mark.asyncio
async def test_subscription_release_can_retry_after_unconfirmed_failure():
    from app.providers.biquote_signalr import BiquoteSubscription

    class _ReleaseOnceFails:
        def __init__(self):
            self.calls = 0

        async def _release(self, symbol, token):
            self.calls += 1
            assert symbol == "EURUSD"
            assert token == 7
            if self.calls == 1:
                raise RuntimeError("upstream shutdown was not confirmed")

    adapter = _ReleaseOnceFails()
    subscription = BiquoteSubscription(adapter, "EURUSD", 7)

    with pytest.raises(RuntimeError, match="not confirmed"):
        await subscription.release()

    await subscription.release()
    await subscription.release()
    assert adapter.calls == 2


@pytest.mark.asyncio
async def test_close_is_idempotent_and_prevents_new_leases():
    from app.providers.biquote_signalr import BiquoteSignalRAdapter

    socket = _FakeSignalRSocket()
    adapter = BiquoteSignalRAdapter(
        connect=lambda *args, **kwargs: socket,
        connect_timeout=1,
        invoke_timeout=1,
    )
    subscription = await adapter.acquire("EURUSD", lambda tick: None)
    await adapter.close()
    await adapter.close()
    with pytest.raises(RuntimeError, match="closed"):
        await adapter.acquire("BTCUSD", lambda tick: None)
    assert socket.closed.is_set()
    await subscription.release()



@pytest.mark.asyncio
async def test_close_cleans_up_reader_change_waiter_task():
    import asyncio
    from app.providers.biquote_signalr import BiquoteSignalRAdapter

    socket = _FakeSignalRSocket()
    adapter = BiquoteSignalRAdapter(
        connect=lambda *args, **kwargs: socket,
        connect_timeout=1,
        invoke_timeout=1,
    )
    subscription = await adapter.acquire("EURUSD", lambda tick: None)

    for _ in range(20):
        waiters = [
            task for task in asyncio.all_tasks()
            if task.get_name() == "biquote-signalr-change-wait" and not task.done()
        ]
        if waiters:
            break
        await asyncio.sleep(0)

    assert len(waiters) == 1
    await adapter.close()
    await asyncio.sleep(0)

    assert not any(
        task.get_name() == "biquote-signalr-change-wait" and not task.done()
        for task in asyncio.all_tasks()
    )
    assert socket.closed.is_set()
    await subscription.release()


@pytest.mark.asyncio
async def test_multiple_asset_symbols_are_multiplexed_and_released_independently():
    """Forex, crypto and equity tickers share one socket but own separate leases."""
    import asyncio
    from app.providers.biquote_signalr import BiquoteSignalRAdapter

    socket = _FakeSignalRSocket()
    adapter = BiquoteSignalRAdapter(
        connect=lambda *args, **kwargs: socket,
        connect_timeout=1,
        invoke_timeout=1,
    )
    forex_ticks = []
    crypto_ticks = []
    equity_ticks = []

    forex = await adapter.acquire("EURUSD", forex_ticks.append)
    crypto = await adapter.acquire("BTCUSD", crypto_ticks.append)
    equity = await adapter.acquire("AAPL", equity_ticks.append)

    subscribe_calls = _invocations(socket, "Subscribe")
    assert [call["arguments"] for call in subscribe_calls] == [
        [["EURUSD"]],
        [["BTCUSD"]],
        [["AAPL"]],
    ]

    await socket.emit_tick({
        "symbol": "BTCUSD",
        "bid": 64000.0,
        "ask": 64001.0,
        "timestamp": "2026-02-24T10:30:00Z",
    })
    for _ in range(10):
        if crypto_ticks:
            break
        await asyncio.sleep(0)
    assert len(crypto_ticks) == 1
    assert forex_ticks == []
    assert equity_ticks == []

    await crypto.release()
    assert socket.closed.is_set() is False
    unsubscribe_calls = _invocations(socket, "Unsubscribe")
    assert len(unsubscribe_calls) == 1
    assert unsubscribe_calls[0]["arguments"] == [["BTCUSD"]]

    await equity.release()
    assert socket.closed.is_set() is False
    await forex.release()
    await asyncio.wait_for(socket.closed.wait(), timeout=1)
    unsubscribe_calls = _invocations(socket, "Unsubscribe")
    assert [call["arguments"] for call in unsubscribe_calls] == [
        [["BTCUSD"]],
        [["AAPL"]],
        [["EURUSD"]],
    ]

@pytest.mark.asyncio
async def test_close_interrupts_pending_activation_wait_without_waiting_for_timeout():
    import asyncio
    from app.providers.biquote_signalr import BiquoteSignalRAdapter

    adapter = BiquoteSignalRAdapter(connect_timeout=30)
    never_ready = asyncio.Event()
    pending = asyncio.create_task(
        adapter._wait_for_event_or_close(never_ready, timeout=30)
    )
    await asyncio.sleep(0)

    await adapter.close()

    with pytest.raises(RuntimeError, match="closed while waiting"):
        await asyncio.wait_for(pending, timeout=0.2)


@pytest.mark.asyncio
async def test_close_cancels_a_blocked_connect_and_releases_pending_acquire():
    import asyncio
    from app.providers.biquote_signalr import BiquoteSignalRAdapter

    entered_connect = asyncio.Event()
    never_connects = asyncio.Event()

    class _BlockedConnect:
        async def __aenter__(self):
            entered_connect.set()
            await never_connects.wait()

        async def __aexit__(self, exc_type, exc, tb):
            return None

    adapter = BiquoteSignalRAdapter(
        connect=lambda *args, **kwargs: _BlockedConnect(),
        connect_timeout=30,
    )
    pending_acquire = asyncio.create_task(
        adapter.acquire("EURUSD", lambda tick: None)
    )
    await asyncio.wait_for(entered_connect.wait(), timeout=0.5)

    await asyncio.wait_for(adapter.close(), timeout=0.5)

    with pytest.raises(RuntimeError, match="closed"):
        await asyncio.wait_for(pending_acquire, timeout=0.5)


@pytest.mark.asyncio
async def test_frames_after_signalr_handshake_in_same_payload_are_not_dropped():
    import asyncio
    from app.providers.biquote_signalr import BiquoteSignalRAdapter

    socket = _FakeSignalRSocket()
    socket.handshake_payload = (
        "{}\x1e"
        + json.dumps({
            "type": 1,
            "target": "ReceiveTick",
            "arguments": [{
                "symbol": "EURUSD",
                "bid": 1.08,
                "ask": 1.10,
                "timestamp": "2026-02-24T10:30:00Z",
            }],
        })
        + "\x1e"
    )
    adapter = BiquoteSignalRAdapter(
        connect=lambda *args, **kwargs: socket,
        connect_timeout=1,
        invoke_timeout=1,
    )
    received = []
    subscription = await adapter.acquire("EURUSD", received.append)

    for _ in range(20):
        if received:
            break
        await asyncio.sleep(0)

    assert len(received) == 1
    assert received[0].symbol == "EURUSD"
    assert received[0].mid == pytest.approx(1.09)

    await subscription.release()



@pytest.mark.asyncio
async def test_acquire_during_final_socket_close_restarts_worker_for_new_demand():
    import asyncio
    from app.providers.biquote_signalr import BiquoteSignalRAdapter

    close_entered = asyncio.Event()
    allow_close = asyncio.Event()
    sockets = []

    class _BlockingCloseSocket(_FakeSignalRSocket):
        async def __aexit__(self, exc_type, exc, tb):
            close_entered.set()
            await allow_close.wait()
            await super().__aexit__(exc_type, exc, tb)

    def connect(*args, **kwargs):
        socket = _BlockingCloseSocket() if not sockets else _FakeSignalRSocket()
        sockets.append(socket)
        return socket

    adapter = BiquoteSignalRAdapter(
        connect=connect,
        connect_timeout=1,
        invoke_timeout=1,
    )
    first = await adapter.acquire("EURUSD", lambda tick: None)
    release_first = asyncio.create_task(first.release())
    await asyncio.wait_for(close_entered.wait(), timeout=1)

    # The old worker has completed its idle decision but is still closing its
    # socket. The new lease must be picked up by a replacement worker.
    acquire_second = asyncio.create_task(
        adapter.acquire("BTCUSD", lambda tick: None)
    )
    await asyncio.sleep(0)
    allow_close.set()

    second = await asyncio.wait_for(acquire_second, timeout=1)
    await asyncio.wait_for(release_first, timeout=1)
    assert len(sockets) == 2
    assert _invocations(sockets[1], "Subscribe")[0]["arguments"] == [["BTCUSD"]]

    await second.release()
    await asyncio.wait_for(sockets[1].closed.wait(), timeout=1)


from datetime import datetime, timezone

from app.providers.biquote_signalr import provider_quote_age_seconds


def test_provider_quote_age_preserves_signed_age_instead_of_clamping_future_to_zero():
    received_at = datetime(2026, 12, 11, 12, 0, 0, tzinfo=timezone.utc)
    provider_timestamp = int(datetime(2026, 12, 11, 12, 0, 3, tzinfo=timezone.utc).timestamp())
    assert provider_quote_age_seconds(provider_timestamp, received_at) == -3.0


def test_provider_quote_age_rejects_future_timestamp_beyond_clock_skew():
    received_at = datetime(2026, 12, 11, 12, 0, 0, tzinfo=timezone.utc)
    provider_timestamp = int(datetime(2026, 12, 11, 12, 0, 6, tzinfo=timezone.utc).timestamp())
    with pytest.raises(ValueError, match="future"):
        provider_quote_age_seconds(provider_timestamp, received_at)


def test_provider_quote_age_reports_stale_quote_as_positive_age():
    received_at = datetime(2026, 12, 11, 12, 10, 0, tzinfo=timezone.utc)
    provider_timestamp = int(datetime(2026, 12, 11, 12, 0, 0, tzinfo=timezone.utc).timestamp())
    assert provider_quote_age_seconds(provider_timestamp, received_at) == 600.0


def test_provider_quote_age_requires_timezone_aware_receive_time():
    with pytest.raises(ValueError, match="timezone-aware"):
        provider_quote_age_seconds(1_797_000_000, datetime(2026, 12, 11, 12, 0, 0))


@pytest.mark.asyncio
async def test_concurrent_real_catalogue_symbols_are_batched_on_one_signalr_connection():
    """Coalesced demand uses the provider's documented string[] Subscribe contract."""
    import asyncio
    from app.providers.biquote_signalr import BiquoteSignalRAdapter

    class _HandshakeGateSocket(_FakeSignalRSocket):
        def __init__(self):
            super().__init__()
            self.handshake_started = asyncio.Event()
            self.allow_handshake = asyncio.Event()

        async def recv(self):
            self.handshake_started.set()
            await self.allow_handshake.wait()
            return "{}" + chr(0x1e)

    socket = _HandshakeGateSocket()
    adapter = BiquoteSignalRAdapter(
        connect=lambda *args, **kwargs: socket,
        connect_timeout=5,
        invoke_timeout=5,
    )
    # Symbols are real provider catalogue identities; transport is deliberately
    # isolated so this regression test never fabricates or publishes live data.
    symbols = ["EURUSD", "XAUUSD", "BTCUSD", "AAPL"]
    tasks = [
        asyncio.create_task(adapter.acquire(symbol, lambda tick: None))
        for symbol in symbols
    ]

    try:
        await asyncio.wait_for(socket.handshake_started.wait(), timeout=5)
        deadline = asyncio.get_running_loop().time() + 5
        while len(adapter._callbacks) != len(symbols):
            if asyncio.get_running_loop().time() >= deadline:
                raise AssertionError("Concurrent symbol demand was not coalesced before handshake")
            await asyncio.sleep(0.01)
        assert set(adapter._callbacks) == set(symbols)

        socket.allow_handshake.set()
        subscriptions = await asyncio.wait_for(asyncio.gather(*tasks), timeout=5)

        subscribe_calls = _invocations(socket, "Subscribe")
        assert len(subscribe_calls) == 1
        assert subscribe_calls[0]["arguments"] == [sorted(symbols)]

        # Removing one symbol must not close the shared connection or affect peers.
        await subscriptions[symbols.index("AAPL")].release()
        unsubscribe_calls = _invocations(socket, "Unsubscribe")
        assert len(unsubscribe_calls) == 1
        assert unsubscribe_calls[0]["arguments"] == [["AAPL"]]
        assert not socket.closed.is_set()

        for symbol in ("BTCUSD", "EURUSD", "XAUUSD"):
            await subscriptions[symbols.index(symbol)].release()
        await asyncio.wait_for(socket.closed.wait(), timeout=5)
        assert len(_invocations(socket, "Subscribe")) == 1
    finally:
        socket.allow_handshake.set()
        await adapter.close()
