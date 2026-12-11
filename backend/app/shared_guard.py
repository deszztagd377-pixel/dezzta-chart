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
from app.biquote_ticket_identity import BIQUOTE_QUOTE_TICKET_PURPOSE, normalize_biquote_quote_ticket_identity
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
-- Use Redis server time so lease admission and expiry share one clock across
-- backend replicas; effects replication is enabled before TIME or mutations.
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

WEBSOCKET_SERVER_INSTANCE_HEARTBEAT_SCRIPT = """
-- dezzta:websocket-server-instance-heartbeat:v2
-- Both keys share the {guard-ws} Redis Cluster hash tag. Reject stale replica
-- heartbeats atomically so an old poll cannot overwrite a newer revision ACK.
redis.replicate_commands()
local desired_revision = redis.call('HGET', KEYS[1], 'revision')
local desired_enabled = redis.call('HGET', KEYS[1], 'enabled')
if not desired_revision or not desired_enabled or desired_revision ~= ARGV[2] then
  return -1
end
if ARGV[3] ~= '' then
  if ARGV[3] ~= ARGV[2] or ARGV[4] ~= '1' or desired_enabled ~= '0' then
    return -2
  end
elseif ARGV[4] == '1' then
  return -2
end
local redis_time = redis.call('TIME')
local now_ms = tonumber(redis_time[1]) * 1000 + math.floor(tonumber(redis_time[2]) / 1000)
local payload = cjson.encode({
  revision = ARGV[2],
  ack_revision = ARGV[3],
  provider_stopped = ARGV[4],
  last_seen_ms = tostring(now_ms)
})
redis.call('HSET', KEYS[2], ARGV[1], payload)
return now_ms
"""

WEBSOCKET_SERVER_CONTROL_SNAPSHOT_SCRIPT = """
-- dezzta:websocket-server-control-snapshot:v1
-- Read desired state and replica ACKs atomically to avoid mixed revisions.
local control = redis.call('HMGET', KEYS[1], 'enabled', 'revision', 'updated_at_ms')
local raw_instances = redis.call('HGETALL', KEYS[2])
local instances = {}
for index = 1, #raw_instances, 2 do
  instances[raw_instances[index]] = raw_instances[index + 1]
end
return cjson.encode({control = control, instances = instances})
"""

WEBSOCKET_SERVER_INSTANCE_REMOVE_SCRIPT = """
-- dezzta:websocket-server-instance-remove:v1
return redis.call('HDEL', KEYS[1], ARGV[1])
"""

WEBSOCKET_TICKET_CONSUME_SCRIPT = """
-- dezzta:websocket-ticket-consume:v1
local ticket = redis.call('GET', KEYS[1])
if not ticket then return false end
redis.call('DEL', KEYS[1])
return ticket
"""


def _parse_websocket_server_instances(raw: object) -> list[dict[str, object]]:
    if not isinstance(raw, dict):
        raise RuntimeError("Shared WebSocket server-instance registry is malformed.")
    instances = []
    for instance_id, encoded in raw.items():
        if not isinstance(instance_id, str) or not isinstance(encoded, str):
            raise RuntimeError("Shared WebSocket server-instance entry is malformed.")
        try:
            payload = json.loads(encoded)
            if not isinstance(payload, dict) or set(payload) != {
                "revision", "ack_revision", "provider_stopped", "last_seen_ms",
            }:
                raise ValueError("unexpected registry payload shape")
            revision_raw = payload["revision"]
            ack_raw = payload["ack_revision"]
            provider_stopped_raw = payload["provider_stopped"]
            last_seen_raw = payload["last_seen_ms"]
            integer_fields = (revision_raw, last_seen_raw)
            if any(
                not isinstance(value, str)
                or not value.isascii()
                or not value.isdigit()
                or str(int(value)) != value
                for value in integer_fields
            ):
                raise ValueError("non-canonical registry integer")
            if ack_raw != "" and (
                not isinstance(ack_raw, str)
                or not ack_raw.isascii()
                or not ack_raw.isdigit()
                or str(int(ack_raw)) != ack_raw
            ):
                raise ValueError("non-canonical acknowledgement revision")
            if not isinstance(provider_stopped_raw, str) or provider_stopped_raw not in ("0", "1"):
                raise ValueError("invalid provider stop flag")
            revision = int(revision_raw)
            ack_revision = None if ack_raw == "" else int(ack_raw)
            last_seen_ms = int(last_seen_raw)
            if ack_revision is None:
                if provider_stopped_raw != "0":
                    raise ValueError("stop flag requires an acknowledgement revision")
            elif ack_revision != revision or provider_stopped_raw != "1":
                raise ValueError("stop acknowledgement must match its replica revision")
        except (KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
            raise RuntimeError("Shared WebSocket server-instance entry is malformed.") from exc
        if (
            not 1 <= len(instance_id) <= 128
            or not instance_id.isascii()
            or not all(char.isalnum() or char in "-_:. " for char in instance_id)
            or not instance_id.strip()
        ):
            raise RuntimeError("Shared WebSocket server-instance identity is invalid.")
        if revision < 0 or (ack_revision is not None and ack_revision < 0) or last_seen_ms < 0:
            raise RuntimeError("Shared WebSocket server-instance entry is invalid.")
        instances.append({
            "instance_id": instance_id,
            "revision": revision,
            "ack_revision": ack_revision,
            "provider_stopped": provider_stopped_raw == "1",
            "last_seen_ms": last_seen_ms,
        })
    return sorted(instances, key=lambda item: str(item["instance_id"]))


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

    @property
    def redis_client(self) -> Any:
        """Expose the configured Redis client to trusted infrastructure components."""
        return self._redis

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
        await self.get_websocket_server_state()

    async def get_websocket_server_state(self) -> dict[str, object]:
        values = await self._redis.hmget(
            self.WEBSOCKET_SERVER_CONTROL_KEY, "enabled", "revision", "updated_at_ms"
        )
        enabled, revision, updated_at_ms = values
        if (
            not isinstance(enabled, str)
            or enabled not in ("0", "1")
            or not isinstance(revision, str)
            or not revision.isascii()
            or not revision.isdigit()
            or str(int(revision)) != revision
            or not isinstance(updated_at_ms, str)
            or not updated_at_ms.isascii()
            or not updated_at_ms.isdigit()
            or str(int(updated_at_ms)) != updated_at_ms
        ):
            raise RuntimeError("Shared WebSocket server control state is unavailable or malformed.")
        parsed_revision = int(revision)
        parsed_updated_at_ms = int(updated_at_ms)
        return {
            "schema_version": 1,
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
        return await self.get_websocket_server_state()

    async def heartbeat_websocket_server_instance(
        self,
        instance_id: str,
        revision: int,
        *,
        ack_revision: int | None = None,
        provider_stopped: bool,
    ) -> int:
        """Persist a server-time heartbeat and an exact-revision stop acknowledgement."""
        if (
            not isinstance(instance_id, str)
            or not 1 <= len(instance_id) <= 128
            or not instance_id.isascii()
            or not all(char.isalnum() or char in "-_:. " for char in instance_id)
            or not instance_id.strip()
        ):
            raise ValueError("WebSocket server instance ID is invalid.")
        if type(revision) is not int or revision < 0:
            raise ValueError("WebSocket server revision must be a non-negative integer.")
        if not isinstance(provider_stopped, bool):
            raise ValueError("provider_stopped must be a boolean.")
        if ack_revision is not None and (
            type(ack_revision) is not int
            or ack_revision != revision
            or not provider_stopped
        ):
            raise ValueError("A stop acknowledgement must match the current revision and confirmed stop.")
        if provider_stopped and ack_revision is None:
            raise ValueError("A confirmed stop heartbeat must include its exact revision acknowledgement.")
        result = await self._redis.eval(
            WEBSOCKET_SERVER_INSTANCE_HEARTBEAT_SCRIPT,
            2,
            self.WEBSOCKET_SERVER_CONTROL_KEY,
            "dezzta:{guard-ws}:server-instances",
            instance_id,
            str(revision),
            "" if ack_revision is None else str(ack_revision),
            "1" if provider_stopped else "0",
        )
        try:
            timestamp_ms = int(result)
        except (TypeError, ValueError) as exc:
            raise RuntimeError("Redis returned an invalid server-instance heartbeat timestamp.") from exc
        if timestamp_ms < 0:
            raise RuntimeError(
                "Replica heartbeat was rejected because the shared control revision changed "
                "or the stop acknowledgement did not match the desired OFF state."
            )
        if timestamp_ms == 0:
            raise RuntimeError("Redis returned an invalid server-instance heartbeat timestamp.")
        return timestamp_ms

    async def get_websocket_server_instances(self) -> list[dict[str, object]]:
        """Read all registered replicas; stale records remain visible until safely removed."""
        raw = await self._redis.hgetall("dezzta:{guard-ws}:server-instances")
        return _parse_websocket_server_instances(raw)

    async def get_websocket_server_control_snapshot(self) -> dict[str, object]:
        """Atomically read desired Server Master state and all replica acknowledgements."""
        encoded = await self._redis.eval(
            WEBSOCKET_SERVER_CONTROL_SNAPSHOT_SCRIPT,
            2,
            self.WEBSOCKET_SERVER_CONTROL_KEY,
            "dezzta:{guard-ws}:server-instances",
        )
        if isinstance(encoded, bytes):
            try:
                encoded = encoded.decode("utf-8")
            except UnicodeDecodeError as exc:
                raise RuntimeError("Redis returned an invalid Server Master snapshot.") from exc
        if not isinstance(encoded, str):
            raise RuntimeError("Redis returned an invalid Server Master snapshot.")
        try:
            payload = json.loads(encoded)
        except (TypeError, ValueError, json.JSONDecodeError) as exc:
            raise RuntimeError("Redis returned a malformed Server Master snapshot.") from exc
        if not isinstance(payload, dict) or set(payload) != {"control", "instances"}:
            raise RuntimeError("Redis returned a malformed Server Master snapshot.")
        control = payload["control"]
        raw_instances = payload["instances"]
        if not isinstance(control, list) or len(control) != 3:
            raise RuntimeError("Shared WebSocket server control state is unavailable or malformed.")
        enabled, revision, updated_at_ms = control
        if (
            not isinstance(enabled, str)
            or enabled not in ("0", "1")
            or not isinstance(revision, str)
            or not revision.isascii()
            or not revision.isdigit()
            or str(int(revision)) != revision
            or not isinstance(updated_at_ms, str)
            or not updated_at_ms.isascii()
            or not updated_at_ms.isdigit()
            or str(int(updated_at_ms)) != updated_at_ms
        ):
            raise RuntimeError("Shared WebSocket server control state is unavailable or malformed.")
        parsed_revision = int(revision)
        parsed_updated_at_ms = int(updated_at_ms)
        if not isinstance(raw_instances, dict):
            raise RuntimeError("Shared WebSocket server-instance registry is malformed.")
        instance_map = raw_instances
        if any(
            not isinstance(instance_id, str) or not isinstance(encoded_instance, str)
            for instance_id, encoded_instance in instance_map.items()
        ):
            raise RuntimeError("Shared WebSocket server-instance entry is malformed.")
        state = {
            "schema_version": 1,
            "enabled": enabled == "1",
            "revision": parsed_revision,
            "updatedAtMs": parsed_updated_at_ms,
            "scope": "shared",
        }
        return {
            "state": state,
            "instances": _parse_websocket_server_instances(instance_map),
        }

    async def remove_websocket_server_instance(
        self,
        instance_id: str,
        *,
        provider_stopped: bool,
    ) -> bool:
        """Remove a replica only when its caller proves shutdown was confirmed."""
        if not isinstance(instance_id, str) or not instance_id or len(instance_id) > 128:
            raise ValueError("WebSocket server instance ID is invalid.")
        if provider_stopped is not True:
            raise ValueError("A replica can only be removed after provider shutdown is confirmed.")
        result = await self._redis.eval(
            WEBSOCKET_SERVER_INSTANCE_REMOVE_SCRIPT,
            1,
            "dezzta:{guard-ws}:server-instances",
            instance_id,
        )
        return bool(int(result or 0))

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

    async def issue_websocket_ticket(self, account_subject: str, *, origin: str | None = None, series_identity: dict[str, object] | None = None, purpose: str = WEBSOCKET_TICKET_PURPOSE, quote_identity: dict[str, object] | None = None) -> str:
        if not isinstance(account_subject, str) or not account_subject.strip() or len(account_subject) > 128:
            raise ValueError("A verified account subject is required.")
        if origin is not None and (
            not isinstance(origin, str) or not origin or len(origin) > 512
            or any(character.isspace() for character in origin)
        ):
            raise ValueError("A valid exact WebSocket origin is required.")
        if purpose not in {WEBSOCKET_TICKET_PURPOSE, BIQUOTE_QUOTE_TICKET_PURPOSE}:
            raise ValueError("Unsupported WebSocket ticket purpose.")
        if series_identity is not None and quote_identity is not None:
            raise ValueError("A ticket cannot bind both OHLCV and quote identities.")
        if purpose == BIQUOTE_QUOTE_TICKET_PURPOSE:
            if quote_identity is None or series_identity is not None:
                raise ValueError("A BIQUOTE quote ticket requires quote identity only.")
            normalized_identity = normalize_biquote_quote_ticket_identity(quote_identity)
            identity_field = "quoteIdentity"
        else:
            if quote_identity is not None:
                raise ValueError("Quote identity requires the BIQUOTE quote purpose.")
            normalized_identity = normalize_ohlcv_ticket_identity(series_identity) if series_identity is not None else None
            identity_field = "seriesIdentity"
        for _ in range(3):
            ticket = secrets.token_urlsafe(32)
            key = f"dezzta:{{guard-ws}}:ticket:{self._digest(ticket)}"
            ticket_payload: dict[str, object] = {"subject": account_subject, "purpose": purpose, "origin": origin}
            if normalized_identity is not None:
                ticket_payload[identity_field] = normalized_identity
            value = json.dumps(ticket_payload, separators=(",", ":"), sort_keys=True)
            if await self._redis.set(key, value, ex=WEBSOCKET_TICKET_TTL_SECONDS, nx=True):
                return ticket
        raise RuntimeError("A unique WebSocket ticket could not be created.")

    async def consume_websocket_ticket(self, ticket: str, *, purpose: str = WEBSOCKET_TICKET_PURPOSE, origin: str | None = None, expected_series_identity: dict[str, object] | None = None, expected_quote_identity: dict[str, object] | None = None) -> str | None:
        if not isinstance(ticket, str) or not 40 <= len(ticket) <= 128 or not ticket.isascii():
            return None
        if origin is not None and (
            not isinstance(origin, str) or not origin or len(origin) > 512
            or any(character.isspace() for character in origin)
        ):
            return None
        key = f"dezzta:{{guard-ws}}:ticket:{self._digest(ticket)}"
        raw = await self._redis.eval(WEBSOCKET_TICKET_CONSUME_SCRIPT, 1, key)
        if not isinstance(raw, str) or not raw:
            return None
        try:
            payload = json.loads(raw)
        except (TypeError, ValueError):
            return None
        subject = payload.get("subject") if isinstance(payload, dict) else None
        stored_purpose = payload.get("purpose") if isinstance(payload, dict) else None
        if expected_series_identity is not None and expected_quote_identity is not None:
            return None
        if purpose == BIQUOTE_QUOTE_TICKET_PURPOSE:
            if expected_quote_identity is None or expected_series_identity is not None:
                return None
            expected_identity = normalize_biquote_quote_ticket_identity(expected_quote_identity)
            stored_identity = payload.get("quoteIdentity")
        else:
            if expected_quote_identity is not None:
                return None
            expected_identity = normalize_ohlcv_ticket_identity(expected_series_identity) if expected_series_identity is not None else None
            stored_identity = payload.get("seriesIdentity")
        if (
            not isinstance(subject, str) or not subject.strip() or len(subject) > 128
            or stored_purpose != purpose or payload.get("origin") != origin
            or stored_identity != expected_identity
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
