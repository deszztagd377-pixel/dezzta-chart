import threading
import types

from app.databento_sources import DatabentoLiveSource


def test_live_source_requests_gateway_send_timestamps_and_confirms_close(monkeypatch):
    closed = threading.Event()
    clients = []

    class FakeLive:
        def __init__(self, **kwargs):
            self.kwargs = kwargs
            self.subscriptions = []
            self.callback = None
            self.started = False
            self.stopped = False
            self.session_closed = threading.Event()
            clients.append(self)

        def subscribe(self, **kwargs):
            self.subscriptions.append(kwargs)

        def add_callback(self, callback):
            self.callback = callback

        def start(self):
            self.started = True

        def block_for_close(self, timeout=None):
            if not self.session_closed.wait(timeout=timeout):
                raise TimeoutError("synthetic close confirmation timeout")

        def stop(self):
            self.stopped = True
            self.session_closed.set()

    monkeypatch.setitem(__import__("sys").modules, "databento", types.SimpleNamespace(Live=FakeLive))
    source = DatabentoLiveSource("test-key", "GLBX.MDP3", ("ESZ6",))

    source.start(lambda record: None, lambda error: closed.set())
    client = clients[0]
    assert client.kwargs == {"key": "test-key", "ts_out": True}
    assert client.subscriptions == [{
        "dataset": "GLBX.MDP3",
        "schema": "ohlcv-1s",
        "symbols": ["ESZ6"],
        "stype_in": "raw_symbol",
    }]
    assert client.started is True

    source.stop()
    assert client.stopped is True
    assert closed.wait(timeout=1)
    assert source._client is None


def test_live_source_retains_sdk_handle_when_start_fails_after_client_creation(monkeypatch):
    clients = []

    class FailingLive:
        def __init__(self, **kwargs):
            self.kwargs = kwargs
            self.stopped = False
            clients.append(self)

        def subscribe(self, **kwargs):
            return None

        def add_callback(self, callback):
            return None

        def start(self):
            raise RuntimeError("synthetic partial SDK startup")

        def block_for_close(self, timeout=None):
            self.closed_confirmed = True

        def stop(self):
            self.stopped = True

    monkeypatch.setitem(
        __import__("sys").modules,
        "databento",
        types.SimpleNamespace(Live=FailingLive),
    )
    source = DatabentoLiveSource("test-key", "GLBX.MDP3", ("ESZ6",))

    try:
        source.start(lambda record: None, lambda error: None)
    except RuntimeError as exc:
        assert "partial SDK startup" in str(exc)
    else:
        raise AssertionError("SDK startup failure was not propagated")

    assert source._client is clients[0]
    source.stop()
    assert clients[0].stopped is True
    assert clients[0].closed_confirmed is True
    assert source._client is None



def test_live_source_retains_handle_and_retries_close_confirmation(monkeypatch):
    class DelayedCloseLive:
        def __init__(self, **kwargs):
            self.session_closed = threading.Event()
            self.stop_calls = 0

        def subscribe(self, **kwargs):
            return None

        def add_callback(self, callback):
            return None

        def start(self):
            return None

        def block_for_close(self, timeout=None):
            if not self.session_closed.wait(timeout=timeout):
                raise TimeoutError("synthetic delayed close")

        def stop(self):
            self.stop_calls += 1

    monkeypatch.setattr(DatabentoLiveSource, "CLOSE_TIMEOUT_SECONDS", 0.01)
    monkeypatch.setattr(DatabentoLiveSource, "FORCE_CLOSE_TIMEOUT_SECONDS", 0.01)
    monkeypatch.setitem(
        __import__("sys").modules,
        "databento",
        types.SimpleNamespace(Live=DelayedCloseLive),
    )
    source = DatabentoLiveSource("test-key", "GLBX.MDP3", ("ESZ6",))
    source.start(lambda record: None, lambda error: None)
    client = source._client

    try:
        source.stop()
    except TimeoutError as exc:
        assert "did not confirm closure" in str(exc)
    else:
        raise AssertionError("Unconfirmed session closure was accepted")

    assert source._client is client
    assert client.stop_calls == 1
    client.session_closed.set()
    assert source._closed.wait(timeout=1)

    # Retry observes the watcher's closure proof and does not send stop twice.
    source.stop()
    assert source._client is None
    assert client.stop_calls == 1



def test_live_source_uses_force_stop_only_after_graceful_close_deadline(monkeypatch):
    class ForceStopLive:
        def __init__(self, **kwargs):
            self.session_closed = threading.Event()
            self.stop_calls = 0
            self.terminate_calls = 0

        def subscribe(self, **kwargs):
            return None

        def add_callback(self, callback):
            return None

        def start(self):
            return None

        def block_for_close(self, timeout=None):
            if not self.session_closed.wait(timeout=timeout):
                raise TimeoutError("synthetic close confirmation timeout")

        def stop(self):
            self.stop_calls += 1

        def terminate(self):
            self.terminate_calls += 1
            self.session_closed.set()

    monkeypatch.setattr(DatabentoLiveSource, "CLOSE_TIMEOUT_SECONDS", 0.01)
    monkeypatch.setattr(DatabentoLiveSource, "FORCE_CLOSE_TIMEOUT_SECONDS", 0.5)
    monkeypatch.setitem(
        __import__("sys").modules,
        "databento",
        types.SimpleNamespace(Live=ForceStopLive),
    )
    source = DatabentoLiveSource("test-key", "GLBX.MDP3", ("ESZ6",))
    source.start(lambda record: None, lambda error: None)
    client = source._client

    source.stop()

    assert client.stop_calls == 1
    assert client.terminate_calls == 1
    assert source._client is None
    assert source._closed.is_set()
