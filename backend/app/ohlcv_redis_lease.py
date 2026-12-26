"""Generation-scoped Redis lease for exclusive gateway replica consumption.

The lease uses SET NX PX for acquisition and token-checked Lua scripts for
renewal, ownership checks, and release. Lease loss is fail-closed.
"""
from __future__ import annotations

import hashlib
import secrets
import threading
from typing import Any


_RENEW_SCRIPT = """
local value = redis.call('GET', KEYS[1])
if value == ARGV[1] then
    return redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
if not value then
    return -1
end
return 0
"""
_CHECK_SCRIPT = """
local value = redis.call('GET', KEYS[1])
if value == ARGV[1] then
    return 1
end
if not value then
    return -1
end
return 0
"""
_RELEASE_SCRIPT = """
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
end
return 0
"""


class RedisOhlcvConsumerLeaseUnavailable(RuntimeError):
    """Another process owns this replica consumer group or Redis is unavailable."""


class RedisOhlcvConsumerLeaseLost(RuntimeError):
    """This process can no longer prove exclusive ownership of its consumer group."""


class RedisOhlcvConsumerLease:
    """One token-fenced lease per generation-scoped Redis consumer group."""

    def __init__(
        self,
        redis_client: Any,
        *,
        group_name: str,
        ttl_ms: int = 15_000,
        renewal_interval_ms: int | None = None,
    ) -> None:
        if redis_client is None:
            raise ValueError("redis_client is required.")
        if not isinstance(group_name, str) or not group_name.strip():
            raise ValueError("group_name must be a non-empty string.")
        if type(ttl_ms) is not int or not 3_000 <= ttl_ms <= 120_000:
            raise ValueError("ttl_ms must be between 3000 and 120000.")
        interval = ttl_ms // 3 if renewal_interval_ms is None else renewal_interval_ms
        if type(interval) is not int or not 250 <= interval < ttl_ms:
            raise ValueError("renewal_interval_ms must be at least 250 and below ttl_ms.")
        self.redis = redis_client
        self.group_name = group_name
        digest = hashlib.sha256(group_name.encode("utf-8")).hexdigest()
        self.key = f"dezzta:ohlcv:gateway-lease:{digest}"
        self.ttl_ms = ttl_ms
        self.renewal_interval_ms = interval
        self._token = secrets.token_urlsafe(32)
        self._acquired = False
        self._lost = threading.Event()
        self._stop = threading.Event()
        self._heartbeat_thread: threading.Thread | None = None
        self._lock = threading.RLock()

    @property
    def lost(self) -> bool:
        return self._lost.is_set()

    def acquire(self) -> None:
        with self._lock:
            if self._acquired:
                self.assert_owned()
                return
            try:
                result = self.redis.set(
                    self.key, self._token, nx=True, px=self.ttl_ms,
                )
            except Exception as exc:
                # SET NX can commit while its response is lost. Confirm only
                # this lease object's unpredictable token before accepting
                # ownership; a different or unreadable value remains blocked.
                try:
                    observed = self.redis.get(self.key)
                except Exception as verify_exc:
                    raise RedisOhlcvConsumerLeaseUnavailable(
                        "Redis consumer ownership could not be confirmed after an ambiguous SET."
                    ) from verify_exc
                if observed == self._token or observed == self._token.encode("utf-8"):
                    self._acquired = True
                    self._lost.clear()
                    self._stop.clear()
                    return
                raise RedisOhlcvConsumerLeaseUnavailable(
                    "Redis consumer ownership could not be acquired."
                ) from exc
            if not result:
                raise RedisOhlcvConsumerLeaseUnavailable(
                    "Another process owns this Redis replica consumer group."
                )
            self._acquired = True
            self._lost.clear()
            # A lease object may be deliberately reused after release. Clear
            # the prior lifecycle's stop signal before any new heartbeat starts.
            self._stop.clear()

    def assert_owned(self) -> None:
        with self._lock:
            if not self._acquired or self._lost.is_set() or self._stop.is_set():
                raise RedisOhlcvConsumerLeaseLost("Redis replica consumer ownership was lost.")
            try:
                valid = int(self.redis.eval(_CHECK_SCRIPT, 1, self.key, self._token) or 0)
                if valid == -1:
                    # Redis may have restarted and lost ephemeral lease state. Reacquire
                    # only if the key is still absent; SET NX prevents stealing a successor.
                    if self._stop.is_set() or self._lost.is_set():
                        raise RedisOhlcvConsumerLeaseLost("Redis replica consumer ownership was lost.")
                    acquired = self.redis.set(
                        self.key, self._token, nx=True, px=self.ttl_ms,
                    )
                    if acquired:
                        return
                    valid = int(self.redis.eval(_CHECK_SCRIPT, 1, self.key, self._token) or 0)
            except RedisOhlcvConsumerLeaseLost:
                raise
            except Exception as exc:
                # Temporary transport failure is uncertainty, not proof of takeover.
                # The worker retries without applying or ACKing while verification is down.
                raise RedisOhlcvConsumerLeaseUnavailable(
                    "Redis replica consumer ownership is temporarily unverifiable."
                ) from exc
            if valid != 1:
                self._lost.set()
                raise RedisOhlcvConsumerLeaseLost("Redis replica consumer ownership was lost.")

    def renew(self) -> bool:
        # Serialize renewal with release. In particular, never let a late
        # heartbeat recreate a lease after shutdown has started.
        with self._lock:
            if not self._acquired or self._lost.is_set() or self._stop.is_set():
                return False
            try:
                renewed = int(self.redis.eval(
                    _RENEW_SCRIPT, 1, self.key, self._token, self.ttl_ms,
                ) or 0)
                if renewed == -1:
                    # Safe recovery after key loss is permitted only while this
                    # lifecycle is active. Shutdown must not resurrect the key.
                    if self._stop.is_set() or self._lost.is_set():
                        return False
                    if self.redis.set(self.key, self._token, nx=True, px=self.ttl_ms):
                        return not self._stop.is_set() and not self._lost.is_set()
                    renewed = int(self.redis.eval(
                        _CHECK_SCRIPT, 1, self.key, self._token,
                    ) or 0)
                    if renewed == 1:
                        return not self._stop.is_set() and not self._lost.is_set()
            except Exception:
                # Keep retrying while the worker is fail-closed at each event boundary.
                return False
            if renewed != 1:
                self._lost.set()
                return False
            return not self._stop.is_set() and not self._lost.is_set()

    def start_heartbeat(self) -> None:
        self.assert_owned()
        with self._lock:
            # release() may begin between the initial ownership check and this
            # critical section. Revalidate lifecycle state before starting a thread.
            if not self._acquired or self._lost.is_set() or self._stop.is_set():
                raise RedisOhlcvConsumerLeaseLost("Redis replica consumer ownership was lost.")
            if self._heartbeat_thread is not None and self._heartbeat_thread.is_alive():
                return
            self._stop.clear()

            def run() -> None:
                while not self._stop.wait(self.renewal_interval_ms / 1000):
                    if not self.renew() and self._lost.is_set():
                        return

            self._heartbeat_thread = threading.Thread(
                target=run, name="dezzta-ohlcv-lease-renewal", daemon=True,
            )
            self._heartbeat_thread.start()

    def stop_heartbeat(self, *, timeout_seconds: float = 2.0) -> bool:
        self._stop.set()
        thread = self._heartbeat_thread
        if thread is None:
            return True
        if thread is threading.current_thread():
            return False
        thread.join(timeout=timeout_seconds)
        return not thread.is_alive()

    def release(self) -> bool:
        # If a heartbeat is still blocked in Redis, do not delete the lease
        # underneath it. Leave the key to expire naturally and fail closed.
        if not self.stop_heartbeat():
            self._lost.set()
            return False
        with self._lock:
            if not self._acquired:
                return True
            try:
                released = self.redis.eval(
                    _RELEASE_SCRIPT, 1, self.key, self._token,
                )
            except Exception:
                # A token-checked DEL can commit even when its reply is lost.
                # Confirm absence before treating shutdown as complete; if our
                # token remains, preserve the claim for retry/TTL recovery.
                self._lost.set()
                try:
                    observed = self.redis.get(self.key)
                except Exception:
                    return False
                if observed == self._token or observed == self._token.encode("utf-8"):
                    return False
                self._acquired = False
                return True
            self._acquired = False
            return int(released or 0) == 1
