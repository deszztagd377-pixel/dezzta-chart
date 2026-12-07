from __future__ import annotations

import asyncio

import pytest

from app.shared_guard import RedisSharedGuard, WEBSOCKET_SERVER_SET_SCRIPT


class ControlRedis:
    def __init__(self):
        self.hashes = {}
        self.calls = []
        self.error = None
        self.lock = asyncio.Lock()

    async def hsetnx(self, key, field, value):
        if self.error:
            raise self.error
        async with self.lock:
            record = self.hashes.setdefault(key, {})
            if field in record:
                return 0
            record[field] = str(value)
            return 1

    async def hmget(self, key, *fields):
        if self.error:
            raise self.error
        record = self.hashes.get(key, {})
        return [record.get(field) for field in fields]

    async def eval(self, script, numkeys, *args):
        if self.error:
            raise self.error
        self.calls.append((script, numkeys, args))
        if script != WEBSOCKET_SERVER_SET_SCRIPT or numkeys != 1:
            raise AssertionError("Unexpected Redis script")
        key, enabled, updated_at_ms = args
        async with self.lock:
            record = self.hashes.setdefault(key, {})
            revision = int(record.get("revision", "0")) + 1
            record.update(
                enabled=str(enabled),
                revision=str(revision),
                updated_at_ms=str(updated_at_ms),
            )
            return revision


def make_guard(redis):
    return RedisSharedGuard("rediss://redis.example.invalid", redis_client=redis)


def test_server_control_initializes_production_default_off_and_reads_shared_state():
    redis = ControlRedis()
    guard = make_guard(redis)
    asyncio.run(guard.ensure_websocket_server_state(default_enabled=False))
    state = asyncio.run(guard.get_websocket_server_state())
    assert state["enabled"] is False
    assert state["revision"] == 0
    assert state["scope"] == "shared"


def test_server_control_initialization_never_overwrites_existing_owner_state():
    redis = ControlRedis()
    guard = make_guard(redis)
    asyncio.run(guard.ensure_websocket_server_state(default_enabled=True))
    asyncio.run(guard.set_websocket_server_enabled(False))
    asyncio.run(guard.ensure_websocket_server_state(default_enabled=True))
    state = asyncio.run(guard.get_websocket_server_state())
    assert state["enabled"] is False
    assert state["revision"] == 1


def test_server_control_mutation_is_atomic_and_increments_revision():
    redis = ControlRedis()
    guard = make_guard(redis)
    asyncio.run(guard.ensure_websocket_server_state(default_enabled=False))
    state = asyncio.run(guard.set_websocket_server_enabled(True))
    assert state["enabled"] is True
    assert state["revision"] == 1
    assert redis.calls[0][0] == WEBSOCKET_SERVER_SET_SCRIPT
    assert redis.calls[0][1] == 1


@pytest.mark.parametrize("enabled", [0, 1, "true", None])
def test_server_control_rejects_non_boolean_mutations(enabled):
    guard = make_guard(ControlRedis())
    with pytest.raises(ValueError, match="must be a boolean"):
        asyncio.run(guard.set_websocket_server_enabled(enabled))


def test_server_control_fails_closed_on_missing_or_malformed_shared_state():
    redis = ControlRedis()
    guard = make_guard(redis)
    with pytest.raises(RuntimeError, match="unavailable or malformed"):
        asyncio.run(guard.get_websocket_server_state())
    redis.hashes[guard.WEBSOCKET_SERVER_CONTROL_KEY] = {
        "enabled": "maybe",
        "revision": "0",
        "updated_at_ms": "1",
    }
    with pytest.raises(RuntimeError, match="unavailable or malformed"):
        asyncio.run(guard.get_websocket_server_state())


def test_server_control_propagates_redis_outage():
    redis = ControlRedis()
    redis.error = TimeoutError("redis timeout")
    guard = make_guard(redis)
    with pytest.raises(TimeoutError):
        asyncio.run(guard.ensure_websocket_server_state(default_enabled=False))
