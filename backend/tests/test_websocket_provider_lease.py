from __future__ import annotations

import asyncio

import pytest

from app.websocket_provider_lease import (
    RedisProviderLeaseLost,
    RedisProviderLeaseUnavailable,
    RedisProviderOwnershipLease,
)


class FakeAsyncRedis:
    def __init__(self):
        self.values = {}
        self.raise_on_set = False
        self.raise_on_eval = False

    async def set(self, key, value, *, nx=False, px=None):
        if self.raise_on_set:
            raise OSError("redis unavailable")
        if nx and key in self.values:
            return None
        self.values[key] = value
        return True

    async def eval(self, script, numkeys, key, token, *args):
        assert numkeys == 1
        if self.raise_on_eval:
            raise OSError("redis unavailable")
        if "PEXPIRE" in script:
            if self.values.get(key) == token:
                return 1
            return 0
        if "DEL" in script:
            if self.values.get(key) == token:
                del self.values[key]
                return 1
            return 0
        raise AssertionError("Unexpected Lua script")


@pytest.mark.asyncio
async def _test_only_one_replica_can_acquire_provider_lease():
    redis = FakeAsyncRedis()
    first = RedisProviderOwnershipLease(redis)
    second = RedisProviderOwnershipLease(redis)

    assert await first.acquire() is True
    assert await second.acquire() is False
    assert await first.renew() is True
    assert await first.release() is True
    assert await second.acquire() is True


@pytest.mark.asyncio
async def _test_old_token_cannot_renew_or_release_successor_lease():
    redis = FakeAsyncRedis()
    old = RedisProviderOwnershipLease(redis)
    successor = RedisProviderOwnershipLease(redis)

    assert await old.acquire() is True
    redis.values[old.key] = "successor-token"

    assert await old.renew() is False
    assert old.lost is True
    assert await old.release() is False
    assert redis.values[old.key] == "successor-token"
    assert await successor.acquire() is False


@pytest.mark.asyncio
async def _test_redis_unavailable_is_not_treated_as_successful_acquisition():
    redis = FakeAsyncRedis()
    redis.raise_on_set = True
    lease = RedisProviderOwnershipLease(redis)

    with pytest.raises(RedisProviderLeaseUnavailable):
        await lease.acquire()
    assert lease.acquired is False


@pytest.mark.asyncio
async def _test_redis_renewal_outage_is_reported_and_does_not_extend_ownership():
    redis = FakeAsyncRedis()
    lease = RedisProviderOwnershipLease(redis)

    assert await lease.acquire() is True
    redis.raise_on_eval = True
    with pytest.raises(RedisProviderLeaseUnavailable):
        await lease.renew()
    # A timed-out renewal has an ambiguous Redis outcome. The process must
    # stop treating its local token as proof of ownership and fail closed.
    assert lease.acquired is False
    assert lease.lost is True
    with pytest.raises(RedisProviderLeaseLost):
        await lease.acquire()


@pytest.mark.asyncio
async def _test_lost_lease_cannot_be_reacquired_by_the_same_instance():
    redis = FakeAsyncRedis()
    lease = RedisProviderOwnershipLease(redis)

    assert await lease.acquire() is True
    redis.values[lease.key] = "new-owner"
    assert await lease.renew() is False
    with pytest.raises(RedisProviderLeaseLost):
        await lease.acquire()


@pytest.mark.asyncio
async def _test_release_is_token_checked():
    redis = FakeAsyncRedis()
    lease = RedisProviderOwnershipLease(redis)

    assert await lease.acquire() is True
    redis.values[lease.key] = "new-owner"
    assert await lease.release() is False
    assert redis.values[lease.key] == "new-owner"


def test_only_one_replica_can_acquire_provider_lease():
    asyncio.run(_test_only_one_replica_can_acquire_provider_lease())

def test_old_token_cannot_renew_or_release_successor_lease():
    asyncio.run(_test_old_token_cannot_renew_or_release_successor_lease())

def test_redis_unavailable_is_not_treated_as_successful_acquisition():
    asyncio.run(_test_redis_unavailable_is_not_treated_as_successful_acquisition())

def test_redis_renewal_outage_is_reported_and_does_not_extend_ownership():
    asyncio.run(_test_redis_renewal_outage_is_reported_and_does_not_extend_ownership())

def test_lost_lease_cannot_be_reacquired_by_the_same_instance():
    asyncio.run(_test_lost_lease_cannot_be_reacquired_by_the_same_instance())

def test_release_is_token_checked():
    asyncio.run(_test_release_is_token_checked())
