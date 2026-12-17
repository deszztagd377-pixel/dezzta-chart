from __future__ import annotations

import asyncio
import os

import pytest
import redis

from app.shared_guard import RedisSharedGuard
from app.ohlcv_redis_ack_lease import RedisOhlcvAckConsumerLease
from app.websocket_provider_lease import RedisProviderOwnershipLease


@pytest.fixture
def tls_test_material():
    url = os.environ.get("REDIS_TLS_TEST_URL", "")
    ca_path = os.environ.get("REDIS_TLS_TEST_CA", "")
    wrong_ca_path = os.environ.get("REDIS_TLS_TEST_WRONG_CA", "")
    if not url or not ca_path or not wrong_ca_path:
        if os.environ.get("CI", "").lower() == "true":
            pytest.fail("The required isolated Redis TLS CI fixture is not configured.")
        pytest.skip("The isolated Redis TLS CI fixture is not configured outside CI.")
    return url, ca_path, wrong_ca_path


def test_real_redis_tls_ca_hostname_acl_and_shared_guard_operations(tls_test_material):
    """Exercise a real TLS-only Redis listener, including negative certificate cases."""
    url, ca_path, wrong_ca_path = tls_test_material

    async def exercise_valid_connection():
        guard = RedisSharedGuard(url, redis_tls_ca_certs=ca_path)
        try:
            await guard.start()

            # Exercise the exact Redis hash permissions required by the
            # shared Server Master state: HSETNX, HMGET, HINCRBY and HSET.
            control_key = guard.WEBSOCKET_SERVER_CONTROL_KEY
            await guard._redis.delete(control_key)
            await guard.ensure_websocket_server_state(default_enabled=False)
            initial_control = await guard.get_websocket_server_state()
            assert initial_control["enabled"] is False
            assert initial_control["revision"] == 0
            updated_control = await guard.set_websocket_server_enabled(True)
            assert updated_control["enabled"] is True
            assert updated_control["revision"] == 1
            await guard._redis.delete(control_key)

            # The production upstream-owner claim must fit the exact Redis ACL
            # namespace, remain non-expiring, and serialize two independent owners.
            provider_owner = RedisProviderOwnershipLease(
                guard.redis_client,
                owner_name="redis-tls-ci-provider-owner",
            )
            competing_owner = RedisProviderOwnershipLease(
                guard.redis_client,
                owner_name="redis-tls-ci-provider-owner",
            )
            assert provider_owner.key.startswith("dezzta:{guard-ws}:provider-owner:")
            assert await provider_owner.acquire() is True
            assert await guard.redis_client.ttl(provider_owner.key) == -1
            assert await competing_owner.acquire() is False
            assert await provider_owner.renew() is True
            assert await provider_owner.release() is True
            assert await competing_owner.acquire() is True
            assert await competing_owner.release() is True

            # The production ACK lease shares the authenticated Redis client
            # but uses a separate, narrowly scoped key namespace. Exercise the
            # real ACL against SET NX PX, EVAL, PEXPIRE and DEL over TLS.
            ack_lease = RedisOhlcvAckConsumerLease(
                guard._redis,
                account_subject="redis-tls-ci-account",
                consumer_id="redis-tls-ci-installation",
                series_key="a" * 64,
                ttl_ms=3_000,
            )
            await ack_lease.acquire()
            ack_lease.set_fencing_token(1)
            await ack_lease.assert_owned()
            assert await ack_lease.renew() is True
            assert await ack_lease.release() is True

            allowed, retry_after = await guard.allow_http("redis-tls-ci-client")
            assert (allowed, retry_after) == (True, 0)

            ticket = await guard.issue_websocket_ticket("redis-tls-ci-account")
            assert await guard.consume_websocket_ticket(ticket) == "redis-tls-ci-account"

            assert await guard.acquire_websocket(
                "redis-tls-ci-connection", "redis-tls-ci-account"
            )
            assert await guard.renew_websocket(
                "redis-tls-ci-connection", "redis-tls-ci-account"
            )
            await guard.release_websocket(
                "redis-tls-ci-connection", "redis-tls-ci-account"
            )
        finally:
            await guard.close()

    async def assert_tls_rejected(bad_url: str, ca_bundle: str):
        guard = RedisSharedGuard(bad_url, redis_tls_ca_certs=ca_bundle)
        try:
            with pytest.raises(redis.exceptions.ConnectionError):
                await guard.start()
        finally:
            await guard.close()

    async def run():
        await exercise_valid_connection()

        # The CA is trusted, but the certificate is valid only for DNS:localhost.
        wrong_hostname_url = url.replace("@localhost:", "@127.0.0.1:", 1)
        assert wrong_hostname_url != url
        await assert_tls_rejected(wrong_hostname_url, ca_path)

        # The hostname is correct, but the issuing CA is not trusted.
        await assert_tls_rejected(url, wrong_ca_path)

        # The fixture has no plaintext Redis listener; no protocol downgrade is allowed.
        plaintext_url = url.replace("rediss://", "redis://", 1)
        await assert_tls_rejected(plaintext_url, "")

    asyncio.run(run())
