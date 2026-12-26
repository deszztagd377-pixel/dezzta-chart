"""Redis-backed exclusive lease for one authenticated OHLCV ACK consumer.

The lease key is scoped to the verified account, stable installation ID and
canonical series digest. A durable fencing token is allocated separately by
SQLite so a Redis restart cannot reset the token sequence.
"""
from __future__ import annotations

import hashlib
import secrets
from typing import Any


_CHECK_SCRIPT = """
local value = redis.call('GET', KEYS[1])
if value == ARGV[1] then return 1 end
return 0
"""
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


class OhlcvAckConsumerLeaseError(RuntimeError):
    """Base class for ACK consumer lease failures."""


class OhlcvAckConsumerLeaseUnavailable(OhlcvAckConsumerLeaseError):
    """The consumer lease is already held or Redis is unavailable."""


class OhlcvAckConsumerLeaseLost(OhlcvAckConsumerLeaseError):
    """This socket no longer owns its ACK consumer lease."""


class RedisOhlcvAckConsumerLease:
    """A short-lived, token-checked lease for a single account/device/series."""

    def __init__(
        self,
        redis_client: Any,
        *,
        account_subject: str,
        consumer_id: str,
        series_key: str,
        fencing_token: int | None = None,
        ttl_ms: int = 45_000,
    ) -> None:
        if redis_client is None:
            raise ValueError("redis_client is required.")
        if fencing_token is not None and (type(fencing_token) is not int or fencing_token < 1):
            raise ValueError("fencing_token must be a positive integer when supplied.")
        if type(ttl_ms) is not int or not 3_000 <= ttl_ms <= 120_000:
            raise ValueError("ttl_ms must be between 3000 and 120000.")
        identity = "\0".join((account_subject, consumer_id, series_key))
        digest = hashlib.sha256(identity.encode("utf-8")).hexdigest()
        # One Redis Cluster hash slot; no raw account/device identifiers in keys.
        self.key = f"dezzta:{{ohlcv-ack-{digest}}}:lease"
        self.redis = redis_client
        self.fencing_token = fencing_token
        self.ttl_ms = ttl_ms
        self._token = secrets.token_urlsafe(32)
        self._acquired = False

    async def acquire(self) -> None:
        if self._acquired:
            await self.assert_owned()
            return
        try:
            acquired = await self.redis.set(
                self.key, self._token, nx=True, px=self.ttl_ms,
            )
        except Exception as exc:
            # SET NX may have committed before its response was lost. Confirm
            # only this instance's unpredictable token; never infer ownership
            # from a non-empty key or a successful connection alone.
            try:
                observed = await self.redis.get(self.key)
            except Exception as verify_exc:
                raise OhlcvAckConsumerLeaseUnavailable(
                    "ACK consumer lease acquisition could not be confirmed after an ambiguous Redis SET."
                ) from verify_exc
            if observed == self._token or observed == self._token.encode("utf-8"):
                self._acquired = True
                return
            raise OhlcvAckConsumerLeaseUnavailable(
                "ACK consumer lease could not be acquired."
            ) from exc
        if not acquired:
            raise OhlcvAckConsumerLeaseUnavailable(
                "This installation already owns an ACK session for the exact series."
            )
        self._acquired = True

    def set_fencing_token(self, fencing_token: int) -> None:
        """Bind the durable SQLite fence only after this socket wins the Redis lease."""
        if not self._acquired:
            raise OhlcvAckConsumerLeaseLost("Cannot assign a fence before acquiring the ACK lease.")
        if type(fencing_token) is not int or fencing_token < 1:
            raise ValueError("fencing_token must be a positive integer.")
        self.fencing_token = fencing_token

    async def assert_owned(self) -> None:
        if not self._acquired:
            raise OhlcvAckConsumerLeaseLost("ACK consumer lease is not held.")
        try:
            valid = int(await self.redis.eval(
                _CHECK_SCRIPT, 1, self.key, self._token,
            ) or 0)
        except Exception as exc:
            # An ambiguous Redis read cannot preserve local ownership. The
            # WebSocket caller closes this session on this exception; invalidate
            # the token locally so no later path can reuse stale authority.
            self._acquired = False
            raise OhlcvAckConsumerLeaseUnavailable(
                "ACK consumer lease ownership is temporarily unverifiable."
            ) from exc
        if valid != 1:
            self._acquired = False
            raise OhlcvAckConsumerLeaseLost("ACK consumer lease ownership was lost.")

    async def renew(self) -> bool:
        if not self._acquired:
            return False
        try:
            renewed = int(await self.redis.eval(
                _RENEW_SCRIPT, 1, self.key, self._token, self.ttl_ms,
            ) or 0)
        except Exception:
            # Redis may have applied PEXPIRE while its response was lost. Since
            # ownership cannot be proven, fail closed and let the TTL expire.
            self._acquired = False
            return False
        if renewed != 1:
            self._acquired = False
            return False
        return True

    async def release(self) -> bool:
        if not self._acquired:
            return True
        try:
            released = int(await self.redis.eval(
                _RELEASE_SCRIPT, 1, self.key, self._token,
            ) or 0)
        except Exception:
            # A token-checked DEL may have committed before its response was
            # lost. Read back the key and accept release only when this token
            # is no longer present; never delete or claim a successor's lease.
            try:
                observed = await self.redis.get(self.key)
            except Exception:
                self._acquired = False
                return False
            self._acquired = False
            return not (observed == self._token or observed == self._token.encode("utf-8"))
        self._acquired = False
        return released == 1
