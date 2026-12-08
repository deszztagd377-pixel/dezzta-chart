"""Process-local WebSocket gateway switch for non-production use.

Production deployments must use RedisSharedGuard for shared, cross-instance
state. The control only gates the public WebSocket gateway; it does not stop
the ASGI process or an upstream market-data provider.
"""
from __future__ import annotations

import asyncio
import time


class InMemoryWebSocketServerControl:
    """Atomic single-process control store used only without shared Redis."""

    def __init__(self, *, enabled: bool = True) -> None:
        if not isinstance(enabled, bool):
            raise ValueError("WebSocket server enabled state must be a boolean.")
        self._enabled = enabled
        self._revision = 0
        self._updated_at_ms = int(time.time() * 1000)
        self._lock = asyncio.Lock()

    async def ensure_websocket_server_state(self, *, default_enabled: bool | None = None) -> None:
        if default_enabled is not None and not isinstance(default_enabled, bool):
            raise ValueError("WebSocket server default state must be a boolean.")
        return None

    async def get_websocket_server_state(self) -> dict[str, object]:
        async with self._lock:
            return {
                "schema_version": 1,
                "enabled": self._enabled,
                "revision": self._revision,
                "updatedAtMs": self._updated_at_ms,
                "scope": "process_local",
            }

    async def set_websocket_server_enabled(self, enabled: bool) -> dict[str, object]:
        if not isinstance(enabled, bool):
            raise ValueError("WebSocket server enabled state must be a boolean.")
        async with self._lock:
            self._enabled = enabled
            self._revision += 1
            self._updated_at_ms = int(time.time() * 1000)
            return {
                "schema_version": 1,
                "enabled": self._enabled,
                "revision": self._revision,
                "updatedAtMs": self._updated_at_ms,
                "scope": "process_local",
            }
