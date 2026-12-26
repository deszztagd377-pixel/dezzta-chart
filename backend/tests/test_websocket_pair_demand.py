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
        self.identities: dict[str, str] = {}
        self.fail = False
        self.fail_after_acquire = False
        self.fail_after_release = False
        self.fail_release_before_commit = False
        self.invalid_result = False

    async def eval(self, script, numkeys, *args):
        if self.fail:
            raise OSError("redis unavailable")
        if self.invalid_result:
            return True
        if "pair-demand:confirm-release:v1" in script:
            assert numkeys == 1
            key, member = args
            return int(member not in self.members)
        if "pair-demand:confirm-acquire:v1" in script:
            assert numkeys == 2
            key, identity_key, member, digest, identity_json = args
            self._purge()
            return int(
                member in self.members
                and self.members[member] > self.now_ms
                and self.identities.get(digest) == identity_json
            )
        if "pair-demand:acquire:v1" in script:
            assert numkeys == 2
            key, identity_key, member, digest, ttl_ms, identity_json = args
            assert key == "dezzta:{guard-ws}:pair-demand:v1"
            assert identity_key == key + ":identities"
            self._purge()
            self.members[member] = self.now_ms + int(ttl_ms)
            self.identities[digest] = identity_json
            if self.fail_after_acquire:
                self.fail_after_acquire = False
                raise OSError("acquire response lost after Redis commit")
            return self._distinct_pairs()
        if "pair-demand:renew:v1" in script:
            assert numkeys == 1
            key, member, ttl_ms = args
            assert key == "dezzta:{guard-ws}:pair-demand:v1"
            self._purge()
            if member not in self.members:
                return 0
            self.members[member] = self.now_ms + int(ttl_ms)
            return 1
        if "pair-demand:release:v2" in script:
            assert numkeys == 2
            key, identity_key, member = args
            assert identity_key == key + ":identities"
            if self.fail_release_before_commit:
                self.fail_release_before_commit = False
                raise OSError("release response lost before commit")
            removed = self.members.pop(member, None) is not None
            digest = member.split("|", 1)[1]
            if not any(item.split("|", 1)[1] == digest for item in self.members):
                self.identities.pop(digest, None)
            if self.fail_after_release:
                self.fail_after_release = False
                raise OSError("release response lost after commit")
            return 1 if removed else 0
        if "pair-demand:active-identities:v1" in script:
            assert numkeys == 2
            self._purge()
            active = {item.split("|", 1)[1] for item in self.members}
            self.identities = {k:v for k,v in self.identities.items() if k in active}
            return [self.identities[k] for k in sorted(active) if k in self.identities]
        if "pair-demand:count:v1" in script:
            assert numkeys == 1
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


def test_source_owner_can_read_unique_active_pair_identities_and_cleanup():
    async def run():
        redis = FakeRedis()
        registry = RedisPairDemandRegistry(redis)
        first_identity = identity("BTC-USDT")
        second_identity = identity("ETH-USDT")
        first = await registry.acquire(first_identity)
        second = await registry.acquire(first_identity)
        third = await registry.acquire(second_identity)
        assert await registry.active_pair_identities() == (first_identity, second_identity)
        await registry.release(first)
        assert await registry.active_pair_identities() == (first_identity, second_identity)
        await registry.release(second)
        assert await registry.active_pair_identities() == (second_identity,)
        await registry.release(third)
        assert await registry.active_pair_identities() == ()
    asyncio.run(run())


def test_expired_pair_identity_metadata_is_reaped():
    async def run():
        redis = FakeRedis()
        registry = RedisPairDemandRegistry(redis, ttl_ms=15_000)
        await registry.acquire(identity("BTC-USDT"))
        redis.now_ms += 15_001
        assert await registry.active_pair_identities() == ()
        assert redis.identities == {}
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



def test_pair_demand_acquire_confirms_committed_lease_after_lost_response():
    async def run():
        redis = FakeRedis()
        registry = RedisPairDemandRegistry(redis)
        redis.fail_after_acquire = True

        lease = await registry.acquire(identity("BTC-USDT"))

        assert lease.member in redis.members
        assert await registry.active_pair_count() == 1
        assert await registry.release(lease) is True
        assert await registry.active_pair_count() == 0

    asyncio.run(run())



def test_pair_demand_release_confirms_commit_after_lost_response():
    async def run():
        redis = FakeRedis()
        registry = RedisPairDemandRegistry(redis)
        lease = await registry.acquire(identity("BTC-USDT"))
        redis.fail_after_release = True

        assert await registry.release(lease) is True
        assert lease.member not in redis.members
        assert await registry.active_pair_count() == 0

    asyncio.run(run())


def test_pair_demand_release_does_not_report_success_before_commit():
    async def run():
        redis = FakeRedis()
        registry = RedisPairDemandRegistry(redis)
        lease = await registry.acquire(identity("BTC-USDT"))
        redis.fail_release_before_commit = True

        with pytest.raises(PairDemandUnavailable):
            await registry.release(lease)
        assert lease.member in redis.members
        assert await registry.active_pair_count() == 1

    asyncio.run(run())
