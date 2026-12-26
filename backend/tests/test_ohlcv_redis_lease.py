from __future__ import annotations

import multiprocessing
import os
import threading
import time
import uuid

import pytest

from app.ohlcv_redis_lease import (
    RedisOhlcvConsumerLease,
    RedisOhlcvConsumerLeaseLost,
    RedisOhlcvConsumerLeaseUnavailable,
)


class FakeRedisLeaseClient:
    """Small deterministic Redis substitute for lease lifecycle edge cases."""

    def __init__(self, *, block_renewal: bool = False) -> None:
        self.values: dict[str, str] = {}
        self.fail_set_after_commit = False
        self.fail_release_after_commit = False
        self.fail_release_before_commit = False
        self.renewal_started = threading.Event()
        self.allow_renewal = threading.Event()
        if not block_renewal:
            self.allow_renewal.set()

    def set(self, key: str, value: str, *, nx: bool = False, px: int | None = None):
        if nx and key in self.values:
            return None
        self.values[key] = value
        if self.fail_set_after_commit:
            self.fail_set_after_commit = False
            raise ConnectionError("SET response lost after commit")
        return True

    def get(self, key: str):
        return self.values.get(key)

    def eval(self, script: str, numkeys: int, key: str, token: str, *args):
        assert numkeys == 1
        if "PEXPIRE" in script:
            self.renewal_started.set()
            if not self.allow_renewal.wait(timeout=5):
                raise TimeoutError("fake Redis renewal was not released")
            current = self.values.get(key)
            if current == token:
                return 1
            return -1 if current is None else 0
        if "DEL" in script:
            if self.fail_release_before_commit:
                self.fail_release_before_commit = False
                raise ConnectionError("DEL failed before commit")
            if self.values.get(key) == token:
                del self.values[key]
                if self.fail_release_after_commit:
                    self.fail_release_after_commit = False
                    raise ConnectionError("DEL response lost after commit")
                return 1
            return 0
        current = self.values.get(key)
        if current == token:
            return 1
        return -1 if current is None else 0


def real_redis():
    url = os.environ.get("REDIS_TEST_URL")
    if not url:
        pytest.skip("REDIS_TEST_URL is not configured.")
    redis_module = pytest.importorskip("redis")
    client = redis_module.Redis.from_url(url, decode_responses=True)
    client.ping()
    return client


def _child_try_acquire(redis_url, group_name, queue):
    import redis
    client = redis.Redis.from_url(redis_url, decode_responses=True)
    lease = RedisOhlcvConsumerLease(client, group_name=group_name, ttl_ms=3000)
    try:
        lease.acquire()
        queue.put("acquired")
        time.sleep(0.2)
        lease.release()
    except RedisOhlcvConsumerLeaseUnavailable:
        queue.put("blocked")
    finally:
        client.close()


def test_reused_lease_object_restarts_heartbeat_after_release():
    redis = FakeRedisLeaseClient()
    lease = RedisOhlcvConsumerLease(
        redis, group_name="reuse-heartbeat", ttl_ms=3000, renewal_interval_ms=250,
    )

    lease.acquire()
    assert lease.release() is True
    assert lease.key not in redis.values

    lease.acquire()
    lease.start_heartbeat()
    assert lease._heartbeat_thread is not None
    assert lease._heartbeat_thread.is_alive()

    assert lease.release() is True
    assert lease.key not in redis.values


def test_release_fails_closed_when_heartbeat_is_stuck_and_does_not_resurrect_lease():
    redis = FakeRedisLeaseClient(block_renewal=True)
    lease = RedisOhlcvConsumerLease(
        redis, group_name="blocked-heartbeat", ttl_ms=3000, renewal_interval_ms=250,
    )
    lease.acquire()
    lease.start_heartbeat()
    assert redis.renewal_started.wait(timeout=2)

    # The heartbeat cannot finish within release's bounded join timeout.
    assert lease.release() is False
    assert lease.lost is True
    assert redis.values.get(lease.key) == lease._token

    redis.allow_renewal.set()
    thread = lease._heartbeat_thread
    assert thread is not None
    thread.join(timeout=2)
    assert not thread.is_alive()
    # The delayed renewal may finish, but it must not create or delete ownership
    # after release returned without proving heartbeat termination.
    assert redis.values.get(lease.key) == lease._token

    assert lease.release() is True
    assert lease.key not in redis.values


def test_two_processes_cannot_own_the_same_replica_group():
    redis_url = os.environ.get("REDIS_TEST_URL")
    if not redis_url:
        pytest.skip("REDIS_TEST_URL is not configured.")
    redis = pytest.importorskip("redis")
    probe = redis.Redis.from_url(redis_url, decode_responses=True)
    probe.ping()
    group = f"dezzta-test:{uuid.uuid4().hex}"
    lease = RedisOhlcvConsumerLease(probe, group_name=group, ttl_ms=3000)
    queue = multiprocessing.get_context("spawn").Queue()
    process = multiprocessing.get_context("spawn").Process(
        target=_child_try_acquire, args=(redis_url, group, queue),
    )
    try:
        lease.acquire()
        process.start()
        process.join(timeout=5)
        assert process.exitcode == 0
        assert queue.get(timeout=1) == "blocked"
    finally:
        if process.is_alive():
            process.terminate()
            process.join(timeout=2)
        lease.release()
        probe.close()


def test_independent_replica_groups_can_be_owned_simultaneously():
    redis = real_redis()
    suffix = uuid.uuid4().hex
    first = RedisOhlcvConsumerLease(redis, group_name=f"replica-a:{suffix}")
    second = RedisOhlcvConsumerLease(redis, group_name=f"replica-b:{suffix}")
    try:
        first.acquire()
        second.acquire()
        first.assert_owned()
        second.assert_owned()
    finally:
        first.release()
        second.release()
        redis.close()


def test_expired_owner_can_be_replaced_and_old_token_cannot_renew_or_release():
    redis = real_redis()
    group = f"generation:{uuid.uuid4().hex}"
    old = RedisOhlcvConsumerLease(redis, group_name=group, ttl_ms=3000)
    new = RedisOhlcvConsumerLease(redis, group_name=group, ttl_ms=3000)
    try:
        old.acquire()
        time.sleep(3.2)
        new.acquire()
        assert old.renew() is False
        assert old.release() is False
        new.assert_owned()
    finally:
        old.release()
        new.release()
        redis.close()


def test_lease_loss_is_reported_before_consumer_can_continue():
    redis = real_redis()
    group = f"loss:{uuid.uuid4().hex}"
    owner = RedisOhlcvConsumerLease(redis, group_name=group, ttl_ms=3000)
    replacement = RedisOhlcvConsumerLease(redis, group_name=group, ttl_ms=3000)
    try:
        owner.acquire()
        # Replace the token to model expiry/takeover while the former owner is paused.
        redis.set(owner.key, "successor-token", px=3000)
        with pytest.raises(RedisOhlcvConsumerLeaseLost):
            owner.assert_owned()
        replacement._token = "successor-token"
        replacement._acquired = True
        replacement.assert_owned()
    finally:
        owner.release()
        replacement.release()
        redis.close()


def test_snapshot_generation_scopes_lease_keys():
    redis = real_redis()
    suffix = uuid.uuid4().hex
    first = RedisOhlcvConsumerLease(redis, group_name=f"replica:source:generation-1:{suffix}")
    second = RedisOhlcvConsumerLease(redis, group_name=f"replica:source:generation-2:{suffix}")
    try:
        first.acquire()
        second.acquire()
        assert first.key != second.key
    finally:
        first.release()
        second.release()
        redis.close()



def test_ambiguous_lease_acquisition_confirms_exact_token():
    redis = FakeRedisLeaseClient()
    redis.fail_set_after_commit = True
    lease = RedisOhlcvConsumerLease(redis, group_name="ambiguous-set", ttl_ms=3000)

    lease.acquire()

    assert lease._acquired is True
    lease.assert_owned()
    assert lease.release() is True
    assert lease.key not in redis.values


def test_ambiguous_lease_acquisition_does_not_claim_successor_token():
    class CompetingOwnerRedis(FakeRedisLeaseClient):
        def set(self, key: str, value: str, *, nx: bool = False, px: int | None = None):
            self.values[key] = "successor-token"
            raise ConnectionError("ambiguous SET response")

    redis = CompetingOwnerRedis()
    lease = RedisOhlcvConsumerLease(redis, group_name="competing-set", ttl_ms=3000)

    with pytest.raises(RedisOhlcvConsumerLeaseUnavailable):
        lease.acquire()
    assert lease._acquired is False
    assert redis.values[lease.key] == "successor-token"



def test_ambiguous_replica_lease_release_confirms_committed_delete():
    redis = FakeRedisLeaseClient()
    lease = RedisOhlcvConsumerLease(redis, group_name="release-committed", ttl_ms=3000)
    lease.acquire()
    redis.fail_release_after_commit = True

    assert lease.release() is True
    assert lease._acquired is False
    assert lease.key not in redis.values


def test_ambiguous_replica_lease_release_keeps_unconfirmed_claim():
    redis = FakeRedisLeaseClient()
    lease = RedisOhlcvConsumerLease(redis, group_name="release-unconfirmed", ttl_ms=3000)
    lease.acquire()
    redis.fail_release_before_commit = True

    assert lease.release() is False
    assert lease._acquired is True
    assert redis.values[lease.key] == lease._token
