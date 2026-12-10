from __future__ import annotations

import asyncio
import os
from uuid import uuid4

import pytest

from app.websocket_pair_demand import (
    PairDemandIdentity,
    PairDemandLease,
    PairDemandUnavailable,
    RedisPairDemandRegistry,
)


class FakeRedis:
    def __init__(self):
        self.now_ms = 1_000_000
        self.members: dict[str, int] = {}
        self.fail = False
        self.invalid_result = False

    async def eval(self, script, numkeys, key, *args):
        assert numkeys == 1
        assert key == "dezzta:{guard-ws}:pair-demand:v1"
        if self.fail:
            raise OSError("redis unavailable")
        if self.invalid_result:
            return True
        if "pair-demand:acquire:v1" in script:
            member, _digest, ttl_ms = args
            self._purge()
            self.members[member] = self.now_ms + int(ttl_ms)
            return self._distinct_pairs()
        if "pair-demand:renew:v1" in script:
            member, ttl_ms = args
            self._purge()
            if member not in self.members:
                return 0
            self.members[member] = self.now_ms + int(ttl_ms)
            return 1
        if "pair-demand:release:v1" in script:
            return 1 if self.members.pop(args[0], None) is not None else 0
        if "pair-demand:count:v1" in script:
            self._purge()
            return self._distinct_pairs()
        raise AssertionError("unexpected Redis script")

    def _purge(self):
        self.members = {
            member: expiry for member, expiry in self.members.items()
            if expiry > self.now_ms
        }

    def _distinct_pairs(self):
        return len({member.split("|", 1)[1] for member in self.members})


def identity(pair="BTC-USDT"):
    return PairDemandIdentity("okx", "spot", "spot", pair)


def test_two_consumers_share_one_active_pair_and_release_independently():
    async def run():
        redis = FakeRedis()
        registry = RedisPairDemandRegistry(redis)
        first = await registry.acquire(identity())
        second = await registry.acquire(identity())
        assert await registry.active_pair_count() == 1
        assert await registry.release(first) is True
        assert await registry.active_pair_count() == 1
        assert await registry.release(second) is True
        assert await registry.active_pair_count() == 0
    asyncio.run(run())


def test_distinct_pairs_are_counted_independently():
    async def run():
        redis = FakeRedis()
        registry = RedisPairDemandRegistry(redis)
        first = await registry.acquire(identity("BTC-USDT"))
        second = await registry.acquire(identity("ETH-USDT"))
        assert await registry.active_pair_count() == 2
        await registry.release(first)
        assert await registry.active_pair_count() == 1
        await registry.release(second)
        assert await registry.active_pair_count() == 0
    asyncio.run(run())


def test_timeframe_is_not_part_of_upstream_pair_identity():
    async def run():
        registry = RedisPairDemandRegistry(FakeRedis())
        first = await registry.acquire(identity())
        second = await registry.acquire(identity())
        assert first.pair_digest == second.pair_digest
        assert await registry.active_pair_count() == 1
    asyncio.run(run())


def test_expired_process_lease_is_removed_using_redis_time():
    async def run():
        redis = FakeRedis()
        registry = RedisPairDemandRegistry(redis, ttl_ms=15_000)
        lease = await registry.acquire(identity())
        assert await registry.active_pair_count() == 1
        redis.now_ms += 15_001
        assert await registry.active_pair_count() == 0
        assert await registry.renew(lease) is False
    asyncio.run(run())


def test_renewal_extends_only_an_existing_lease():
    async def run():
        redis = FakeRedis()
        registry = RedisPairDemandRegistry(redis)
        lease = await registry.acquire(identity())
        redis.now_ms += 30_000
        assert await registry.renew(lease) is True
        redis.now_ms += 30_000
        assert await registry.active_pair_count() == 1
        assert await registry.release(lease) is True
    asyncio.run(run())


def test_redis_failure_is_never_reported_as_zero_demand_or_success():
    async def run():
        redis = FakeRedis()
        registry = RedisPairDemandRegistry(redis)
        redis.fail = True
        with pytest.raises(PairDemandUnavailable):
            await registry.active_pair_count()
        with pytest.raises(PairDemandUnavailable):
            await registry.acquire(identity())
    asyncio.run(run())


def test_invalid_redis_results_fail_closed():
    async def run():
        redis = FakeRedis()
        registry = RedisPairDemandRegistry(redis)
        redis.invalid_result = True
        with pytest.raises(PairDemandUnavailable):
            await registry.acquire(identity())
        lease = PairDemandLease("0" * 32, "0" * 64, "0" * 32 + "|" + "0" * 64)
        with pytest.raises(PairDemandUnavailable):
            await registry.renew(lease)
        with pytest.raises(PairDemandUnavailable):
            await registry.release(lease)
    asyncio.run(run())


def test_invalid_identity_ttl_key_and_lease_are_rejected():
    with pytest.raises(ValueError):
        PairDemandIdentity("okx", " spot", "spot", "BTC-USDT")
    with pytest.raises(ValueError):
        RedisPairDemandRegistry(FakeRedis(), ttl_ms=1_000)
    with pytest.raises(ValueError):
        RedisPairDemandRegistry(FakeRedis(), key="unscoped-key")

    async def run():
        registry = RedisPairDemandRegistry(FakeRedis())
        with pytest.raises(ValueError):
            await registry.renew("forged")
        with pytest.raises(ValueError):
            await registry.release("forged")
    asyncio.run(run())


@pytest.mark.skipif(
    not os.environ.get("REDIS_TEST_URL"),
    reason="REDIS_TEST_URL is not configured",
)
def test_redis_pair_demand_registry_real_redis_integration():
    """Exercise the Lua lease transitions against the CI Redis service."""
    import redis.asyncio as redis_async

    async def run():
        client = redis_async.from_url(
            os.environ["REDIS_TEST_URL"],
            decode_responses=True,
        )
        key = f"dezzta:{{guard-ws}}:pair-demand:integration:{uuid4().hex}"
        try:
            await client.ping()
            registry = RedisPairDemandRegistry(client, ttl_ms=15_000, key=key)
            first = await registry.acquire(identity("BTC-USDT"))
            second = await registry.acquire(identity("BTC-USDT"))
            third = await registry.acquire(identity("ETH-USDT"))
            assert await registry.active_pair_count() == 2
            assert await registry.release(first) is True
            assert await registry.active_pair_count() == 2
            assert await registry.renew(second) is True
            assert await registry.release(second) is True
            assert await registry.active_pair_count() == 1
            assert await registry.release(third) is True
            assert await registry.active_pair_count() == 0
        finally:
            await client.delete(key)
            await client.aclose()

    asyncio.run(run())
