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
        self.raise_on_get = False
        self.raise_after_release = False
        self.set_calls = []

    async def set(self, key, value, *, nx=False, px=None):
        self.set_calls.append({"key": key, "value": value, "nx": nx, "px": px})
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
        if "return 1" in script:
            if self.values.get(key) == token:
                return 1
            return 0
        if "DEL" in script:
            if self.values.get(key) == token:
                del self.values[key]
                if self.raise_after_release:
                    self.raise_after_release = False
                    raise OSError("release response lost after commit")
                return 1
            return 0
        raise AssertionError("Unexpected Lua script")

    async def get(self, key):
        if self.raise_on_get:
            raise OSError("redis unavailable")
        return self.values.get(key)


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
    # The old token cannot remove the successor claim. It can, however,
    # retire its own local lease because it no longer owns the Redis key.
    assert await old.release() is True
    assert old._claimed is False
    assert redis.values[old.key] == "successor-token"
    assert await successor.acquire() is False


@pytest.mark.asyncio
async def _test_redis_unavailable_is_not_treated_as_successful_acquisition():
    redis = FakeAsyncRedis()
    redis.raise_on_set = True
    redis.raise_on_get = True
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
    # A zero result confirms this token no longer owns the key. Retire
    # the local stale lease without deleting or modifying the successor token.
    assert await lease.release() is True
    assert lease.lost is True
    assert lease._claimed is False
    assert redis.values[lease.key] == "new-owner"




async def _test_persistent_claim_does_not_expire_while_owner_is_paused():
    redis = FakeAsyncRedis()
    paused_owner = RedisProviderOwnershipLease(redis)
    successor = RedisProviderOwnershipLease(redis)

    assert await paused_owner.acquire() is True
    assert paused_owner.key.startswith("dezzta:{guard-ws}:provider-owner:")
    assert redis.set_calls[-1]["px"] is None
    # Simulate an arbitrarily long process pause: no TTL exists to transfer
    # ownership to another replica while the old upstream socket may survive.
    assert await successor.acquire() is False
    assert redis.values[paused_owner.key] == redis.set_calls[0]["value"]

    # The original owner may release only after its caller has confirmed stop.
    assert await paused_owner.release() is True
    assert await successor.acquire() is True



@pytest.mark.asyncio
async def _test_ambiguous_release_readback_retires_already_deleted_claim():
    redis = FakeAsyncRedis()
    lease = RedisProviderOwnershipLease(redis)
    successor = RedisProviderOwnershipLease(redis)

    assert await lease.acquire() is True
    redis.raise_after_release = True

    # Redis deletes the key, but the command response is lost. A read-back
    # confirms this stopped owner no longer holds the claim.
    assert await lease.release() is True
    assert lease.acquired is False
    assert lease.lost is True
    assert lease.key not in redis.values
    assert await successor.acquire() is True


@pytest.mark.asyncio
async def _test_ambiguous_release_keeps_claim_when_readback_still_matches():
    redis = FakeAsyncRedis()
    lease = RedisProviderOwnershipLease(redis)

    assert await lease.acquire() is True
    redis.raise_on_eval = True
    with pytest.raises(RedisProviderLeaseUnavailable):
        await lease.release()
    assert lease.key in redis.values
    assert redis.values[lease.key] == lease._token
    assert lease.acquired is False
    assert lease.lost is True

    # Once Redis is reachable again, the same token-checked release can finish.
    redis.raise_on_eval = False
    assert await lease.release() is True
    assert lease.key not in redis.values


def test_ambiguous_release_readback_retires_already_deleted_claim():
    asyncio.run(_test_ambiguous_release_readback_retires_already_deleted_claim())


def test_ambiguous_release_keeps_claim_when_readback_still_matches():
    asyncio.run(_test_ambiguous_release_keeps_claim_when_readback_still_matches())

def test_persistent_claim_does_not_expire_while_owner_is_paused():
    asyncio.run(_test_persistent_claim_does_not_expire_while_owner_is_paused())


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
