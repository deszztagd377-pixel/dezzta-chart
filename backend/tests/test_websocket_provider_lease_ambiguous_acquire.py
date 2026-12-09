from __future__ import annotations

import asyncio

import pytest

from app.websocket_provider_lease import (
    RedisProviderLeaseUnavailable,
    RedisProviderOwnershipLease,
)


class AmbiguousSetRedis:
    def __init__(self, *, stored_value=None, get_fails=False):
        self.value = stored_value
        self.get_fails = get_fails
        self.set_calls = 0
        self.get_calls = 0
        self.eval_calls = 0

    async def set(self, key, value, *, nx=False, px=None):
        self.set_calls += 1
        assert nx is True
        assert px is None
        if self.value is None:
            self.value = value
        # Simulate Redis committing SET NX while the response is lost.
        raise OSError("response lost after Redis commit")

    async def get(self, key):
        self.get_calls += 1
        if self.get_fails:
            raise OSError("Redis read unavailable")
        return self.value

    async def eval(self, script, numkeys, key, token, *args):
        self.eval_calls += 1
        assert numkeys == 1
        if "DEL" in script and self.value in (token, token.encode("utf-8")):
            self.value = None
            return 1
        if "return 1" in script and self.value in (token, token.encode("utf-8")):
            return 1
        return 0


def test_ambiguous_set_response_recovers_ownership_only_for_exact_instance_token():
    async def run():
        redis = AmbiguousSetRedis()
        lease = RedisProviderOwnershipLease(redis)

        assert await lease.acquire() is True
        assert lease.acquired is True
        assert lease.lost is False
        assert redis.set_calls == 1
        assert redis.get_calls == 1
        assert await lease.renew() is True
        assert await lease.release() is True
        assert redis.value is None

    asyncio.run(run())


def test_ambiguous_set_does_not_claim_another_instances_token():
    async def run():
        redis = AmbiguousSetRedis(stored_value="different-owner-token")
        lease = RedisProviderOwnershipLease(redis)

        assert await lease.acquire() is False
        assert lease.acquired is False
        assert lease.lost is False
        assert redis.get_calls == 1

    asyncio.run(run())


def test_ambiguous_set_with_unavailable_verification_fails_closed():
    async def run():
        redis = AmbiguousSetRedis(get_fails=True)
        lease = RedisProviderOwnershipLease(redis)

        with pytest.raises(RedisProviderLeaseUnavailable):
            await lease.acquire()
        assert lease.acquired is False
        assert lease.lost is False

    asyncio.run(run())


def test_ambiguous_set_recognizes_binary_redis_response():
    async def run():
        redis = AmbiguousSetRedis()
        lease = RedisProviderOwnershipLease(redis)
        # Preseed with the exact token to model a bytes-returning Redis client.
        redis.value = lease._token.encode("utf-8")

        assert await lease.acquire() is True
        assert lease.acquired is True

    asyncio.run(run())
