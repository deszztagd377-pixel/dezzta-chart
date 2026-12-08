import asyncio
import threading
import time
from uuid import uuid4

import pytest

from fastapi.testclient import TestClient

import app.main as main_module
from app.config import Settings
from app.identity import VerifiedPrincipal


class ThreadSafeControl:
    """Shared-control fixture that can be mutated from a second test thread."""

    def __init__(self, *, enabled: bool = True):
        self.enabled = enabled
        self.revision = 0
        self.unavailable = False
        self.state_reads = 0
        self.snapshot_reads = 0
        self.instances = {}
        self._redis = None
        self._lock = threading.Lock()

    @property
    def redis_client(self):
        return getattr(self, "_redis", None)

    async def start(self):
        return None

    async def close(self):
        return None

    async def ensure_websocket_server_state(self, *, default_enabled: bool = False):
        with self._lock:
            if self.enabled is None:
                self.enabled = default_enabled

    async def get_websocket_server_state(self):
        with self._lock:
            self.state_reads += 1
            if self.unavailable:
                raise OSError("synthetic shared control outage")
            return {
                "schema_version": 1,
                "enabled": self.enabled,
                "revision": self.revision,
                "updatedAtMs": int(time.time() * 1000),
                "scope": "shared",
            }

    async def get_websocket_server_control_snapshot(self):
        with self._lock:
            self.snapshot_reads += 1
            if self.unavailable:
                raise OSError("synthetic shared control outage")
            return {
                "state": {
                    "schema_version": 1,
                    "enabled": self.enabled,
                    "revision": self.revision,
                    "updatedAtMs": int(time.time() * 1000),
                    "scope": "shared",
                },
                "instances": [dict(item) for item in self.instances.values()],
            }

    async def set_websocket_server_enabled(self, enabled: bool):
        if not isinstance(enabled, bool):
            raise ValueError("enabled must be a boolean")
        with self._lock:
            self.enabled = enabled
            self.revision += 1
            return {
                "schema_version": 1,
                "enabled": self.enabled,
                "revision": self.revision,
                "updatedAtMs": int(time.time() * 1000),
                "scope": "shared",
            }

    async def heartbeat_websocket_server_instance(
        self, instance_id, revision, *, ack_revision=None, provider_stopped,
    ):
        with self._lock:
            self.instances[instance_id] = {
                "instance_id": instance_id,
                "revision": revision,
                "ack_revision": ack_revision,
                "provider_stopped": provider_stopped,
                "last_seen_ms": int(time.time() * 1000),
            }

    async def get_websocket_server_instances(self):
        with self._lock:
            return [dict(item) for item in self.instances.values()]

    async def remove_websocket_server_instance(self, instance_id, *, provider_stopped):
        if provider_stopped is not True:
            raise ValueError("provider shutdown is not confirmed")
        with self._lock:
            return self.instances.pop(instance_id, None) is not None

    async def allow_http(self, client_identity: str):
        return True, 0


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
        return {
            "state": self.state,
            "connected": self.state == "live",
            "detail": "source_stop_unconfirmed" if self.state == "degraded" else None,
        }


def _settings(*, app_env: str = "test") -> Settings:
    return Settings(
        app_env=app_env,
        firebase_project_id="test-project" if app_env == "production" else "",
        redis_url="rediss://test-user:test-password@localhost:6379/0" if app_env == "production" else "",
        market_data_ws_token="lifecycle-test-token",
        operator_incident_token="lifecycle-test-operator-incident-token-000000000000",
        cors_allowed_origins=("http://localhost:5173",),
        instrument_registry_db_path=f"/tmp/dezzta-lifecycle-{uuid4().hex}.sqlite3",
        websocket_server_owner_uid="dezzta-test-owner",
    )


def _application(monkeypatch, provider, control, *, settings=None):
    monkeypatch.setattr(main_module, "ProviderManager", lambda *args, **kwargs: provider)
    monkeypatch.setattr(main_module, "WEBSOCKET_SERVER_CONTROL_POLL_SECONDS", 0.01)
    application = main_module.create_app(settings or _settings(), shared_guard=control)

    class IdentityVerifier:
        def verify(self, token):
            assert token == "valid-owner-token"
            return VerifiedPrincipal(
                subject="dezzta-test-owner",
                issuer="https://securetoken.google.com/test-project",
                audience="test-project",
                auth_time=1_798_000_000,
            )

    application.state.identity_verifier = IdentityVerifier()
    return application


def _wait_until(predicate, timeout: float = 1.5) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.005)
    return bool(predicate())



class SharedAsyncLeaseRedis:
    """Thread-safe Redis subset shared by independent production app instances."""

    def __init__(self, *, eval_delay: float = 0.0):
        self.values = {}
        self.lock = threading.Lock()
        self.renew_calls = 0
        self.eval_delay = eval_delay
        self.active_eval_calls = 0
        self.max_active_eval_calls = 0

    async def set(self, key, value, *, nx=False, px=None):
        with self.lock:
            if nx and key in self.values:
                return None
            self.values[key] = value
            return True

    async def eval(self, script, numkeys, key, token, *args):
        assert numkeys == 1
        with self.lock:
            self.active_eval_calls += 1
            self.max_active_eval_calls = max(
                self.max_active_eval_calls, self.active_eval_calls
            )
        try:
            if self.eval_delay:
                await asyncio.sleep(self.eval_delay)
            with self.lock:
                if "return 1" in script:
                    if self.values.get(key) == token:
                        self.renew_calls += 1
                        return 1
                    return 0
                if "DEL" in script:
                    if self.values.get(key) == token:
                        del self.values[key]
                        return 1
                    return 0
            raise AssertionError("Unexpected provider lease script")
        finally:
            with self.lock:
                self.active_eval_calls -= 1


def test_shared_guard_exposes_injected_redis_client_for_provider_lease():
    redis = object()
    guard = main_module.RedisSharedGuard("", redis_client=redis)
    assert guard.redis_client is redis


def test_successful_provider_lease_reconcile_does_not_self_wake_control_loop(monkeypatch):
    redis = SharedAsyncLeaseRedis()
    provider = FakeProvider()
    control = ThreadSafeControl(enabled=True)
    control._redis = redis
    application = _application(
        monkeypatch, provider, control, settings=_settings(app_env="production"),
    )

    with TestClient(application):
        time.sleep(0.06)
        assert provider.start_calls == 1
        assert redis.renew_calls >= 1
        # The control loop polls at 10 ms in this fixture. A successful lease
        # renewal must not turn the poller into an immediate busy loop.
        assert control.state_reads < 20


def test_successful_off_reconcile_does_not_self_wake_control_loop(monkeypatch):
    redis = SharedAsyncLeaseRedis()
    provider = FakeProvider()
    control = ThreadSafeControl(enabled=False)
    control._redis = redis
    application = _application(
        monkeypatch, provider, control, settings=_settings(app_env="production"),
    )
    monkeypatch.setattr(main_module, "WEBSOCKET_SERVER_CONTROL_POLL_SECONDS", 1.0)

    with TestClient(application):
        assert _wait_until(lambda: len(control.instances) == 1)
        time.sleep(0.05)
        baseline_reads = control.state_reads
        time.sleep(0.05)
        assert control.state_reads == baseline_reads
        assert provider.start_calls == 0
        assert control.instances[next(iter(control.instances))]["ack_revision"] == 0


def test_persistent_provider_claim_heartbeat_cadence_has_no_ttl_semantics():
    cadence = main_module._websocket_provider_lease_heartbeat_interval_seconds

    assert cadence(5_000) == pytest.approx(5_000 / 3_000)
    assert cadence(9_000) == pytest.approx(3.0)
    assert cadence(45_000) == 15.0
    assert cadence(120_000) == 15.0

    for invalid in (True, 4_999, 120_001, 5_000.0, "5000", None):
        with pytest.raises(ValueError):
            cadence(invalid)


def test_provider_lease_redis_mutations_are_serialized_with_heartbeat(monkeypatch):
    redis = SharedAsyncLeaseRedis(eval_delay=0.02)
    provider = FakeProvider()
    control = ThreadSafeControl(enabled=True)
    control._redis = redis
    monkeypatch.setattr(
        main_module, "WEBSOCKET_PROVIDER_LEASE_HEARTBEAT_MAX_SECONDS", 0.01
    )
    application = _application(
        monkeypatch, provider, control, settings=_settings(app_env="production"),
    )

    with TestClient(application):
        assert _wait_until(lambda: redis.renew_calls >= 2, timeout=1.0)
        assert redis.max_active_eval_calls == 1
        assert provider.start_calls == 1
        assert provider.state == "live"

    # Lifespan shutdown releases the same lease while heartbeat may be in flight.
    # The shutdown path must use the same mutex rather than overlap a Redis eval.
    assert redis.max_active_eval_calls == 1


def test_provider_lease_heartbeat_renews_independently_during_slow_start(monkeypatch):
    class SlowStartProvider(FakeProvider):
        def __init__(self):
            super().__init__()
            self.renewed_while_starting = False

        async def start(self):
            self.start_calls += 1
            deadline = time.monotonic() + 0.08
            while time.monotonic() < deadline:
                if redis.renew_calls:
                    self.renewed_while_starting = True
                await asyncio.sleep(0.005)
            self.state = "live"

    redis = SharedAsyncLeaseRedis()
    provider = SlowStartProvider()
    control = ThreadSafeControl(enabled=True)
    control._redis = redis
    monkeypatch.setattr(
        main_module, "WEBSOCKET_PROVIDER_LEASE_HEARTBEAT_MAX_SECONDS", 0.01
    )
    application = _application(
        monkeypatch, provider, control, settings=_settings(app_env="production"),
    )

    with TestClient(application):
        assert provider.start_calls == 1
        assert provider.state == "live"
        assert provider.renewed_while_starting is True
        assert redis.renew_calls >= 1


def test_production_provider_lease_allows_only_one_backend_instance(monkeypatch):
    redis = SharedAsyncLeaseRedis()
    first_provider = FakeProvider()
    second_provider = FakeProvider()
    first_control = ThreadSafeControl(enabled=True)
    second_control = ThreadSafeControl(enabled=True)
    first_control._redis = redis
    second_control._redis = redis
    production = _settings(app_env="production")
    first_app = _application(
        monkeypatch, first_provider, first_control, settings=production,
    )
    second_app = _application(
        monkeypatch, second_provider, second_control, settings=production,
    )

    with TestClient(first_app):
        assert _wait_until(lambda: first_provider.start_calls == 1)
        with TestClient(second_app):
            time.sleep(0.08)
            assert first_provider.start_calls == 1
            assert second_provider.start_calls == 0
            assert second_provider.state == "disconnected"

def test_provider_start_requires_shared_server_control_scope_in_production():
    allows_start = main_module._websocket_server_control_allows_provider_start
    assert allows_start(
        {"enabled": True, "scope": "shared"}, production=True
    )
    assert not allows_start(
        {"enabled": True, "scope": "process_local"}, production=True
    )
    assert not allows_start(
        {"enabled": False, "scope": "shared"}, production=True
    )
    assert allows_start(
        {"enabled": True, "scope": "process_local"}, production=False
    )
    assert not allows_start({"enabled": True}, production=True)
    assert not allows_start(None, production=False)


def test_server_master_retries_unconfirmed_stop_before_start_when_started_flag_is_false(monkeypatch):
    provider = FakeProvider()
    provider.state = "degraded"
    control = ThreadSafeControl(enabled=True)
    application = _application(monkeypatch, provider, control)

    with TestClient(application):
        assert _wait_until(
            lambda: provider.stop_calls == 1 and provider.start_calls == 1
        )
        assert provider.state == "live"


def test_server_master_switch_starts_and_stops_the_upstream_provider(monkeypatch):
    provider = FakeProvider()
    control = ThreadSafeControl(enabled=True)
    application = _application(monkeypatch, provider, control)
    headers = {"Authorization": "Bearer valid-owner-token"}

    with TestClient(application) as client:
        assert _wait_until(lambda: provider.start_calls == 1)
        assert provider.stop_calls == 0

        disabled = client.post(
            "/v1/owner/websocket/server", headers=headers, json={"enabled": False}
        )
        assert disabled.status_code == 200
        assert disabled.json()["enabled"] is False
        assert _wait_until(
            lambda: provider.stop_calls == 1 and provider.state == "disconnected"
        )

        enabled = client.post(
            "/v1/owner/websocket/server", headers=headers, json={"enabled": True}
        )
        assert enabled.status_code == 200
        assert enabled.json()["enabled"] is True
        assert _wait_until(lambda: provider.start_calls == 2)
        assert provider.state == "live"


def test_production_server_master_reports_off_only_after_exact_replica_ack(monkeypatch):
    provider = FakeProvider()
    control = ThreadSafeControl(enabled=False)
    control._redis = SharedAsyncLeaseRedis()
    application = _application(
        monkeypatch, provider, control, settings=_settings(app_env="production")
    )
    headers = {"Authorization": "Bearer valid-owner-token"}

    with TestClient(application) as client:
        assert _wait_until(lambda: len(control.instances) == 1)
        initial = client.get("/v1/owner/websocket/server", headers=headers)
        assert initial.status_code == 200
        assert control.snapshot_reads >= 1
        assert initial.json()["effectiveState"] == "provider_stopped_confirmed"
        assert initial.json()["acknowledgedInstances"] == 1
        assert initial.json()["pendingInstances"] == []

        disabled = client.post(
            "/v1/owner/websocket/server", headers=headers, json={"enabled": False}
        )
        assert disabled.status_code == 200
        assert disabled.json()["effectiveState"] == "provider_stopped_confirmed"
        assert disabled.json()["acknowledgedInstances"] == 1


def test_production_server_master_keeps_off_pending_for_stale_replica_ack(monkeypatch):
    provider = FakeProvider()
    control = ThreadSafeControl(enabled=False)
    control._redis = SharedAsyncLeaseRedis()
    control.instances["stale-replica"] = {
        "instance_id": "stale-replica",
        "revision": 0,
        "ack_revision": 0,
        "provider_stopped": True,
        "last_seen_ms": 0,
    }
    monkeypatch.setattr(main_module, "WEBSOCKET_SERVER_CONTROL_ACK_TIMEOUT_SECONDS", 0.01)
    application = _application(
        monkeypatch, provider, control, settings=_settings(app_env="production")
    )
    headers = {"Authorization": "Bearer valid-owner-token"}

    with TestClient(application) as client:
        assert _wait_until(lambda: any(
            item["instance_id"] != "stale-replica"
            for item in control.instances.values()
        ))
        disabled = client.post(
            "/v1/owner/websocket/server", headers=headers, json={"enabled": False}
        )
        assert disabled.status_code == 200
        assert disabled.json()["effectiveState"] == "provider_stop_pending"
        assert "stale-replica" in disabled.json()["pendingInstances"]


def test_shutdown_keeps_replica_registered_when_provider_stop_is_unconfirmed(monkeypatch):
    class StopUnconfirmedProvider(FakeProvider):
        async def stop(self):
            self.stop_calls += 1
            self.state = "degraded"
            raise RuntimeError("synthetic upstream stop acknowledgement unavailable")

    provider = StopUnconfirmedProvider()
    control = ThreadSafeControl(enabled=True)
    control._redis = SharedAsyncLeaseRedis()
    application = _application(
        monkeypatch, provider, control, settings=_settings(app_env="production"),
    )

    with TestClient(application):
        assert _wait_until(lambda: provider.start_calls == 1)
        assert _wait_until(lambda: len(control.instances) == 1)

    assert provider.stop_calls >= 1
    assert provider.status()["detail"] == "source_stop_unconfirmed"
    # A crashed or unconfirmed upstream must remain visible and block a false
    # global OFF confirmation; local WebSocket drain alone is insufficient.
    assert len(control.instances) == 1


def test_production_provider_start_rechecks_shared_server_master_state(monkeypatch):
    class TurnsOffAfterInitialRead(ThreadSafeControl):
        def __init__(self):
            super().__init__(enabled=True)
            self._redis = SharedAsyncLeaseRedis()
            self.read_count = 0

        async def get_websocket_server_state(self):
            with self._lock:
                self.state_reads += 1
                self.read_count += 1
                if self.read_count == 2:
                    # Simulate an owner switching OFF after the control-loop
                    # snapshot but before the provider lifecycle can start.
                    self.enabled = False
                    self.revision += 1
                return {
                    "schema_version": 1,
                    "enabled": self.enabled,
                    "revision": self.revision,
                    "updatedAtMs": int(time.time() * 1000),
                    "scope": "shared",
                }

    provider = FakeProvider()
    control = TurnsOffAfterInitialRead()
    application = _application(
        monkeypatch, provider, control, settings=_settings(app_env="production"),
    )

    with TestClient(application):
        assert _wait_until(lambda: control.read_count >= 3)
        assert control.enabled is False
        assert provider.start_calls == 0
        assert provider.state == "disconnected"


def test_server_master_off_at_startup_never_starts_the_upstream_provider(monkeypatch):
    provider = FakeProvider()
    control = ThreadSafeControl(enabled=False)
    application = _application(monkeypatch, provider, control)

    with TestClient(application):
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

    provider = StopOnceProvider()
    control = ThreadSafeControl(enabled=True)
    application = _application(monkeypatch, provider, control)
    headers = {"Authorization": "Bearer valid-owner-token"}

    with TestClient(application) as client:
        assert _wait_until(lambda: provider.start_calls == 1)
        disabled = client.post(
            "/v1/owner/websocket/server", headers=headers, json={"enabled": False}
        )
        assert disabled.status_code == 200
        assert disabled.json()["enabled"] is False
        assert _wait_until(lambda: provider.stop_calls == 2)
        assert provider.stop_calls == 2
        assert provider.state == "disconnected"
        assert provider.start_calls == 1


def test_remote_server_master_off_drains_sockets_before_provider_stop(monkeypatch):
    class SlowStopProvider(FakeProvider):
        def __init__(self):
            super().__init__()
            self.stop_started = threading.Event()
            self.allow_stop_to_finish = threading.Event()
            self.stop_started_at = None

        async def stop(self):
            self.stop_calls += 1
            self.stop_started_at = time.monotonic()
            self.stop_started.set()
            await asyncio.to_thread(self.allow_stop_to_finish.wait)
            self.state = "disconnected"

    class TrackedConnection:
        def __init__(self):
            self.closed = threading.Event()
            self.closed_at = None

        async def close(self, *, code: int, reason: str):
            assert code == 1012
            assert "disabled" in reason or "unavailable" in reason
            self.closed_at = time.monotonic()
            self.closed.set()

    provider = SlowStopProvider()
    control = ThreadSafeControl(enabled=True)
    application = _application(monkeypatch, provider, control)

    with TestClient(application):
        assert _wait_until(lambda: provider.start_calls == 1)
        connection = TrackedConnection()
        application.state.websocket_connections.add(connection)

        # Simulate an OFF mutation made through another backend instance.
        asyncio.run(control.set_websocket_server_enabled(False))
        try:
            assert connection.closed.wait(1.0)
            assert provider.stop_started.wait(1.0)
            assert connection.closed_at <= provider.stop_started_at
        finally:
            provider.allow_stop_to_finish.set()

        assert _wait_until(
            lambda: provider.stop_calls == 1 and provider.state == "disconnected"
        )


def test_shared_control_outage_fails_closed_and_stops_the_provider(monkeypatch):
    class TrackedConnection:
        def __init__(self):
            self.closed = threading.Event()

        async def close(self, *, code: int, reason: str):
            assert code == 1012
            self.closed.set()

    provider = FakeProvider()
    control = ThreadSafeControl(enabled=True)
    application = _application(monkeypatch, provider, control)

    with TestClient(application):
        assert _wait_until(lambda: provider.start_calls == 1)
        connection = TrackedConnection()
        application.state.websocket_connections.add(connection)
        control.unavailable = True

        assert connection.closed.wait(1.0)
        assert _wait_until(
            lambda: provider.stop_calls == 1 and provider.state == "disconnected"
        )
        time.sleep(0.04)
        assert provider.stop_calls == 1



def test_production_provider_start_rechecks_server_master_after_lease_acquisition(monkeypatch):
    class TurnsOffWhenLeaseIsAcquiredRedis(SharedAsyncLeaseRedis):
        def __init__(self, control):
            super().__init__()
            self.control = control
            self.did_flip = False

        async def set(self, key, value, *, nx=False, px=None):
            result = await super().set(key, value, nx=nx, px=px)
            if result and not self.did_flip:
                self.did_flip = True
                with self.control._lock:
                    self.control.enabled = False
                    self.control.revision += 1
            return result

    provider = FakeProvider()
    control = ThreadSafeControl(enabled=True)
    control._redis = TurnsOffWhenLeaseIsAcquiredRedis(control)
    application = _application(
        monkeypatch, provider, control, settings=_settings(app_env="production"),
    )

    with TestClient(application):
        assert _wait_until(lambda: control._redis.did_flip)
        assert _wait_until(lambda: control.state_reads >= 3)
        assert control.enabled is False
        assert provider.start_calls == 0
        assert provider.state == "disconnected"
        # OFF reconciliation releases the claim after confirming no upstream
        # session was opened, so a later ON transition is not permanently blocked.
        assert _wait_until(lambda: not control._redis.values)
