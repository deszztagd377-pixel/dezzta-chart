"""Redis-backed cross-instance HTTP and WebSocket security guards.

All shared counters and connection leases are updated through atomic Lua
scripts. Redis errors propagate to the FastAPI boundary, which fails closed.
"""
from __future__ import annotations

import hashlib
import json
import secrets
import time
from pathlib import Path

from app.websocket_tickets import WEBSOCKET_TICKET_PURPOSE, WEBSOCKET_TICKET_TTL_SECONDS
from app.ohlcv_ticket_identity import normalize_ohlcv_ticket_identity
from typing import Any

HTTP_LIMIT_SCRIPT = """
-- dezzta:http-limit:v1
local client_count = redis.call('INCR', KEYS[1])
if client_count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[3]) end
local client_ttl = redis.call('TTL', KEYS[1])
if client_count > tonumber(ARGV[1]) then
  return {0, math.max(client_ttl, 1)}
end
local global_count = redis.call('INCR', KEYS[2])
if global_count == 1 then redis.call('EXPIRE', KEYS[2], ARGV[3]) end
local global_ttl = redis.call('TTL', KEYS[2])
if global_count > tonumber(ARGV[2]) then
  return {0, math.max(global_ttl, 1)}
end
return {1, 0}
"""

WEBSOCKET_LEASE_SCRIPT = """
-- dezzta:websocket-lease:v2
-- Enable effects replication before TIME or any writes. Redis 7+ uses
-- effects replication by default; this call remains compatible with older
-- Redis versions that support script effects replication.
redis.replicate_commands()
local redis_time = redis.call('TIME')
local now_ms = tonumber(redis_time[1]) * 1000 + math.floor(tonumber(redis_time[2]) / 1000)
local expires_ms = now_ms + tonumber(ARGV[1])
local global_limit = tonumber(ARGV[2])
local account_limit = tonumber(ARGV[3])
local connection_id = ARGV[4]
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now_ms)
local global_existing = redis.call('ZSCORE', KEYS[1], connection_id)
if not global_existing and redis.call('ZCARD', KEYS[1]) >= global_limit then
  return 0
end
if KEYS[2] ~= 'dezzta:{guard-ws}:no-account' then
  redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now_ms)
  local account_existing = redis.call('ZSCORE', KEYS[2], connection_id)
  if not account_existing and redis.call('ZCARD', KEYS[2]) >= account_limit then
    return 0
  end
  redis.call('ZADD', KEYS[2], expires_ms, connection_id)
  redis.call('PEXPIRE', KEYS[2], tonumber(ARGV[1]) * 2)
end
redis.call('ZADD', KEYS[1], expires_ms, connection_id)
redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[1]) * 2)
return 1
"""

WEBSOCKET_RENEW_SCRIPT = """
-- dezzta:websocket-renew:v2
redis.replicate_commands()
local redis_time = redis.call('TIME')
local now_ms = tonumber(redis_time[1]) * 1000 + math.floor(tonumber(redis_time[2]) / 1000)
local expires_ms = now_ms + tonumber(ARGV[1])
local connection_id = ARGV[2]

redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now_ms)
if not redis.call('ZSCORE', KEYS[1], connection_id) then
  return 0
end

if KEYS[2] ~= 'dezzta:{guard-ws}:no-account' then
  redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now_ms)
  if not redis.call('ZSCORE', KEYS[2], connection_id) then
    return 0
  end
  redis.call('ZADD', KEYS[2], expires_ms, connection_id)
  redis.call('PEXPIRE', KEYS[2], tonumber(ARGV[1]) * 2)
end

redis.call('ZADD', KEYS[1], expires_ms, connection_id)
redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[1]) * 2)
return 1
"""
WEBSOCKET_RELEASE_SCRIPT = """
-- dezzta:websocket-release:v1
redis.call('ZREM', KEYS[1], ARGV[1])
if KEYS[2] ~= 'dezzta:{guard-ws}:no-account' then
  redis.call('ZREM', KEYS[2], ARGV[1])
end
return 1
"""

WEBSOCKET_SERVER_SET_SCRIPT = """
-- dezzta:websocket-server-control:set:v1
local revision = redis.call('HINCRBY', KEYS[1], 'revision', 1)
redis.call('HSET', KEYS[1],
  'enabled', ARGV[1],
  'updated_at_ms', ARGV[2])
return revision
"""

WEBSOCKET_TICKET_CONSUME_SCRIPT = """
-- dezzta:websocket-ticket-consume:v1
local ticket = redis.call('GET', KEYS[1])
if not ticket then return false end
redis.call('DEL', KEYS[1])
return ticket
"""


class RedisSharedGuard:
    """Atomic HTTP fixed-window limits and leased WebSocket connection caps."""

    WEBSOCKET_SERVER_CONTROL_KEY = "dezzta:{guard-ws}:server-control"
    GLOBAL_WEBSOCKET_KEY = "dezzta:{guard-ws}:global"
    NO_ACCOUNT_KEY = "dezzta:{guard-ws}:no-account"

    def __init__(
        self,
        redis_url: str,
        *,
        http_per_client_per_minute: int = 120,
        http_global_per_minute: int = 6000,
        websocket_global_limit: int = 10,
        websocket_per_account_limit: int = 1,
        websocket_lease_seconds: int = 45,
        redis_tls_ca_certs: str = "",
        redis_client: Any | None = None,
    ) -> None:
        if not redis_url and redis_client is None:
            raise ValueError("A Redis URL or injected Redis client is required.")
        if redis_tls_ca_certs and (
            not isinstance(redis_tls_ca_certs, str)
            or not Path(redis_tls_ca_certs).is_absolute()
        ):
            raise ValueError("redis_tls_ca_certs must be an absolute CA bundle path.")
        if redis_tls_ca_certs and redis_url and not redis_url.lower().startswith("rediss://"):
            raise ValueError("A custom Redis CA bundle requires a rediss:// URL.")
        limits = (
            http_per_client_per_minute,
            http_global_per_minute,
            websocket_global_limit,
            websocket_per_account_limit,
            websocket_lease_seconds,
        )
        if any(
            not isinstance(value, int) or isinstance(value, bool) or value < 1
            for value in limits
        ):
            raise ValueError("Shared guard limits must all be positive integers.")

        if websocket_global_limit > 10:
            raise ValueError("WebSocket global connection limit must not exceed the 10-user project cap.")
        if websocket_per_account_limit > 1:
            raise ValueError("WebSocket per-account connection limit must not exceed 1.")

        self.http_per_client_per_minute = http_per_client_per_minute
        self.http_global_per_minute = http_global_per_minute
        self.websocket_global_limit = websocket_global_limit
        self.websocket_per_account_limit = websocket_per_account_limit
        self.websocket_lease_seconds = websocket_lease_seconds

        if redis_client is None:
            from redis.asyncio import Redis

            redis_options = {
                "decode_responses": True,
                "socket_connect_timeout": 2,
                "socket_timeout": 2,
                "health_check_interval": 30,
                "max_connections": 100,
            }
            if redis_url.lower().startswith("rediss://"):
                # redis-py 5.x defaults hostname verification off for
                # backwards compatibility. Require both CA-chain and host
                # identity validation for production TLS connections.
                redis_options.update(
                    ssl_cert_reqs="required",
                    ssl_check_hostname=True,
                )
                if redis_tls_ca_certs:
                    redis_options["ssl_ca_certs"] = redis_tls_ca_certs
            redis_client = Redis.from_url(redis_url, **redis_options)
        self._redis = redis_client

    async def start(self) -> None:
        """Verify Redis before the application starts serving requests."""
        if not await self._redis.ping():
            raise ConnectionError("Shared security store health check failed.")

    async def close(self) -> None:
        close = getattr(self._redis, "aclose", None) or getattr(self._redis, "close", None)
        if close is not None:
            result = close()
            if hasattr(result, "__await__"):
                await result

    async def ensure_websocket_server_state(self, *, default_enabled: bool = False) -> None:
        """Initialize shared gateway state without overwriting an owner change."""
        if not isinstance(default_enabled, bool):
            raise ValueError("WebSocket server default state must be a boolean.")
        await self._redis.hsetnx(
            self.WEBSOCKET_SERVER_CONTROL_KEY, "enabled", "1" if default_enabled else "0"
        )
        await self._redis.hsetnx(self.WEBSOCKET_SERVER_CONTROL_KEY, "revision", "0")
        await self._redis.hsetnx(
            self.WEBSOCKET_SERVER_CONTROL_KEY, "updated_at_ms", str(int(time.time() * 1000))
        )
        # Validate the complete record before the app begins accepting traffic.
        await self.get_websocket_server_state()

    async def get_websocket_server_state(self) -> dict[str, object]:
        values = await self._redis.hmget(
            self.WEBSOCKET_SERVER_CONTROL_KEY, "enabled", "revision", "updated_at_ms"
        )
        enabled, revision, updated_at_ms = values
        if enabled not in ("0", "1") or revision is None or updated_at_ms is None:
            raise RuntimeError("Shared WebSocket server control state is unavailable or malformed.")
        try:
            parsed_revision = int(revision)
            parsed_updated_at_ms = int(updated_at_ms)
        except (TypeError, ValueError) as exc:
            raise RuntimeError("Shared WebSocket server control revision is malformed.") from exc
        if parsed_revision < 0 or parsed_updated_at_ms < 0:
            raise RuntimeError("Shared WebSocket server control metadata is invalid.")
        return {
            "enabled": enabled == "1",
            "revision": parsed_revision,
            "updatedAtMs": parsed_updated_at_ms,
            "scope": "shared",
        }

    async def set_websocket_server_enabled(self, enabled: bool) -> dict[str, object]:
        if not isinstance(enabled, bool):
            raise ValueError("WebSocket server enabled state must be a boolean.")
        await self._redis.eval(
            WEBSOCKET_SERVER_SET_SCRIPT,
            1,
            self.WEBSOCKET_SERVER_CONTROL_KEY,
            "1" if enabled else "0",
            int(time.time() * 1000),
        )
        # Another owner action may legitimately supersede this write before
        # the read. Return the authoritative latest state rather than treating
        # that valid last-writer-wins outcome as a storage error.
        return await self.get_websocket_server_state()

    @staticmethod
    def _digest(value: str) -> str:
        return hashlib.sha256(value.encode("utf-8")).hexdigest()

    async def allow_http(
        self,
        client_identity: str,
        *,
        now: float | None = None,
    ) -> tuple[bool, int]:
        """Return (allowed, retry_after_seconds) for the shared minute window."""
        window = int((time.time() if now is None else now) // 60)
        client_digest = self._digest(client_identity or "unknown")
        result = await self._redis.eval(
            HTTP_LIMIT_SCRIPT,
            2,
            f"dezzta:{{guard-http}}:client:{client_digest}:{window}",
            f"dezzta:{{guard-http}}:global:{window}",
            self.http_per_client_per_minute,
            self.http_global_per_minute,
            65,
        )
        allowed = bool(int(result[0]))
        retry_after = max(1, int(result[1])) if not allowed else 0
        return allowed, retry_after

    def _account_key(self, account_subject: str) -> str:
        digest = self._digest(account_subject)
        return f"dezzta:{{guard-ws}}:account:{digest}"

    async def issue_websocket_ticket(self, account_subject: str, *, origin: str | None = None, series_identity: dict[str, object] | None = None) -> str:
        if not isinstance(account_subject, str) or not account_subject.strip() or len(account_subject) > 128:
            raise ValueError("A verified account subject is required.")
        normalized_identity = normalize_ohlcv_ticket_identity(series_identity) if series_identity is not None else None
        for _ in range(3):
            ticket = secrets.token_urlsafe(32)
            key = f"dezzta:{{guard-ws}}:ticket:{self._digest(ticket)}"
            ticket_payload: dict[str, object] = {"subject": account_subject, "purpose": WEBSOCKET_TICKET_PURPOSE, "origin": origin}
            if normalized_identity is not None:
                ticket_payload["seriesIdentity"] = normalized_identity
            value = json.dumps(ticket_payload, separators=(",", ":"), sort_keys=True)
            if await self._redis.set(key, value, ex=WEBSOCKET_TICKET_TTL_SECONDS, nx=True):
                return ticket
        raise RuntimeError("A unique WebSocket ticket could not be created.")

    async def consume_websocket_ticket(self, ticket: str, *, purpose: str = WEBSOCKET_TICKET_PURPOSE, origin: str | None = None, expected_series_identity: dict[str, object] | None = None) -> str | None:
        if not isinstance(ticket, str) or not 40 <= len(ticket) <= 128 or not ticket.isascii():
            return None
        key = f"dezzta:{{guard-ws}}:ticket:{self._digest(ticket)}"
        raw = await self._redis.eval(WEBSOCKET_TICKET_CONSUME_SCRIPT, 1, key)
        if not isinstance(raw, str) or not raw:
            return None
        try:
            payload = json.loads(raw)
        except (TypeError, ValueError):
            return None
        # A valid JSON document is not necessarily a ticket object. Treat
        # arrays, scalars and null as invalid credentials, not store outages.
        if not isinstance(payload, dict):
            return None
        subject = payload.get("subject")
        stored_purpose = payload.get("purpose")
        expected_identity = normalize_ohlcv_ticket_identity(expected_series_identity) if expected_series_identity is not None else None
        if (
            not isinstance(subject, str) or not subject.strip() or len(subject) > 128
            or stored_purpose != purpose or payload.get("origin") != origin
            or payload.get("seriesIdentity") != expected_identity
        ):
            return None
        return subject

    async def _write_websocket_lease(
        self,
        connection_id: str,
        account_subject: str | None,
    ) -> bool:
        account_key = (
            self._account_key(account_subject)
            if account_subject is not None
            else self.NO_ACCOUNT_KEY
        )
        result = await self._redis.eval(
            WEBSOCKET_LEASE_SCRIPT,
            2,
            self.GLOBAL_WEBSOCKET_KEY,
            account_key,
            self.websocket_lease_seconds * 1000,
            self.websocket_global_limit,
            self.websocket_per_account_limit,
            connection_id,
        )
        return bool(int(result))

    async def acquire_websocket(
        self,
        connection_id: str,
        account_subject: str | None = None,
    ) -> bool:
        return await self._write_websocket_lease(connection_id, account_subject)

    async def renew_websocket(self, connection_id: str, account_subject: str) -> bool:
        """Extend an existing lease; never recreate a lease that has expired."""
        result = await self._redis.eval(
            WEBSOCKET_RENEW_SCRIPT,
            2,
            self.GLOBAL_WEBSOCKET_KEY,
            self._account_key(account_subject),
            self.websocket_lease_seconds * 1000,
            connection_id,
        )
        return bool(int(result))

    async def release_websocket(
        self,
        connection_id: str,
        account_subject: str | None = None,
    ) -> None:
        account_key = (
            self._account_key(account_subject)
            if account_subject is not None
            else self.NO_ACCOUNT_KEY
        )
        await self._redis.eval(
            WEBSOCKET_RELEASE_SCRIPT,
            2,
            self.GLOBAL_WEBSOCKET_KEY,
            account_key,
            connection_id,
        )
