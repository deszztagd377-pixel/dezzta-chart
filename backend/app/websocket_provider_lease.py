"""Async Redis lease for the single upstream market-data provider owner.

This lease prevents normal concurrent replicas from starting duplicate provider
sessions. It is not an upstream fencing token: a paused process may retain an
already-open socket after its TTL expires. Production acceptance must therefore
also prove provider stop/connection fencing before claiming strict exclusivity.
"""
from __future__ import annotations

import hashlib
import secrets
from typing import Any


_RENEW_SCRIPT = """
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('PEXPIRE', KEYS[1], ARGV[2])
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
        ttl_ms: int = 45_000,
    ) -> None:
        if redis_client is None:
            raise ValueError("redis_client is required.")
        if not isinstance(owner_name, str) or not owner_name.strip():
            raise ValueError("owner_name must be a non-empty string.")
        if type(ttl_ms) is not int or not 5_000 <= ttl_ms <= 120_000:
            raise ValueError("ttl_ms must be between 5000 and 120000.")
        digest = hashlib.sha256(owner_name.encode("utf-8")).hexdigest()
        self.key = f"dezzta:websocket:provider-owner:{digest}"
        self.redis = redis_client
        self.ttl_ms = ttl_ms
        self._token = secrets.token_urlsafe(32)
        self._acquired = False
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
        if self._acquired:
            return await self.renew()
        try:
            result = await self.redis.set(
                self.key, self._token, nx=True, px=self.ttl_ms,
            )
        except Exception as exc:
            raise RedisProviderLeaseUnavailable(
                "Provider ownership could not be checked in Redis."
            ) from exc
        if not result:
            return False
        self._acquired = True
        return True

    async def renew(self) -> bool:
        if not self.acquired:
            return False
        try:
            result = int(await self.redis.eval(
                _RENEW_SCRIPT, 1, self.key, self._token, self.ttl_ms,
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
        if not self._acquired:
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
        return True
