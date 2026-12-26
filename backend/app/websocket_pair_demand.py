"""Distributed, expiring demand leases for authenticated market-data pairs.

The registry is a control-plane primitive only: it does not open provider
connections. A live provider owner may use active_pair_count() as an input to
its lifecycle decision after per-instrument upstream routing is implemented.
All operations fail closed when Redis cannot confirm their result.
"""
from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from typing import Any
from uuid import uuid4


_HEX_64 = re.compile(r"^[0-9a-f]{64}$")
_ACQUIRE_SCRIPT = r"""
-- dezzta:pair-demand:acquire:v1
local t = redis.call('TIME')
local now_ms = (tonumber(t[1]) * 1000) + math.floor(tonumber(t[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now_ms)
local expires_ms = now_ms + tonumber(ARGV[3])
redis.call('ZADD', KEYS[1], expires_ms, ARGV[1])
redis.call('HSET', KEYS[2], ARGV[2], ARGV[4])
local entries = redis.call('ZRANGE', KEYS[1], 0, -1)
local seen = {}
local count = 0
for _, entry in ipairs(entries) do
    local separator = string.find(entry, '|', 1, true)
    if separator then
        local digest = string.sub(entry, separator + 1)
        if not seen[digest] then
            seen[digest] = true
            count = count + 1
        end
    end
end
return count
"""
_CONFIRM_ACQUIRE_SCRIPT = r"""
-- dezzta:pair-demand:confirm-acquire:v1
local score = redis.call('ZSCORE', KEYS[1], ARGV[1])
if not score then return 0 end
local t = redis.call('TIME')
local now_ms = (tonumber(t[1]) * 1000) + math.floor(tonumber(t[2]) / 1000)
if tonumber(score) <= now_ms then return 0 end
if redis.call('HGET', KEYS[2], ARGV[2]) == ARGV[3] then return 1 end
return 0
"""
_RENEW_SCRIPT = r"""
-- dezzta:pair-demand:renew:v1
local t = redis.call('TIME')
local now_ms = (tonumber(t[1]) * 1000) + math.floor(tonumber(t[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now_ms)
if not redis.call('ZSCORE', KEYS[1], ARGV[1]) then
    return 0
end
redis.call('ZADD', KEYS[1], now_ms + tonumber(ARGV[2]), ARGV[1])
return 1
"""
_RELEASE_SCRIPT = r"""
-- dezzta:pair-demand:release:v2
local removed = redis.call('ZREM', KEYS[1], ARGV[1])
if removed == 1 then
    local separator = string.find(ARGV[1], '|', 1, true)
    if separator then
        local digest = string.sub(ARGV[1], separator + 1)
        local entries = redis.call('ZRANGE', KEYS[1], 0, -1)
        local still_active = false
        for _, entry in ipairs(entries) do
            local split_at = string.find(entry, '|', 1, true)
            if split_at and string.sub(entry, split_at + 1) == digest then
                still_active = true
                break
            end
        end
        if not still_active then
            redis.call('HDEL', KEYS[2], digest)
        end
    end
end
return removed
"""
_CONFIRM_RELEASE_SCRIPT = r"""
-- dezzta:pair-demand:confirm-release:v1
if redis.call('ZSCORE', KEYS[1], ARGV[1]) then return 0 end
return 1
"""
_ACTIVE_IDENTITIES_SCRIPT = r"""
-- dezzta:pair-demand:active-identities:v1
local t = redis.call('TIME')
local now_ms = (tonumber(t[1]) * 1000) + math.floor(tonumber(t[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now_ms)
local entries = redis.call('ZRANGE', KEYS[1], 0, -1)
local seen = {}
local identities = {}
for _, entry in ipairs(entries) do
    local separator = string.find(entry, '|', 1, true)
    if separator then
        local digest = string.sub(entry, separator + 1)
        if not seen[digest] then
            seen[digest] = true
            local identity = redis.call('HGET', KEYS[2], digest)
            if identity then
                table.insert(identities, identity)
            end
        end
    end
end
local stale = redis.call('HKEYS', KEYS[2])
for _, digest in ipairs(stale) do
    if not seen[digest] then
        redis.call('HDEL', KEYS[2], digest)
    end
end
return identities
"""
_COUNT_SCRIPT = r"""
-- dezzta:pair-demand:count:v1
local t = redis.call('TIME')
local now_ms = (tonumber(t[1]) * 1000) + math.floor(tonumber(t[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now_ms)
local entries = redis.call('ZRANGE', KEYS[1], 0, -1)
local seen = {}
local count = 0
for _, entry in ipairs(entries) do
    local separator = string.find(entry, '|', 1, true)
    if separator then
        local digest = string.sub(entry, separator + 1)
        if not seen[digest] then
            seen[digest] = true
            count = count + 1
        end
    end
end
return count
"""


class PairDemandUnavailable(RuntimeError):
    """Redis could not confirm a pair-demand lease operation."""


@dataclass(frozen=True, slots=True)
class PairDemandIdentity:
    """Canonical upstream identity; timeframe is deliberately excluded."""

    provider: str
    venue: str
    dataset: str
    canonical_instrument_id: str

    def __post_init__(self) -> None:
        for name in ("provider", "venue", "dataset", "canonical_instrument_id"):
            value = getattr(self, name)
            if (
                not isinstance(value, str)
                or not value
                or value != value.strip()
                or len(value) > 128
                or not value.isascii()
                or any(ord(char) < 33 for char in value)
            ):
                raise ValueError(f"{name} must be a canonical non-empty ASCII string")


@dataclass(frozen=True, slots=True)
class PairDemandLease:
    """Opaque token for one authenticated consumer's pair demand."""

    lease_id: str
    pair_digest: str
    member: str


class RedisPairDemandRegistry:
    """Redis-backed expiring leases shared by all backend replicas.

    Multiple consumers of one pair count as one active pair. A dropped process
    is recovered by Redis-time expiry; explicit release is still required on
    normal disconnect. TTL is a failure-recovery bound, not a provider timeout.
    """

    def __init__(
        self,
        redis_client: Any,
        *,
        ttl_ms: int = 45_000,
        key: str = "dezzta:{guard-ws}:pair-demand:v1",
    ) -> None:
        if redis_client is None or not callable(getattr(redis_client, "eval", None)):
            raise ValueError("redis_client with async eval() is required")
        if type(ttl_ms) is not int or not 15_000 <= ttl_ms <= 120_000:
            raise ValueError("ttl_ms must be an integer between 15000 and 120000")
        if (
            not isinstance(key, str)
            or not key.startswith("dezzta:{guard-ws}:")
            or len(key) > 160
            or any(ord(char) < 33 for char in key)
        ):
            raise ValueError("key must use the dezzta guard-ws Redis hash tag")
        self._redis = redis_client
        if len(key) > 140:
            raise ValueError("key is too long for the companion identity key")
        self._ttl_ms = ttl_ms
        self.key = key
        self.identity_key = f"{key}:identities"

    @staticmethod
    def _digest(identity: PairDemandIdentity) -> str:
        if not isinstance(identity, PairDemandIdentity):
            raise TypeError("identity must be PairDemandIdentity")
        canonical = "\x1f".join((
            identity.provider,
            identity.venue,
            identity.dataset,
            identity.canonical_instrument_id,
        ))
        return hashlib.sha256(canonical.encode("ascii")).hexdigest()

    async def acquire(self, identity: PairDemandIdentity) -> PairDemandLease:
        digest = self._digest(identity)
        lease_id = uuid4().hex
        member = f"{lease_id}|{digest}"
        identity_json = json.dumps({
            "provider": identity.provider,
            "venue": identity.venue,
            "dataset": identity.dataset,
            "canonical_instrument_id": identity.canonical_instrument_id,
        }, separators=(",", ":"), sort_keys=True)
        try:
            result = await self._redis.eval(
                _ACQUIRE_SCRIPT, 2, self.key, self.identity_key,
                member, digest, self._ttl_ms, identity_json,
            )
        except Exception as exc:
            # The Lua acquisition can commit before its response is lost.
            # Confirm the exact random member, live Redis-time expiry, and
            # matching canonical identity before returning a usable lease.
            try:
                confirmed = await self._redis.eval(
                    _CONFIRM_ACQUIRE_SCRIPT, 2, self.key, self.identity_key,
                    member, digest, identity_json,
                )
            except Exception as verify_exc:
                raise PairDemandUnavailable(
                    "Pair demand acquisition could not be confirmed after an ambiguous Redis response"
                ) from verify_exc
            if type(confirmed) is int and confirmed == 1:
                return PairDemandLease(lease_id, digest, member)
            raise PairDemandUnavailable("Pair demand acquisition was not confirmed") from exc
        if type(result) is not int or result < 0:
            raise PairDemandUnavailable("Redis returned an invalid active pair count")
        return PairDemandLease(lease_id, digest, member)

    async def renew(self, lease: PairDemandLease) -> bool:
        self._validate_lease(lease)
        try:
            result = await self._redis.eval(
                _RENEW_SCRIPT, 1, self.key, lease.member, self._ttl_ms,
            )
        except Exception as exc:
            raise PairDemandUnavailable("Pair demand renewal was not confirmed") from exc
        if type(result) is not int or result not in (0, 1):
            raise PairDemandUnavailable("Redis returned an invalid renewal result")
        return result == 1

    async def release(self, lease: PairDemandLease) -> bool:
        self._validate_lease(lease)
        try:
            result = await self._redis.eval(
                _RELEASE_SCRIPT, 2, self.key, self.identity_key, lease.member,
            )
        except Exception as exc:
            # A release may commit in Redis while its response is lost. Confirm
            # that this unique member is absent before reporting success.
            try:
                confirmed = await self._redis.eval(
                    _CONFIRM_RELEASE_SCRIPT, 1, self.key, lease.member,
                )
            except Exception as verify_exc:
                raise PairDemandUnavailable(
                    "Pair demand release could not be confirmed after an ambiguous Redis response"
                ) from verify_exc
            if type(confirmed) is int and confirmed == 1:
                return True
            raise PairDemandUnavailable("Pair demand release was not confirmed") from exc
        if type(result) is not int or result not in (0, 1):
            raise PairDemandUnavailable("Redis returned an invalid release result")
        return result == 1

    async def active_pair_count(self) -> int:
        try:
            result = await self._redis.eval(_COUNT_SCRIPT, 1, self.key)
        except Exception as exc:
            raise PairDemandUnavailable("Active pair demand could not be confirmed") from exc
        if type(result) is not int or result < 0:
            raise PairDemandUnavailable("Redis returned an invalid active pair count")
        return result

    async def active_pair_identities(self) -> tuple[PairDemandIdentity, ...]:
        """Return unique currently leased pair identities for the source owner."""
        try:
            result = await self._redis.eval(
                _ACTIVE_IDENTITIES_SCRIPT, 2, self.key, self.identity_key,
            )
        except Exception as exc:
            raise PairDemandUnavailable("Active pair identities could not be confirmed") from exc
        if not isinstance(result, (list, tuple)):
            raise PairDemandUnavailable("Redis returned an invalid active identity collection")
        identities = []
        seen = set()
        try:
            for raw in result:
                if not isinstance(raw, str):
                    raise ValueError("identity payload must be text")
                value = json.loads(raw)
                if not isinstance(value, dict) or set(value) != {
                    "provider", "venue", "dataset", "canonical_instrument_id",
                }:
                    raise ValueError("identity payload has an invalid schema")
                identity = PairDemandIdentity(**value)
                digest = self._digest(identity)
                if digest not in seen:
                    seen.add(digest)
                    identities.append(identity)
        except (TypeError, ValueError, json.JSONDecodeError) as exc:
            raise PairDemandUnavailable("Redis returned an invalid active pair identity") from exc
        return tuple(sorted(identities, key=lambda item: (
            item.provider, item.venue, item.dataset, item.canonical_instrument_id,
        )))

    @staticmethod
    def _validate_lease(lease: PairDemandLease) -> None:
        if (
            not isinstance(lease, PairDemandLease)
            or not isinstance(lease.lease_id, str)
            or not re.fullmatch(r"[0-9a-f]{32}", lease.lease_id)
            or not isinstance(lease.pair_digest, str)
            or not _HEX_64.fullmatch(lease.pair_digest)
            or lease.member != f"{lease.lease_id}|{lease.pair_digest}"
        ):
            raise ValueError("Invalid pair-demand lease")

__all__ = (
    "PairDemandIdentity",
    "PairDemandLease",
    "PairDemandUnavailable",
    "RedisPairDemandRegistry",
)
