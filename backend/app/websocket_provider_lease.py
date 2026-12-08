"""Persistent Redis claim for the single upstream market-data provider owner.

The claim deliberately has no TTL. A paused or crashed process therefore cannot
silently lose ownership and allow a successor to open a second upstream socket.
The owner releases the claim only after its provider shutdown is confirmed.
A stale claim after process death is intentionally fail-closed and requires
operator reconciliation. Redis durability/failover guarantees remain a separate
production acceptance requirement; this is not a provider-native fencing token.
"""
from __future__ import annotations

import hashlib
import secrets
from typing import Any


_RENEW_SCRIPT = """
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return 1
end
return 0
"""
_RELEASE_SCRIPT = """
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
end
return 0
"""


class RedisProviderLeaseUnavailable(RuntimeError):
    """The provider lease is held by another replica or Redis is unavailable."""


class RedisProviderLeaseLost(RuntimeError):
    """This replica can no longer prove provider lease ownership."""


class RedisProviderOwnershipLease:
    """Token-checked async Redis lease; callers must fail closed on every loss."""

    def __init__(
        self,
        redis_client: Any,
        *,
        owner_name: str = "production-upstream-provider",
        heartbeat_interval_ms: int = 45_000,
    ) -> None:
        if redis_client is None:
            raise ValueError("redis_client is required.")
        if not isinstance(owner_name, str) or not owner_name.strip():
            raise ValueError("owner_name must be a non-empty string.")
        if type(heartbeat_interval_ms) is not int or not 5_000 <= heartbeat_interval_ms <= 120_000:
            raise ValueError("heartbeat_interval_ms must be between 5000 and 120000.")
        digest = hashlib.sha256(owner_name.encode("utf-8")).hexdigest()
        self.key = f"dezzta:{{guard-ws}}:provider-owner:{digest}"
        self.redis = redis_client
        # This value controls how often ownership is revalidated; it is NOT a
        # lock expiry. The Redis claim itself is intentionally non-expiring.
        self.heartbeat_interval_ms = heartbeat_interval_ms
        self._token = secrets.token_urlsafe(32)
        self._acquired = False
        self._claimed = False
        self._lost = False

    def mark_lost(self) -> None:
        """Invalidate local ownership after an unconfirmed Redis operation."""
        self._lost = True
        self._acquired = False

    @property
    def acquired(self) -> bool:
        return self._acquired and not self._lost

    @property
    def lost(self) -> bool:
        return self._lost

    async def acquire(self) -> bool:
        if self._lost:
            raise RedisProviderLeaseLost("Provider ownership was previously lost.")
        if self._claimed:
            if self._acquired:
                return await self.renew()
            raise RedisProviderLeaseLost("Provider ownership claim is no longer locally valid.")
        try:
            # No PX/EX: a process pause or crash must not expire ownership and
            # authorize a successor while the old upstream socket may survive.
            result = await self.redis.set(
                self.key, self._token, nx=True,
            )
        except Exception as exc:
            raise RedisProviderLeaseUnavailable(
                "Provider ownership could not be checked in Redis."
            ) from exc
        if not result:
            return False
        self._claimed = True
        self._acquired = True
        return True

    async def renew(self) -> bool:
        if not self.acquired:
            return False
        try:
            result = int(await self.redis.eval(
                _RENEW_SCRIPT, 1, self.key, self._token,
            ) or 0)
        except Exception as exc:
            # A timeout leaves the Redis result ambiguous: the renewal may have
            # committed, but this process cannot prove that it still owns the
            # upstream session. Invalidate local ownership immediately so every
            # caller fails closed and reconciles provider shutdown.
            self.mark_lost()
            raise RedisProviderLeaseUnavailable(
                "Provider ownership renewal could not be confirmed; local ownership was invalidated."
            ) from exc
        if result != 1:
            self._lost = True
            self._acquired = False
            return False
        return True

    async def release(self) -> bool:
        # A lost heartbeat invalidates permission to run the provider, but the
        # persistent claim may still be ours. After provider.stop() is confirmed,
        # allow a token-checked release to clear that claim.
        if not self._claimed:
            return not self._lost
        try:
            result = int(await self.redis.eval(
                _RELEASE_SCRIPT, 1, self.key, self._token,
            ) or 0)
        except Exception as exc:
            self._lost = True
            self._acquired = False
            raise RedisProviderLeaseUnavailable(
                "Provider ownership release could not be confirmed."
            ) from exc
        self._acquired = False
        if result != 1:
            self._lost = True
            return False
        self._claimed = False
        return True
