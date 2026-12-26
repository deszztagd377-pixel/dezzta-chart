from __future__ import annotations

import asyncio

import pytest

from app.ohlcv_redis_ack_lease import (
    OhlcvAckConsumerLeaseLost,
    OhlcvAckConsumerLeaseUnavailable,
    RedisOhlcvAckConsumerLease,
)


class FakeRedis:
    def __init__(self):
        self.values = {}
        self.fail_set_after_commit = False
        self.fail_eval = False
        self.fail_release_after_commit = False
        self.fail_release_before_commit = False

    async def set(self, key, value, *, nx=False, px=None):
        if nx and key in self.values:
            return None
        self.values[key] = value
        if self.fail_set_after_commit:
            self.fail_set_after_commit = False
            raise ConnectionError("SET response lost after commit")
        return True

    async def get(self, key):
        return self.values.get(key)

    async def eval(self, script, numkeys, key, *args):
        if self.fail_eval:
            raise ConnectionError("redis response unavailable")
        current = self.values.get(key)
        if "PEXPIRE" in script:
            return 1 if current == args[0] else 0
        if "redis.call('DEL'" in script:
            if self.fail_release_before_commit:
                self.fail_release_before_commit = False
                raise ConnectionError("DEL failed before commit")
            if current == args[0]:
                del self.values[key]
                if self.fail_release_after_commit:
                    self.fail_release_after_commit = False
                    raise ConnectionError("DEL response lost after commit")
                return 1
            return 0
        return 1 if current == args[0] else 0


def make_lease(redis, *, consumer="device-1", fence=1):
    return RedisOhlcvAckConsumerLease(
        redis,
        account_subject="firebase-user",
        consumer_id=consumer,
        series_key="a" * 64,
        fencing_token=fence,
        ttl_ms=3_000,
    )


def test_ack_consumer_lease_is_exclusive_and_released():
    async def scenario():
        redis = FakeRedis()
        first = make_lease(redis)
        second = make_lease(redis)
        await first.acquire()
        with pytest.raises(OhlcvAckConsumerLeaseUnavailable):
            await second.acquire()
        assert await first.renew() is True
        await first.assert_owned()
        assert await first.release() is True
        await second.acquire()
        await second.assert_owned()
    asyncio.run(scenario())


def test_ack_consumer_lease_fails_closed_after_owner_replacement():
    async def scenario():
        redis = FakeRedis()
        first = make_lease(redis)
        await first.acquire()
        redis.values[first.key] = "successor-token"
        with pytest.raises(OhlcvAckConsumerLeaseLost):
            await first.assert_owned()
        assert await first.renew() is False
    asyncio.run(scenario())


def test_ack_consumer_lease_key_does_not_expose_identity():
    lease = make_lease(FakeRedis())
    assert "firebase-user" not in lease.key
    assert "device-1" not in lease.key
    assert len(lease.key) < 128


def test_ack_consumer_lease_rejects_unavailable_redis():
    async def scenario():
        class BrokenRedis:
            async def set(self, *args, **kwargs):
                raise ConnectionError("redis unavailable")
        lease = make_lease(BrokenRedis())
        with pytest.raises(OhlcvAckConsumerLeaseUnavailable):
            await lease.acquire()
    asyncio.run(scenario())


def test_durable_fence_can_only_be_bound_after_lease_acquisition():
    async def scenario():
        lease = make_lease(FakeRedis(), fence=None)
        with pytest.raises(OhlcvAckConsumerLeaseLost):
            lease.set_fencing_token(1)
        await lease.acquire()
        lease.set_fencing_token(1)
        assert lease.fencing_token == 1
        await lease.assert_owned()
        await lease.release()

    asyncio.run(scenario())

def test_stale_lease_release_never_deletes_successor_owner():
    async def scenario():
        redis = FakeRedis()
        first = make_lease(redis)
        await first.acquire()
        successor_token = "successor-owner-token"
        redis.values[first.key] = successor_token

        assert await first.release() is False
        assert redis.values[first.key] == successor_token

    asyncio.run(scenario())


def test_ack_consumer_lease_renewal_outage_invalidates_local_ownership():
    async def scenario():
        redis = FakeRedis()
        lease = make_lease(redis)
        await lease.acquire()
        redis.fail_eval = True

        assert await lease.renew() is False
        assert lease._acquired is False
        # A later Redis recovery must not silently resurrect this socket's lease.
        redis.fail_eval = False
        with pytest.raises(OhlcvAckConsumerLeaseLost):
            await lease.assert_owned()

    asyncio.run(scenario())


def test_ack_consumer_lease_ownership_probe_outage_invalidates_local_ownership():
    async def scenario():
        redis = FakeRedis()
        lease = make_lease(redis)
        await lease.acquire()
        redis.fail_eval = True

        with pytest.raises(OhlcvAckConsumerLeaseUnavailable):
            await lease.assert_owned()
        assert lease._acquired is False

    asyncio.run(scenario())


def test_ack_consumer_lease_confirms_ambiguous_set_before_failing():
    async def scenario():
        redis = FakeRedis()
        redis.fail_set_after_commit = True
        lease = make_lease(redis)

        await lease.acquire()
        assert lease._acquired is True
        await lease.assert_owned()
        assert await lease.release() is True
        assert lease.key not in redis.values

    asyncio.run(scenario())


def test_ack_consumer_lease_does_not_claim_after_ambiguous_set_by_another_owner():
    async def scenario():
        class AmbiguousOtherOwnerRedis(FakeRedis):
            async def set(self, key, value, *, nx=False, px=None):
                self.values[key] = "different-owner-token"
                raise ConnectionError("ambiguous SET")
        redis = AmbiguousOtherOwnerRedis()
        lease = make_lease(redis)

        with pytest.raises(OhlcvAckConsumerLeaseUnavailable):
            await lease.acquire()
        assert lease._acquired is False
        assert redis.values[lease.key] == "different-owner-token"

    asyncio.run(scenario())



def test_ack_consumer_lease_release_confirms_commit_after_lost_response():
    async def scenario():
        redis = FakeRedis()
        lease = make_lease(redis)
        await lease.acquire()
        redis.fail_release_after_commit = True

        assert await lease.release() is True
        assert lease._acquired is False
        assert lease.key not in redis.values

    asyncio.run(scenario())


def test_ack_consumer_lease_release_does_not_claim_success_before_commit():
    async def scenario():
        redis = FakeRedis()
        lease = make_lease(redis)
        await lease.acquire()
        redis.fail_release_before_commit = True

        assert await lease.release() is False
        assert lease._acquired is False
        assert redis.values[lease.key] == lease._token

    asyncio.run(scenario())
