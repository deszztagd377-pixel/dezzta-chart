import asyncio
import threading
import time

from fastapi.testclient import TestClient

import app.main as main_module
from app.config import Settings


class FakeProvider:
    def __init__(self):
        self.start_calls = 0
        self.stop_calls = 0
        self.state = "disconnected"

    async def start(self):
        self.start_calls += 1
        self.state = "live"

    async def stop(self):
        self.stop_calls += 1
        self.state = "disconnected"

    def status(self):
        return {"state": self.state, "connected": self.state == "live"}


def _settings() -> Settings:
    return Settings(
        app_env="test",
        market_data_ws_token="test-market-data-token",
        cors_allowed_origins=("http://localhost:5173",),
        operator_incident_token="operator-token-for-provider-lifecycle-tests",
    )


def _wait_until(predicate, timeout: float = 1.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.005)
    return bool(predicate())


def test_server_master_switch_controls_upstream_provider_start_stop(monkeypatch):
    provider = FakeProvider()
    monkeypatch.setattr(main_module, "ProviderManager", lambda *args, **kwargs: provider)
    monkeypatch.setattr(main_module, "WEBSOCKET_SERVER_CONTROL_POLL_SECONDS", 0.01)
    application = main_module.create_app(_settings())
    headers = {
        "Authorization": "Bearer operator-token-for-provider-lifecycle-tests"
    }

    with TestClient(application) as client:
        assert _wait_until(lambda: provider.start_calls == 1)
        assert provider.stop_calls == 0

        disabled = client.post(
            "/internal/websocket/server", headers=headers, json={"enabled": False}
        )
        assert disabled.status_code == 200
        assert disabled.json()["enabled"] is False
        assert _wait_until(
            lambda: provider.stop_calls == 1 and provider.state == "disconnected"
        )
        assert provider.state == "disconnected"

        enabled = client.post(
            "/internal/websocket/server", headers=headers, json={"enabled": True}
        )
        assert enabled.status_code == 200
        assert enabled.json()["enabled"] is True
        assert _wait_until(lambda: provider.start_calls == 2)
        assert provider.state == "live"


def test_server_master_off_at_startup_never_briefly_starts_provider(monkeypatch):
    provider = FakeProvider()
    monkeypatch.setattr(main_module, "ProviderManager", lambda *args, **kwargs: provider)
    monkeypatch.setattr(main_module, "WEBSOCKET_SERVER_CONTROL_POLL_SECONDS", 0.01)
    application = main_module.create_app(_settings())
    # Set OFF before lifespan startup; startup must not create a transient feed.
    import asyncio
    asyncio.run(
        application.state.websocket_server_control_store.set_websocket_server_enabled(False)
    )

    with TestClient(application) as client:
        assert client.get(
            "/internal/websocket/server",
            headers={"Authorization": "Bearer operator-token-for-provider-lifecycle-tests"},
        ).json()["enabled"] is False
        assert provider.start_calls == 0
        assert provider.stop_calls == 0



def test_server_master_retries_provider_stop_until_shutdown_is_confirmed(monkeypatch):
    class StopOnceProvider(FakeProvider):
        def __init__(self):
            super().__init__()
            self.stop_failures_remaining = 1

        async def stop(self):
            self.stop_calls += 1
            if self.stop_failures_remaining:
                self.stop_failures_remaining -= 1
                self.state = "degraded"
                raise RuntimeError("synthetic upstream stop acknowledgement unavailable")
            self.state = "disconnected"

        def status(self):
            detail = "source_stop_unconfirmed" if self.state == "degraded" else None
            return {
                "state": self.state,
                "connected": self.state == "live",
                "detail": detail,
            }

    provider = StopOnceProvider()
    monkeypatch.setattr(main_module, "ProviderManager", lambda *args, **kwargs: provider)
    monkeypatch.setattr(main_module, "WEBSOCKET_SERVER_CONTROL_POLL_SECONDS", 0.01)
    application = main_module.create_app(_settings())
    headers = {
        "Authorization": "Bearer operator-token-for-provider-lifecycle-tests"
    }

    with TestClient(application) as client:
        assert _wait_until(lambda: provider.start_calls == 1)
        disabled = client.post(
            "/internal/websocket/server", headers=headers, json={"enabled": False}
        )
        assert disabled.status_code == 200
        assert disabled.json()["enabled"] is False

        # The first stop is deliberately unconfirmed. The control loop must
        # retain provider_started=True and retry rather than report shutdown.
        assert _wait_until(lambda: provider.stop_calls >= 2)
        assert provider.stop_calls == 2
        assert provider.state == "disconnected"
        assert provider.start_calls == 1


def test_remote_master_off_drains_client_sockets_before_slow_provider_stop(monkeypatch):
    class ThreadSafeControl:
        def __init__(self):
            self.enabled = True
            self.revision = 0
            self.lock = threading.Lock()

        async def ensure_websocket_server_state(self, *, default_enabled: bool):
            with self.lock:
                if self.enabled is None:
                    self.enabled = default_enabled

        async def get_websocket_server_state(self):
            with self.lock:
                return {
                    "enabled": self.enabled,
                    "revision": self.revision,
                    "updated_at_ms": int(time.time() * 1000),
                }

        async def set_websocket_server_enabled(self, enabled: bool):
            if not isinstance(enabled, bool):
                raise ValueError("enabled must be a boolean")
            with self.lock:
                self.enabled = enabled
                self.revision += 1
                return {
                    "enabled": self.enabled,
                    "revision": self.revision,
                    "updated_at_ms": int(time.time() * 1000),
                }

    class SlowStopProvider(FakeProvider):
        def __init__(self):
            super().__init__()
            self.stop_started = threading.Event()
            self.allow_stop_to_finish = threading.Event()

        async def stop(self):
            self.stop_calls += 1
            self.stop_started.set()
            await asyncio.to_thread(self.allow_stop_to_finish.wait)
            self.state = "disconnected"

    class TrackedConnection:
        def __init__(self):
            self.closed = threading.Event()

        async def close(self, *, code: int, reason: str):
            assert code == 1012
            assert "disabled" in reason or "unavailable" in reason
            self.closed.set()

    provider = SlowStopProvider()
    monkeypatch.setattr(main_module, "ProviderManager", lambda *args, **kwargs: provider)
    monkeypatch.setattr(main_module, "InMemoryWebSocketServerControl", ThreadSafeControl)
    monkeypatch.setattr(main_module, "WEBSOCKET_SERVER_CONTROL_POLL_SECONDS", 0.01)
    application = main_module.create_app(_settings())

    with TestClient(application):
        assert _wait_until(lambda: provider.start_calls == 1)
        connection = TrackedConnection()
        application.state.websocket_connections.add(connection)

        # Simulate an OFF write from a different backend instance. Unlike the
        # local operator endpoint, this relies on the polling watchdog.
        asyncio.run(
            application.state.websocket_server_control_store.set_websocket_server_enabled(False)
        )
        try:
            assert provider.stop_started.wait(1.0)
            assert connection.closed.wait(1.0), (
                "remote OFF must drain local sockets before waiting for provider stop"
            )
        finally:
            provider.allow_stop_to_finish.set()

        assert _wait_until(
            lambda: provider.stop_calls == 1 and provider.state == "disconnected"
        )
        assert provider.state == "disconnected"


def test_lifespan_shutdown_stops_provider_when_server_master_remains_on(monkeypatch):
    provider = FakeProvider()
    monkeypatch.setattr(main_module, "ProviderManager", lambda *args, **kwargs: provider)
    monkeypatch.setattr(main_module, "WEBSOCKET_SERVER_CONTROL_POLL_SECONDS", 0.01)
    application = main_module.create_app(_settings())

    with TestClient(application):
        assert _wait_until(lambda: provider.start_calls == 1)
        assert provider.state == "live"

    # Process teardown is a distinct lifecycle edge from an explicit OFF write.
    assert provider.stop_calls == 1
    assert provider.state == "disconnected"


def test_shared_control_read_outage_fails_closed_and_stops_provider(monkeypatch):
    class OutageControl:
        def __init__(self):
            self.enabled = True
            self.unavailable = False
            self.lock = threading.Lock()

        async def ensure_websocket_server_state(self, *, default_enabled: bool):
            return None

        async def get_websocket_server_state(self):
            with self.lock:
                if self.unavailable:
                    raise OSError("synthetic control-store outage")
                return {"enabled": self.enabled, "revision": 1}

        async def set_websocket_server_enabled(self, enabled: bool):
            with self.lock:
                self.enabled = enabled
                return {"enabled": enabled, "revision": 2}

    class TrackedConnection:
        def __init__(self):
            self.closed = threading.Event()

        async def close(self, *, code: int, reason: str):
            assert code == 1012
            self.closed.set()

    provider = FakeProvider()
    control = OutageControl()
    monkeypatch.setattr(main_module, "ProviderManager", lambda *args, **kwargs: provider)
    monkeypatch.setattr(main_module, "InMemoryWebSocketServerControl", lambda: control)
    monkeypatch.setattr(main_module, "WEBSOCKET_SERVER_CONTROL_POLL_SECONDS", 0.01)
    application = main_module.create_app(_settings())

    with TestClient(application):
        assert _wait_until(lambda: provider.start_calls == 1)
        connection = TrackedConnection()
        application.state.websocket_connections.add(connection)
        with control.lock:
            control.unavailable = True

        assert connection.closed.wait(1.0)
        assert _wait_until(
            lambda: provider.stop_calls == 1 and provider.state == "disconnected"
        )
        # Repeated failed reads must not cause duplicate stop transitions.
        time.sleep(0.05)
        assert provider.stop_calls == 1


def test_server_master_off_during_provider_start_is_applied_after_start_settles(monkeypatch):
    class BlockingStartProvider(FakeProvider):
        def __init__(self):
            super().__init__()
            self.start_entered = threading.Event()
            self.allow_start_to_finish = threading.Event()

        async def start(self):
            self.start_calls += 1
            self.start_entered.set()
            await asyncio.to_thread(self.allow_start_to_finish.wait)
            self.state = "live"

    provider = BlockingStartProvider()
    monkeypatch.setattr(main_module, "ProviderManager", lambda *args, **kwargs: provider)
    monkeypatch.setattr(main_module, "WEBSOCKET_SERVER_CONTROL_POLL_SECONDS", 30.0)
    application = main_module.create_app(_settings())
    asyncio.run(
        application.state.websocket_server_control_store.set_websocket_server_enabled(False)
    )
    headers = {
        "Authorization": "Bearer operator-token-for-provider-lifecycle-tests"
    }

    with TestClient(application) as client:
        enabled = client.post(
            "/internal/websocket/server", headers=headers, json={"enabled": True}
        )
        assert enabled.status_code == 200
        assert provider.start_entered.wait(1.0)

        # OFF is authoritative even when the previous ON transition is still
        # waiting for the provider's asynchronous startup to settle.
        disabled = client.post(
            "/internal/websocket/server", headers=headers, json={"enabled": False}
        )
        assert disabled.status_code == 200
        assert disabled.json()["enabled"] is False
        assert provider.stop_calls == 0

        provider.allow_start_to_finish.set()
        assert _wait_until(
            lambda: provider.start_calls == 1
            and provider.stop_calls == 1
            and provider.state == "disconnected",
            timeout=2.0,
        )
        assert provider.start_calls == 1
        assert provider.stop_calls == 1
        assert provider.state == "disconnected"


def test_owner_switch_wakes_local_provider_lifecycle_without_poll_delay(monkeypatch):
    provider = FakeProvider()
    monkeypatch.setattr(main_module, "ProviderManager", lambda *args, **kwargs: provider)
    # A 30-second fallback interval makes this test prove the event wakeup,
    # rather than accidentally passing because the watchdog happens to tick.
    monkeypatch.setattr(main_module, "WEBSOCKET_SERVER_CONTROL_POLL_SECONDS", 30.0)
    application = main_module.create_app(_settings())
    asyncio.run(
        application.state.websocket_server_control_store.set_websocket_server_enabled(False)
    )
    headers = {
        "Authorization": "Bearer operator-token-for-provider-lifecycle-tests"
    }

    with TestClient(application) as client:
        assert provider.start_calls == 0

        started_at = time.monotonic()
        enabled = client.post(
            "/internal/websocket/server", headers=headers, json={"enabled": True}
        )
        assert enabled.status_code == 200
        assert enabled.json()["enabled"] is True
        assert _wait_until(lambda: provider.start_calls == 1, timeout=1.0)
        assert time.monotonic() - started_at < 1.0

        stopped_at = time.monotonic()
        disabled = client.post(
            "/internal/websocket/server", headers=headers, json={"enabled": False}
        )
        assert disabled.status_code == 200
        assert disabled.json()["enabled"] is False
        assert _wait_until(lambda: provider.stop_calls == 1, timeout=1.0)
        assert time.monotonic() - stopped_at < 1.0
