from __future__ import annotations

import asyncio
import json
import os
from uuid import uuid4

import pytest

from app.shared_guard import (
    HTTP_LIMIT_SCRIPT,
    WEBSOCKET_LEASE_SCRIPT,
    WEBSOCKET_RENEW_SCRIPT,
    WEBSOCKET_RELEASE_SCRIPT,
    WEBSOCKET_TICKET_CONSUME_SCRIPT,
    WEBSOCKET_SERVER_INSTANCE_HEARTBEAT_SCRIPT,
    WEBSOCKET_SERVER_INSTANCE_REMOVE_SCRIPT,
    WEBSOCKET_SERVER_CONTROL_SNAPSHOT_SCRIPT,
    RedisSharedGuard,
)




def _redis_guard_process_worker(redis_url, ticket, account, connection_id, ready_queue, start_event, result_queue):
    """Run an independent backend-process guard against shared Redis."""
    async def exercise():
        from redis.asyncio import Redis
        redis = Redis.from_url(redis_url, decode_responses=True, socket_connect_timeout=3, socket_timeout=3)
        guard = RedisSharedGuard(redis_url, websocket_global_limit=4, websocket_per_account_limit=1, websocket_lease_seconds=30, redis_client=redis)
        try:
            await guard.start()
            ready_queue.put(("ready", connection_id))
            if not start_event.wait(timeout=15):
                raise TimeoutError("cross-process Redis test start barrier timed out")
            consumed = await guard.consume_websocket_ticket(ticket)
            # A process that did not consume the one-time ticket must not try
            # to reserve an authenticated account lease.
            acquired = (
                await guard.acquire_websocket(connection_id, consumed)
                if consumed == account else False
            )
            result_queue.put(("result", connection_id, consumed, acquired))
        except Exception as exc:
            result_queue.put(("error", connection_id, exc.__class__.__name__))
        finally:
            await guard.close()
    asyncio.run(exercise())

class FakeRedis:
    def __init__(self):
        self.calls = []
        self.http_result = [1, 0]
        self.lease_result = 1
        self.renew_result = 1
        self.error = None
        self.closed = False
        self.ticket_values = {}
        self.ticket_set_calls = []
        self.instance_records = {}
        self.server_control_revision = None
        self.server_control_enabled = "0"

    async def ping(self):
        if self.error:
            raise self.error
        return True

    async def set(self, key, value, *, ex, nx):
        if self.error:
            raise self.error
        self.ticket_set_calls.append((key, value, ex, nx))
        if nx and key in self.ticket_values:
            return None
        self.ticket_values[key] = value
        return True

    async def eval(self, script, numkeys, *values):
        if self.error:
            raise self.error
        self.calls.append((script, numkeys, values))
        if script == HTTP_LIMIT_SCRIPT:
            return self.http_result
        if script == WEBSOCKET_LEASE_SCRIPT:
            return self.lease_result
        if script == WEBSOCKET_RENEW_SCRIPT:
            return self.renew_result
        if script == WEBSOCKET_RELEASE_SCRIPT:
            return 1
        if script == WEBSOCKET_TICKET_CONSUME_SCRIPT:
            return self.ticket_values.pop(values[0], None)
        if script == WEBSOCKET_SERVER_CONTROL_SNAPSHOT_SCRIPT:
            return json.dumps({
                "control": [
                    self.server_control_enabled,
                    str(self.server_control_revision or "0"),
                    "1700000000123",
                ],
                "instances": dict(sorted(self.instance_records.items())),
            })
        if script == WEBSOCKET_SERVER_INSTANCE_HEARTBEAT_SCRIPT:
            _, _, instance_id, revision, ack_revision, provider_stopped = values
            if self.server_control_revision is None:
                self.server_control_revision = revision
            if self.server_control_revision != revision:
                return -1
            if ack_revision:
                if ack_revision != revision or provider_stopped != "1" or self.server_control_enabled != "0":
                    return -2
            elif provider_stopped == "1":
                return -2
            self.instance_records[instance_id] = json.dumps({
                "revision": revision,
                "ack_revision": ack_revision,
                "provider_stopped": provider_stopped,
                "last_seen_ms": "1700000000123",
            })
            return 1700000000123
        if script == WEBSOCKET_SERVER_INSTANCE_REMOVE_SCRIPT:
            return int(self.instance_records.pop(values[1], None) is not None)
        raise AssertionError("Unexpected Redis script")

    async def hgetall(self, key):
        if self.error:
            raise self.error
        assert key == "dezzta:{guard-ws}:server-instances"
        return dict(self.instance_records)

    async def aclose(self):
        self.closed = True


def make_guard(redis):
    return RedisSharedGuard(
        "rediss://redis.example.invalid",
        http_per_client_per_minute=10,
        http_global_per_minute=100,
        websocket_global_limit=10,
        websocket_per_account_limit=1,
        websocket_lease_seconds=45,
        redis_client=redis,
    )


def test_server_control_snapshot_rejects_noncanonical_revision_metadata():
    class MalformedSnapshotRedis(FakeRedis):
        async def eval(self, script, numkeys, *values):
            if script == WEBSOCKET_SERVER_CONTROL_SNAPSHOT_SCRIPT:
                self.calls.append((script, numkeys, values))
                return json.dumps({
                    "control": ["0", False, "1700000000123"],
                    "instances": {},
                })
            return await super().eval(script, numkeys, *values)

    with pytest.raises(RuntimeError, match="control state"):
        asyncio.run(
            make_guard(MalformedSnapshotRedis()).get_websocket_server_control_snapshot()
        )


def test_server_control_snapshot_accepts_an_empty_replica_registry():
    redis = FakeRedis()
    redis.server_control_enabled = "0"
    redis.server_control_revision = "0"

    snapshot = asyncio.run(make_guard(redis).get_websocket_server_control_snapshot())

    assert snapshot["state"]["enabled"] is False
    assert snapshot["state"]["revision"] == 0
    assert snapshot["instances"] == []
    assert len(redis.calls) == 1
    assert redis.calls[0][0] == WEBSOCKET_SERVER_CONTROL_SNAPSHOT_SCRIPT


def test_server_control_snapshot_reads_state_and_replica_acks_atomically():
    redis = FakeRedis()
    redis.server_control_enabled = "0"
    redis.server_control_revision = "7"
    redis.instance_records["replica-a"] = json.dumps({
        "revision": "7",
        "ack_revision": "7",
        "provider_stopped": "1",
        "last_seen_ms": "1700000000123",
    })
    snapshot = asyncio.run(make_guard(redis).get_websocket_server_control_snapshot())

    assert snapshot["state"] == {
        "schema_version": 1,
        "enabled": False,
        "revision": 7,
        "updatedAtMs": 1700000000123,
        "scope": "shared",
    }
    assert snapshot["instances"] == [{
        "instance_id": "replica-a",
        "revision": 7,
        "ack_revision": 7,
        "provider_stopped": True,
        "last_seen_ms": 1700000000123,
    }]
    assert len(redis.calls) == 1
    assert redis.calls[0][0] == WEBSOCKET_SERVER_CONTROL_SNAPSHOT_SCRIPT
    assert redis.calls[0][1] == 2


def test_shared_guard_rejects_limits_above_project_caps():
    with pytest.raises(ValueError, match="10-user project cap"):
        RedisSharedGuard("rediss://redis.example.invalid", websocket_global_limit=11, redis_client=FakeRedis())
    with pytest.raises(ValueError, match="must not exceed 1"):
        RedisSharedGuard("rediss://redis.example.invalid", websocket_per_account_limit=2, redis_client=FakeRedis())


def test_shared_guard_defaults_to_ten_global_and_one_per_account():
    guard = RedisSharedGuard("rediss://redis.example.invalid", redis_client=FakeRedis())
    assert guard.websocket_global_limit == 10
    assert guard.websocket_per_account_limit == 1


def test_start_requires_healthy_shared_store():
    asyncio.run(make_guard(FakeRedis()).start())


def test_start_fails_when_redis_is_unavailable():
    redis = FakeRedis()
    redis.error = ConnectionError("offline")
    with pytest.raises(ConnectionError):
        asyncio.run(make_guard(redis).start())


def test_http_limit_uses_atomic_script_and_hashed_client_key():
    redis = FakeRedis()
    result = asyncio.run(make_guard(redis).allow_http("203.0.113.7", now=120.0))
    assert result == (True, 0)
    script, key_count, args = redis.calls[0]
    assert script == HTTP_LIMIT_SCRIPT and key_count == 2
    assert "203.0.113.7" not in args[0]
    assert args[2:] == (10, 100, 65)


def test_http_limit_returns_retry_after_when_rejected():
    redis = FakeRedis()
    redis.http_result = [0, 17]
    result = asyncio.run(make_guard(redis).allow_http("client", now=120.0))
    assert result == (False, 17)


def test_http_limit_propagates_redis_failure():
    redis = FakeRedis()
    redis.error = TimeoutError("redis timeout")
    with pytest.raises(TimeoutError):
        asyncio.run(make_guard(redis).allow_http("client", now=120.0))


def test_websocket_reserves_global_slot_before_account_identity():
    redis = FakeRedis()
    assert asyncio.run(make_guard(redis).acquire_websocket("connection-1"))
    script, key_count, args = redis.calls[0]
    assert script == WEBSOCKET_LEASE_SCRIPT and key_count == 2
    assert args[-1] == "connection-1"
    assert args[1] == RedisSharedGuard.NO_ACCOUNT_KEY
    assert args[2:] == (45_000, 10, 1, "connection-1")


def test_websocket_account_key_does_not_store_raw_subject():
    redis = FakeRedis()
    assert asyncio.run(
        make_guard(redis).acquire_websocket("connection-2", "firebase-user-private")
    )
    assert "firebase-user-private" not in redis.calls[0][2][1]


def test_websocket_cap_rejection_is_reported():
    redis = FakeRedis()
    redis.lease_result = 0
    assert not asyncio.run(make_guard(redis).acquire_websocket("connection-3"))


def test_websocket_renewal_and_release_use_atomic_scripts():
    redis = FakeRedis()
    guard = make_guard(redis)
    assert asyncio.run(guard.renew_websocket("connection-4", "account"))
    asyncio.run(guard.release_websocket("connection-4", "account"))
    assert redis.calls[0][0] == WEBSOCKET_RENEW_SCRIPT
    assert redis.calls[0][2][2:] == (45_000, "connection-4")
    assert redis.calls[1][0] == WEBSOCKET_RELEASE_SCRIPT

def test_websocket_renewal_rejects_missing_or_expired_lease():
    redis = FakeRedis()
    redis.renew_result = 0
    assert not asyncio.run(make_guard(redis).renew_websocket("expired-connection", "account"))
    assert redis.calls[0][0] == WEBSOCKET_RENEW_SCRIPT


def test_websocket_renewal_propagates_redis_failure():
    redis = FakeRedis()
    redis.error = ConnectionError("offline")
    with pytest.raises(ConnectionError):
        asyncio.run(make_guard(redis).renew_websocket("connection-5", "account"))


def test_close_releases_redis_client():
    redis = FakeRedis()
    asyncio.run(make_guard(redis).close())
    assert redis.closed


def test_websocket_lease_scripts_use_redis_server_time_not_client_clock():
    for script in (WEBSOCKET_LEASE_SCRIPT, WEBSOCKET_RENEW_SCRIPT):
        assert "redis.replicate_commands()" in script
        assert "redis.call('TIME')" in script
        assert "local now_ms = tonumber(redis_time[1])" in script
        assert "ARGV[5]" not in script


@pytest.mark.skipif(not os.getenv("REDIS_TEST_URL"), reason="CI Redis integration service is not configured")
def test_real_redis_lease_score_uses_server_time_and_requires_both_scope_leases():
    from redis.asyncio import Redis

    async def exercise():
        redis = Redis.from_url(os.environ["REDIS_TEST_URL"], decode_responses=True)
        suffix = uuid4().hex
        global_key = f"dezzta:{{guard-ws}}:global:clock:{suffix}"
        account_key = f"dezzta:{{guard-ws}}:account:clock:{suffix}"
        connection_id = f"clock-{suffix}"
        try:
            acquired = await redis.eval(
                WEBSOCKET_LEASE_SCRIPT, 2, global_key, account_key,
                30_000, 2, 1, connection_id,
            )
            assert int(acquired) == 1
            seconds, microseconds = await redis.time()
            server_now_ms = int(seconds) * 1000 + int(microseconds) // 1000
            expiry = int(await redis.zscore(global_key, connection_id))
            assert server_now_ms + 29_000 <= expiry <= server_now_ms + 30_000

            await redis.delete(account_key)
            renewed = await redis.eval(
                WEBSOCKET_RENEW_SCRIPT, 2, global_key, account_key,
                30_000, connection_id,
            )
            assert int(renewed) == 0
        finally:
            await redis.delete(global_key, account_key)
            await redis.aclose()

    asyncio.run(exercise())


@pytest.mark.skipif(not os.getenv("REDIS_TEST_URL"), reason="CI Redis integration service is not configured")
def test_redis_lua_scripts_enforce_http_and_websocket_limits():
    from redis.asyncio import Redis

    async def exercise():
        redis = Redis.from_url(os.environ["REDIS_TEST_URL"], decode_responses=True)
        guard = RedisSharedGuard(
            os.environ["REDIS_TEST_URL"],
            http_per_client_per_minute=2,
            http_global_per_minute=2,
            websocket_global_limit=2,
            websocket_per_account_limit=1,
            websocket_lease_seconds=30,
            redis_client=redis,
        )
        suffix = uuid4().hex
        connections = []
        try:
            await guard.start()
            identity = f"redis-integration-{suffix}"
            assert await guard.allow_http(identity) == (True, 0)
            assert await guard.allow_http(identity) == (True, 0)
            assert (await guard.allow_http(identity))[0] is False

            first = f"ws-{suffix}-1"
            second = f"ws-{suffix}-2"
            third = f"ws-{suffix}-3"
            assert await guard.acquire_websocket(first, f"account-{suffix}-a")
            connections.append((first, f"account-{suffix}-a"))
            assert not await guard.acquire_websocket(second, f"account-{suffix}-a")
            assert await guard.acquire_websocket(second, f"account-{suffix}-b")
            connections.append((second, f"account-{suffix}-b"))
            assert not await guard.acquire_websocket(third, f"account-{suffix}-c")
        finally:
            for connection_id, subject in connections:
                await guard.release_websocket(connection_id, subject)
            await guard.close()

    asyncio.run(exercise())


@pytest.mark.parametrize(
    "limit_name",
    [
        "http_per_client_per_minute",
        "http_global_per_minute",
        "websocket_global_limit",
        "websocket_per_account_limit",
        "websocket_lease_seconds",
    ],
)
@pytest.mark.parametrize(
    "invalid_value",
    [True, False, 0, -1, 1.5, 0.5, "2", None],
)
def test_shared_guard_rejects_non_positive_or_non_integer_limits(
    limit_name, invalid_value
):
    with pytest.raises(ValueError, match="positive integers"):
        RedisSharedGuard(
            "rediss://redis.example.invalid",
            **{limit_name: invalid_value},
            redis_client=FakeRedis(),
        )


def test_rediss_client_enforces_certificate_and_hostname_validation(monkeypatch):
    from redis.asyncio import Redis

    captured = {}

    def fake_from_url(cls, url, **options):
        captured["url"] = url
        captured["options"] = options
        return FakeRedis()

    monkeypatch.setattr(Redis, "from_url", classmethod(fake_from_url))

    RedisSharedGuard("rediss://redis.example.invalid:6380/0")

    assert captured["url"] == "rediss://redis.example.invalid:6380/0"
    assert captured["options"]["ssl_cert_reqs"] == "required"
    assert captured["options"]["ssl_check_hostname"] is True
    assert captured["options"]["socket_connect_timeout"] == 2



@pytest.mark.skipif(
    not os.getenv("REDIS_TEST_URL"),
    reason="CI Redis integration service is not configured",
)
def test_redis_websocket_lease_renewal_and_expiry_are_enforced(monkeypatch):
    """Exercise lease renewal and expiry against Redis, not the fake client."""
    from redis.asyncio import Redis

    async def exercise():
        redis = Redis.from_url(os.environ["REDIS_TEST_URL"], decode_responses=True)
        guard = RedisSharedGuard(
            os.environ["REDIS_TEST_URL"],
            websocket_global_limit=2,
            websocket_per_account_limit=1,
            websocket_lease_seconds=2,
            redis_client=redis,
        )
        suffix = uuid4().hex
        first = f"ws-lease-{suffix}-first"
        second = f"ws-lease-{suffix}-second"
        account = f"lease-account-{suffix}"
        connections = []
        try:
            await guard.start()
            assert await guard.acquire_websocket(first, account)
            connections.append((first, account))
            assert not await guard.acquire_websocket(second, account)

            # Redis TIME is authoritative. Renew before the original 2-second
            # expiry, then cross the original deadline while the renewed lease
            # must remain active.
            await asyncio.sleep(0.7)
            assert await guard.renew_websocket(first, account)
            await asyncio.sleep(1.5)
            assert not await guard.acquire_websocket(second, account)

            # Cross the renewed Redis-side deadline; renewal must now fail and
            # the same account may acquire a fresh connection lease.
            await asyncio.sleep(0.8)
            assert not await guard.renew_websocket(first, account)
            assert await guard.acquire_websocket(second, account)
            connections.append((second, account))
        finally:
            for connection_id, subject in connections:
                await guard.release_websocket(connection_id, subject)
            await guard.close()

    asyncio.run(exercise())


def test_plain_redis_client_does_not_enable_tls_options(monkeypatch):
    from redis.asyncio import Redis

    captured = {}

    def fake_from_url(cls, url, **options):
        captured["url"] = url
        captured["options"] = options
        return FakeRedis()

    monkeypatch.setattr(Redis, "from_url", classmethod(fake_from_url))

    RedisSharedGuard("redis://localhost:6379/0")

    assert captured["url"] == "redis://localhost:6379/0"
    assert "ssl_cert_reqs" not in captured["options"]
    assert "ssl_check_hostname" not in captured["options"]
    assert captured["options"]["socket_connect_timeout"] == 2

def test_websocket_ticket_is_digest_keyed_single_use_and_subject_bound():
    redis = FakeRedis()
    guard = make_guard(redis)
    ticket = asyncio.run(guard.issue_websocket_ticket("verified-account"))
    assert ticket not in repr(redis.ticket_values)
    assert len(redis.ticket_values) == 1
    assert asyncio.run(guard.consume_websocket_ticket(ticket)) == "verified-account"
    assert asyncio.run(guard.consume_websocket_ticket(ticket)) is None

@pytest.mark.parametrize("origin", ["", "https://bad origin.test", "x" * 513, 123])
def test_redis_websocket_ticket_rejects_invalid_origin_before_storage(origin):
    redis = FakeRedis()
    guard = make_guard(redis)

    with pytest.raises(ValueError, match="exact WebSocket origin"):
        asyncio.run(guard.issue_websocket_ticket("verified-account", origin=origin))

    assert redis.ticket_set_calls == []
    assert redis.ticket_values == {}


def test_redis_websocket_ticket_rejects_invalid_origin_before_consumption():
    redis = FakeRedis()
    guard = make_guard(redis)
    ticket = asyncio.run(guard.issue_websocket_ticket("verified-account"))

    assert asyncio.run(guard.consume_websocket_ticket(ticket, origin="https://bad origin.test")) is None
    assert redis.calls == []


def test_websocket_ticket_storage_uses_digest_key_exact_ttl_and_create_only_write():
    redis = FakeRedis()
    guard = make_guard(redis)
    ticket = asyncio.run(guard.issue_websocket_ticket("verified-account", origin="https://chart.example.test"))

    assert len(redis.ticket_set_calls) == 1
    key, raw_value, ttl, create_only = redis.ticket_set_calls[0]
    assert key == f"dezzta:{{guard-ws}}:ticket:{guard._digest(ticket)}"
    assert ticket not in key
    assert ttl == 90
    assert create_only is True
    assert raw_value == '{"origin":"https://chart.example.test","purpose":"market-data","subject":"verified-account"}'



def test_websocket_ticket_is_consumed_when_origin_does_not_match():
    redis = FakeRedis()
    guard = make_guard(redis)
    ticket = asyncio.run(
        guard.issue_websocket_ticket(
            "verified-account", origin="https://chart.example.test"
        )
    )

    assert asyncio.run(
        guard.consume_websocket_ticket(
            ticket, origin="https://other.example.test"
        )
    ) is None
    assert asyncio.run(
        guard.consume_websocket_ticket(
            ticket, origin="https://chart.example.test"
        )
    ) is None

def test_websocket_ticket_rejects_corrupt_stored_payload_and_consumes_it():
    redis = FakeRedis()
    guard = make_guard(redis)
    ticket = "T" * 43
    key = f"dezzta:{{guard-ws}}:ticket:{guard._digest(ticket)}"
    redis.ticket_values[key] = '{"subject":'

    assert asyncio.run(guard.consume_websocket_ticket(ticket)) is None
    assert key not in redis.ticket_values


def test_websocket_ticket_rejects_malformed_and_wrong_purpose():
    redis = FakeRedis()
    guard = make_guard(redis)
    ticket = asyncio.run(guard.issue_websocket_ticket("verified-account"))
    assert asyncio.run(guard.consume_websocket_ticket("short")) is None
    assert asyncio.run(guard.consume_websocket_ticket(ticket, purpose="wrong-purpose")) is None

@pytest.mark.skipif(not os.getenv("REDIS_TEST_URL"), reason="CI Redis integration service is not configured")
def test_redis_websocket_ticket_lua_consume_is_single_use():
    from redis.asyncio import Redis

    async def exercise():
        redis = Redis.from_url(os.environ["REDIS_TEST_URL"], decode_responses=True)
        guard = RedisSharedGuard(os.environ["REDIS_TEST_URL"], redis_client=redis)
        try:
            await guard.start()
            ticket = await guard.issue_websocket_ticket(f"ticket-account-{uuid4().hex}")
            ticket_key = f"dezzta:{{guard-ws}}:ticket:{guard._digest(ticket)}"
            remaining_ttl_ms = await redis.pttl(ticket_key)
            assert 0 < remaining_ttl_ms <= 90_000
            assert await guard.consume_websocket_ticket(ticket) is not None
            assert await guard.consume_websocket_ticket(ticket) is None
        finally:
            await guard.close()

    asyncio.run(exercise())


@pytest.mark.skipif(
    not os.getenv("REDIS_TEST_URL"),
    reason="CI Redis integration service is not configured",
)


@pytest.mark.skipif(not os.getenv("REDIS_TEST_URL"), reason="CI Redis integration service is not configured")
def test_redis_ticket_and_account_lease_are_atomic_across_backend_processes():
    """Two independent backend processes must share atomic ticket and lease state."""
    import multiprocessing
    from redis.asyncio import Redis

    redis_url = os.environ["REDIS_TEST_URL"]
    suffix = uuid4().hex
    account = f"cross-process-account-{suffix}"
    connection_ids = [f"cross-process-ws-{suffix}-1", f"cross-process-ws-{suffix}-2"]

    async def issue_ticket():
        redis = Redis.from_url(redis_url, decode_responses=True)
        guard = RedisSharedGuard(redis_url, redis_client=redis)
        try:
            await guard.start()
            return await guard.issue_websocket_ticket(account)
        finally:
            await guard.close()

    ticket = asyncio.run(issue_ticket())
    context = multiprocessing.get_context("spawn")
    ready_queue, result_queue = context.Queue(), context.Queue()
    start_event = context.Event()
    workers = [
        context.Process(target=_redis_guard_process_worker,
            args=(redis_url, ticket, account, cid, ready_queue, start_event, result_queue))
        for cid in connection_ids
    ]
    leased = []
    cleanup_redis = Redis.from_url(redis_url, decode_responses=True)
    cleanup_guard = RedisSharedGuard(redis_url, websocket_global_limit=4,
        websocket_per_account_limit=1, websocket_lease_seconds=30, redis_client=cleanup_redis)
    try:
        for worker in workers:
            worker.start()
        ready = [ready_queue.get(timeout=20) for _ in workers]
        assert all(item[0] == "ready" for item in ready)
        start_event.set()
        outcomes = [result_queue.get(timeout=20) for _ in workers]
        for worker in workers:
            worker.join(timeout=20)
            if worker.is_alive():
                worker.terminate()
                worker.join(timeout=5)
                pytest.fail("Redis guard worker process did not exit")
            assert worker.exitcode == 0
        assert all(item[0] == "result" for item in outcomes), outcomes
        assert sum(item[2] == account for item in outcomes) == 1
        assert sum(item[3] is True for item in outcomes) == 1
        leased = [item[1] for item in outcomes if item[3] is True]
    finally:
        start_event.set()
        for worker in workers:
            if worker.is_alive():
                worker.terminate()
                worker.join(timeout=5)
        async def cleanup():
            for cid in leased:
                await cleanup_guard.release_websocket(cid, account)
            await cleanup_guard.close()
        asyncio.run(cleanup())


def test_redis_ticket_and_lease_guards_share_atomic_state_across_clients():
    """Prove atomic ticket consumption and connection caps across Redis clients."""
    from redis.asyncio import Redis

    async def exercise():
        redis_url = os.environ["REDIS_TEST_URL"]
        redis_a = Redis.from_url(redis_url, decode_responses=True)
        redis_b = Redis.from_url(redis_url, decode_responses=True)
        limits = {
            "websocket_global_limit": 2,
            "websocket_per_account_limit": 1,
            "websocket_lease_seconds": 30,
        }
        guard_a = RedisSharedGuard(redis_url, redis_client=redis_a, **limits)
        guard_b = RedisSharedGuard(redis_url, redis_client=redis_b, **limits)
        suffix = uuid4().hex
        account = f"cross-client-account-{suffix}"
        first = f"cross-client-ws-{suffix}-1"
        second = f"cross-client-ws-{suffix}-2"
        third = f"cross-client-ws-{suffix}-3"
        leased = []
        try:
            await guard_a.start()
            await guard_b.start()

            ticket = await guard_a.issue_websocket_ticket(account)
            consumed = await asyncio.gather(
                guard_a.consume_websocket_ticket(ticket),
                guard_b.consume_websocket_ticket(ticket),
            )
            assert consumed.count(account) == 1
            assert consumed.count(None) == 1

            assert await guard_a.acquire_websocket(first, account)
            leased.append((first, account))
            assert not await guard_b.acquire_websocket(second, account)
            other_account = f"other-account-{suffix}"
            assert await guard_b.acquire_websocket(second, other_account)
            leased.append((second, other_account))
            assert not await guard_a.acquire_websocket(third, f"third-account-{suffix}")

            # A different Redis client can renew and release the same lease.
            assert await guard_b.renew_websocket(first, account)
            await guard_b.release_websocket(first, account)
            leased.remove((first, account))
            assert await guard_a.acquire_websocket(third, account)
            leased.append((third, account))
        finally:
            for connection_id, subject in leased:
                await guard_a.release_websocket(connection_id, subject)
            await guard_a.close()
            await guard_b.close()

    asyncio.run(exercise())


def test_in_memory_websocket_ticket_is_single_use_and_subject_bound():
    from app.websocket_tickets import InMemoryWebSocketTicketStore

    store = InMemoryWebSocketTicketStore()
    ticket = asyncio.run(store.issue_websocket_ticket("verified-account"))

    assert ticket not in repr(store._tickets)
    assert asyncio.run(store.consume_websocket_ticket(ticket)) == "verified-account"
    assert asyncio.run(store.consume_websocket_ticket(ticket)) is None


def test_in_memory_websocket_ticket_concurrent_consume_has_exactly_one_winner():
    from app.websocket_tickets import InMemoryWebSocketTicketStore

    store = InMemoryWebSocketTicketStore()
    ticket = asyncio.run(store.issue_websocket_ticket("verified-account"))

    async def consume_twice():
        return await asyncio.gather(
            store.consume_websocket_ticket(ticket),
            store.consume_websocket_ticket(ticket),
        )

    outcomes = asyncio.run(consume_twice())
    assert outcomes.count("verified-account") == 1
    assert outcomes.count(None) == 1


def test_in_memory_websocket_ticket_expires_at_exact_ttl_boundary(monkeypatch):
    import app.websocket_tickets as ticket_module

    now = [1_000.0]
    monkeypatch.setattr(ticket_module.time, "monotonic", lambda: now[0])
    store = ticket_module.InMemoryWebSocketTicketStore(ttl_seconds=30)
    ticket = asyncio.run(store.issue_websocket_ticket("verified-account"))

    now[0] = 1_030.0
    assert asyncio.run(store.consume_websocket_ticket(ticket)) is None
    assert store._tickets == {}


def test_in_memory_websocket_ticket_with_wrong_purpose_is_consumed():
    from app.websocket_tickets import InMemoryWebSocketTicketStore

    store = InMemoryWebSocketTicketStore()
    ticket = asyncio.run(store.issue_websocket_ticket("verified-account"))

    assert asyncio.run(
        store.consume_websocket_ticket(ticket, purpose="different-purpose")
    ) is None
    assert asyncio.run(store.consume_websocket_ticket(ticket)) is None


def test_redis_websocket_ticket_is_bound_to_exact_canonical_series():
    redis = FakeRedis()
    guard = make_guard(redis)
    series_a = {
        "provider": "databento", "dataset": "GLBX.MDP3",
        "publisherId": 1, "instrumentId": 101, "seriesType": "contract",
        "rawSymbol": "ESZ6", "timeframe": "1s", "bucketPolicy": "UTC_FIXED_V1",
        "calendarId": "", "calendarVersion": "",
        "canonicalInstrumentId": "0b6c5b4e-35d7-4d2f-9f6b-8c2f5f9d7a11",
    }
    series_b = {**series_a, "instrumentId": 202, "rawSymbol": "NQZ6",
                "canonicalInstrumentId": "1b6c5b4e-35d7-4d2f-9f6b-8c2f5f9d7a11"}
    ticket = asyncio.run(guard.issue_websocket_ticket("verified-account", series_identity=series_a))
    assert asyncio.run(guard.consume_websocket_ticket(ticket, expected_series_identity=series_b)) is None
    assert asyncio.run(guard.consume_websocket_ticket(ticket, expected_series_identity=series_a)) is None


def test_in_memory_websocket_ticket_is_bound_to_exact_canonical_series():
    from app.websocket_tickets import InMemoryWebSocketTicketStore

    store = InMemoryWebSocketTicketStore()
    series_a = {
        "provider": "databento", "dataset": "GLBX.MDP3",
        "publisherId": 1, "instrumentId": 101, "seriesType": "contract",
        "rawSymbol": "ESZ6", "timeframe": "1s", "bucketPolicy": "UTC_FIXED_V1",
        "calendarId": "", "calendarVersion": "",
        "canonicalInstrumentId": "0b6c5b4e-35d7-4d2f-9f6b-8c2f5f9d7a11",
    }
    series_b = {**series_a, "instrumentId": 202, "rawSymbol": "NQZ6",
                "canonicalInstrumentId": "1b6c5b4e-35d7-4d2f-9f6b-8c2f5f9d7a11"}
    ticket = asyncio.run(store.issue_websocket_ticket("verified-account", series_identity=series_a))
    assert asyncio.run(store.consume_websocket_ticket(ticket, expected_series_identity=series_b)) is None
    assert asyncio.run(store.consume_websocket_ticket(ticket, expected_series_identity=series_a)) is None

def test_websocket_lease_scripts_use_redis_server_time_before_mutations():
    for script in (WEBSOCKET_LEASE_SCRIPT, WEBSOCKET_RENEW_SCRIPT):
        assert "redis.replicate_commands()" in script
        assert script.index("redis.replicate_commands()") < script.index("redis.call('TIME')")
        assert script.index("redis.call('TIME')") < script.index("redis.call('ZREMRANGEBYSCORE'")
        assert "tonumber(redis_time[1]) * 1000 + math.floor(tonumber(redis_time[2]) / 1000)" in script
        assert "time.time" not in script


@pytest.mark.skipif(not os.getenv("REDIS_TEST_URL"), reason="CI Redis integration service is not configured")
def test_redis_websocket_lease_expiry_and_renewal_use_server_time():
    from redis.asyncio import Redis

    async def exercise():
        redis = Redis.from_url(os.environ["REDIS_TEST_URL"], decode_responses=True)
        guard = RedisSharedGuard(
            os.environ["REDIS_TEST_URL"],
            websocket_global_limit=2,
            websocket_per_account_limit=1,
            websocket_lease_seconds=1,
            redis_client=redis,
        )
        suffix = uuid4().hex
        connection = f"ws-server-time-{suffix}"
        subject = f"account-server-time-{suffix}"
        try:
            await guard.start()
            assert await guard.acquire_websocket(connection, subject)
            assert await guard.renew_websocket(connection, subject)
            await asyncio.sleep(1.15)
            assert not await guard.renew_websocket(connection, subject)
            replacement = f"ws-server-time-replacement-{suffix}"
            assert await guard.acquire_websocket(replacement, subject)
            await guard.release_websocket(replacement, subject)
        finally:
            await guard.release_websocket(connection, subject)
            await guard.close()

    asyncio.run(exercise())




def test_websocket_instance_heartbeat_uses_redis_time_and_exact_revision_ack():
    redis = FakeRedis()
    guard = make_guard(redis)
    timestamp = asyncio.run(guard.heartbeat_websocket_server_instance(
        "replica-a", 7, ack_revision=7, provider_stopped=True,
    ))
    assert timestamp == 1_700_000_000_123
    script, key_count, args = redis.calls[-1]
    assert script == WEBSOCKET_SERVER_INSTANCE_HEARTBEAT_SCRIPT
    assert key_count == 2
    assert args == (
        "dezzta:{guard-ws}:server-control",
        "dezzta:{guard-ws}:server-instances",
        "replica-a", "7", "7", "1",
    )
    assert "redis.replicate_commands()" in script
    assert script.index("redis.replicate_commands()") < script.index("redis.call('TIME')")



def test_websocket_instance_heartbeat_rejects_a_stale_revision_without_overwriting_ack():
    redis = FakeRedis()
    redis.server_control_revision = "8"
    redis.instance_records["replica-a"] = json.dumps({
        "revision": "8", "ack_revision": "8", "provider_stopped": "1",
        "last_seen_ms": "1700000000000",
    })
    with pytest.raises(RuntimeError, match="control revision changed"):
        asyncio.run(make_guard(redis).heartbeat_websocket_server_instance(
            "replica-a", 7, provider_stopped=False,
        ))
    assert json.loads(redis.instance_records["replica-a"])["ack_revision"] == "8"


def test_websocket_instance_heartbeat_cannot_ack_stop_while_desired_state_is_on():
    redis = FakeRedis()
    redis.server_control_revision = "9"
    redis.server_control_enabled = "1"
    with pytest.raises(RuntimeError, match="control revision changed"):
        asyncio.run(make_guard(redis).heartbeat_websocket_server_instance(
            "replica-a", 9, ack_revision=9, provider_stopped=True,
        ))
    assert "replica-a" not in redis.instance_records


def test_websocket_instance_heartbeat_requires_ack_revision_to_match_revision():
    with pytest.raises(ValueError, match="current revision"):
        asyncio.run(make_guard(FakeRedis()).heartbeat_websocket_server_instance(
            "replica-a", 10, ack_revision=9, provider_stopped=True,
        ))


def test_websocket_instance_heartbeat_requires_ack_for_confirmed_stop():
    with pytest.raises(ValueError, match="exact revision acknowledgement"):
        asyncio.run(make_guard(FakeRedis()).heartbeat_websocket_server_instance(
            "replica-a", 10, provider_stopped=True,
        ))

def test_websocket_instance_cannot_ack_stop_before_provider_is_confirmed_stopped():
    guard = make_guard(FakeRedis())
    with pytest.raises(ValueError, match="confirmed stop"):
        asyncio.run(guard.heartbeat_websocket_server_instance(
            "replica-a", 8, ack_revision=8, provider_stopped=False,
        ))


def test_websocket_instance_registry_keeps_unconfirmed_entries_until_explicit_removal():
    redis = FakeRedis()
    guard = make_guard(redis)
    asyncio.run(guard.heartbeat_websocket_server_instance(
        "replica-a", 4, provider_stopped=False,
    ))
    asyncio.run(guard.heartbeat_websocket_server_instance(
        "replica-b", 4, ack_revision=4, provider_stopped=True,
    ))
    instances = asyncio.run(guard.get_websocket_server_instances())
    assert instances == [
        {
            "instance_id": "replica-a", "revision": 4, "ack_revision": None,
            "provider_stopped": False, "last_seen_ms": 1_700_000_000_123,
        },
        {
            "instance_id": "replica-b", "revision": 4, "ack_revision": 4,
            "provider_stopped": True, "last_seen_ms": 1_700_000_000_123,
        },
    ]
    assert asyncio.run(guard.remove_websocket_server_instance("replica-a", provider_stopped=True))
    assert [item["instance_id"] for item in asyncio.run(
        guard.get_websocket_server_instances()
    )] == ["replica-b"]


@pytest.mark.parametrize("revision", (True, -1, 1.5))
def test_websocket_instance_heartbeat_rejects_invalid_revisions(revision):
    with pytest.raises(ValueError, match="revision"):
        asyncio.run(make_guard(FakeRedis()).heartbeat_websocket_server_instance(
            "replica-a", revision, provider_stopped=False,
        ))


def test_websocket_instance_registry_refuses_unconfirmed_removal():
    guard = make_guard(FakeRedis())
    with pytest.raises(ValueError, match="shutdown is confirmed"):
        asyncio.run(guard.remove_websocket_server_instance(
            "replica-a", provider_stopped=False,
        ))


def test_websocket_instance_registry_rejects_malformed_entries():
    redis = FakeRedis()
    redis.instance_records["replica-a"] = "{not-json"
    with pytest.raises(RuntimeError, match="malformed"):
        asyncio.run(make_guard(redis).get_websocket_server_instances())


@pytest.mark.parametrize(
    "encoded",
    (
        '{"revision":true,"ack_revision":true,"provider_stopped":"1","last_seen_ms":"1700000000123"}',
        '{"revision":1.0,"ack_revision":"1","provider_stopped":"1","last_seen_ms":"1700000000123"}',
        '{"revision":"01","ack_revision":"1","provider_stopped":"1","last_seen_ms":"1700000000123"}',
        '{"revision":"1","ack_revision":1,"provider_stopped":"1","last_seen_ms":"1700000000123"}',
        '{"revision":"1","ack_revision":"1","provider_stopped":true,"last_seen_ms":"1700000000123"}',
        '{"revision":"1","ack_revision":"1","provider_stopped":"1","last_seen_ms":1700000000123}',
        '{"revision":"1","ack_revision":"1","provider_stopped":"1","last_seen_ms":"1700000000123","extra":"unexpected"}',
        '{"revision":"4","ack_revision":"5","provider_stopped":"1","last_seen_ms":"1700000000123"}',
        '{"revision":"4","ack_revision":"","provider_stopped":"1","last_seen_ms":"1700000000123"}',
        '{"revision":"4","ack_revision":"4","provider_stopped":"0","last_seen_ms":"1700000000123"}',
    ),
)
def test_websocket_instance_registry_rejects_noncanonical_ack_payloads(encoded):
    redis = FakeRedis()
    redis.instance_records["replica-a"] = encoded
    with pytest.raises(RuntimeError, match="malformed"):
        asyncio.run(make_guard(redis).get_websocket_server_instances())


def test_websocket_instance_registry_rejects_invalid_replica_identity():
    redis = FakeRedis()
    redis.instance_records["replica/attacker"] = json.dumps({
        "revision": "1", "ack_revision": "1", "provider_stopped": "1",
        "last_seen_ms": "1700000000123",
    })
    with pytest.raises(RuntimeError, match="identity"):
        asyncio.run(make_guard(redis).get_websocket_server_instances())


def test_websocket_instance_registry_propagates_redis_unavailability():
    redis = FakeRedis()
    redis.error = TimeoutError("redis unavailable")
    with pytest.raises(TimeoutError):
        asyncio.run(make_guard(redis).get_websocket_server_instances())

@pytest.mark.skipif(not os.getenv("REDIS_TEST_URL"), reason="CI Redis integration service is not configured")
def test_redis_server_control_snapshot_returns_atomic_state_and_empty_or_populated_registry():
    from redis.asyncio import Redis

    async def exercise():
        redis = Redis.from_url(os.environ["REDIS_TEST_URL"], decode_responses=True)
        suffix = uuid4().hex
        control_key = f"dezzta:{{guard-ws}}:server-control:snapshot:{suffix}"
        registry_key = f"dezzta:{{guard-ws}}:server-instances:snapshot:{suffix}"
        try:
            await redis.hset(
                control_key,
                mapping={"enabled": "0", "revision": "12", "updated_at_ms": "1700000000123"},
            )
            empty_encoded = await redis.eval(
                WEBSOCKET_SERVER_CONTROL_SNAPSHOT_SCRIPT,
                2,
                control_key,
                registry_key,
            )
            empty_snapshot = json.loads(empty_encoded)
            assert empty_snapshot["control"] == ["0", "12", "1700000000123"]
            assert empty_snapshot["instances"] == {}

            await redis.hset(
                registry_key,
                "replica-a",
                json.dumps({
                    "revision": "12",
                    "ack_revision": "12",
                    "provider_stopped": "1",
                    "last_seen_ms": "1700000000123",
                }),
            )
            populated_encoded = await redis.eval(
                WEBSOCKET_SERVER_CONTROL_SNAPSHOT_SCRIPT,
                2,
                control_key,
                registry_key,
            )
            populated_snapshot = json.loads(populated_encoded)
            assert populated_snapshot["control"] == ["0", "12", "1700000000123"]
            assert json.loads(populated_snapshot["instances"]["replica-a"]) == {
                "revision": "12",
                "ack_revision": "12",
                "provider_stopped": "1",
                "last_seen_ms": "1700000000123",
            }
        finally:
            await redis.delete(control_key, registry_key)
            await redis.aclose()

    asyncio.run(exercise())


@pytest.mark.skipif(not os.getenv("REDIS_TEST_URL"), reason="CI Redis integration service is not configured")
def test_redis_websocket_instance_heartbeat_is_atomic_with_current_server_revision():
    from redis.asyncio import Redis

    async def exercise():
        redis = Redis.from_url(os.environ["REDIS_TEST_URL"], decode_responses=True)
        suffix = uuid4().hex
        control_key = f"dezzta:{{guard-ws}}:server-control:test:{suffix}"
        registry_key = f"dezzta:{{guard-ws}}:server-instances:test:{suffix}"
        instance_id = f"replica-{suffix}"
        try:
            await redis.hset(control_key, mapping={"revision": "7", "enabled": "0"})
            acknowledged = await redis.eval(
                WEBSOCKET_SERVER_INSTANCE_HEARTBEAT_SCRIPT,
                2,
                control_key,
                registry_key,
                instance_id,
                "7",
                "7",
                "1",
            )
            assert int(acknowledged) > 0

            # A delayed old poll must not overwrite the exact OFF ACK after ON
            # has advanced the shared revision.
            await redis.hset(control_key, mapping={"revision": "8", "enabled": "1"})
            stale = await redis.eval(
                WEBSOCKET_SERVER_INSTANCE_HEARTBEAT_SCRIPT,
                2,
                control_key,
                registry_key,
                instance_id,
                "7",
                "",
                "0",
            )
            assert int(stale) == -1
            stored = json.loads(await redis.hget(registry_key, instance_id))
            assert stored["revision"] == "7"
            assert stored["ack_revision"] == "7"
            assert stored["provider_stopped"] == "1"

            # An OFF ACK is invalid while the desired shared state is ON.
            invalid_ack = await redis.eval(
                WEBSOCKET_SERVER_INSTANCE_HEARTBEAT_SCRIPT,
                2,
                control_key,
                registry_key,
                instance_id,
                "8",
                "8",
                "1",
            )
            assert int(invalid_ack) == -2
            stored = json.loads(await redis.hget(registry_key, instance_id))
            assert stored["ack_revision"] == "7"

            current_on = await redis.eval(
                WEBSOCKET_SERVER_INSTANCE_HEARTBEAT_SCRIPT,
                2,
                control_key,
                registry_key,
                instance_id,
                "8",
                "",
                "0",
            )
            assert int(current_on) > 0

            await redis.hset(control_key, mapping={"revision": "9", "enabled": "0"})
            current_off = await redis.eval(
                WEBSOCKET_SERVER_INSTANCE_HEARTBEAT_SCRIPT,
                2,
                control_key,
                registry_key,
                instance_id,
                "9",
                "9",
                "1",
            )
            assert int(current_off) > 0
            stored = json.loads(await redis.hget(registry_key, instance_id))
            assert stored["revision"] == "9"
            assert stored["ack_revision"] == "9"
            assert stored["provider_stopped"] == "1"
        finally:
            await redis.delete(control_key, registry_key)
            await redis.aclose()

    asyncio.run(exercise())

def test_redis_biquote_quote_ticket_is_purpose_and_identity_bound():
    from app.biquote_ticket_identity import BIQUOTE_QUOTE_TICKET_PURPOSE

    redis = FakeRedis()
    guard = make_guard(redis)
    identity = {
        "provider": "biquote",
        "dataset": "INDICATIVE",
        "venue": "fx",
        "canonicalInstrumentId": "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11",
    }
    ticket = asyncio.run(
        guard.issue_websocket_ticket(
            "verified-account",
            origin="https://chart.example.test",
            purpose=BIQUOTE_QUOTE_TICKET_PURPOSE,
            quote_identity=identity,
        )
    )
    payload = json.loads(next(iter(redis.ticket_values.values())))
    assert payload["purpose"] == BIQUOTE_QUOTE_TICKET_PURPOSE
    assert payload["quoteIdentity"] == identity
    assert "seriesIdentity" not in payload

    assert asyncio.run(
        guard.consume_websocket_ticket(
            ticket,
            purpose=BIQUOTE_QUOTE_TICKET_PURPOSE,
            origin="https://chart.example.test",
            expected_quote_identity=identity,
        )
    ) == "verified-account"


def test_redis_biquote_quote_ticket_rejects_identity_and_purpose_mismatch():
    from app.biquote_ticket_identity import BIQUOTE_QUOTE_TICKET_PURPOSE

    redis = FakeRedis()
    guard = make_guard(redis)
    identity = {
        "provider": "biquote",
        "dataset": "INDICATIVE",
        "venue": "fx",
        "canonicalInstrumentId": "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11",
    }
    ticket = asyncio.run(
        guard.issue_websocket_ticket(
            "verified-account",
            purpose=BIQUOTE_QUOTE_TICKET_PURPOSE,
            quote_identity=identity,
        )
    )

    assert asyncio.run(guard.consume_websocket_ticket(ticket)) is None
    assert asyncio.run(
        guard.consume_websocket_ticket(
            ticket,
            purpose=BIQUOTE_QUOTE_TICKET_PURPOSE,
            expected_quote_identity=identity,
        )
    ) is None


def test_redis_biquote_quote_ticket_requires_quote_identity():
    from app.biquote_ticket_identity import BIQUOTE_QUOTE_TICKET_PURPOSE

    guard = make_guard(FakeRedis())
    with pytest.raises(ValueError, match="quote identity"):
        asyncio.run(
            guard.issue_websocket_ticket(
                "verified-account",
                purpose=BIQUOTE_QUOTE_TICKET_PURPOSE,
            )
        )

