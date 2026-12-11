"""Exclusive BIQUOTE source-owner lifecycle with fail-closed lease handling.

The Redis ownership claim is intentionally persistent. It is released only
after the quote runtime has confirmed that all upstream subscriptions and the
SignalR transport are closed.
"""
from __future__ import annotations

import asyncio
from typing import Any


class BiquoteSourceLifecycle:
    """Run the BIQUOTE demand supervisor while holding its dedicated Redis claim."""

    def __init__(
        self,
        lease: Any,
        supervisor: Any,
        runtime: Any,
        *,
        heartbeat_interval_seconds: float | None = None,
    ) -> None:
        if lease is None or not callable(getattr(lease, "acquire", None)):
            raise TypeError("lease must provide acquire(), renew() and release()")
        if not callable(getattr(lease, "renew", None)) or not callable(
            getattr(lease, "release", None)
        ):
            raise TypeError("lease must provide acquire(), renew() and release()")
        if supervisor is None or not callable(getattr(supervisor, "run", None)):
            raise TypeError("supervisor must provide run() and stop()")
        if not callable(getattr(supervisor, "stop", None)):
            raise TypeError("supervisor must provide run() and stop()")
        if runtime is None or not callable(getattr(runtime, "close", None)):
            raise TypeError("runtime must provide close()")
        if heartbeat_interval_seconds is None:
            heartbeat_interval_seconds = (
                getattr(lease, "heartbeat_interval_ms", 45_000) / 1000
            )
        if (
            isinstance(heartbeat_interval_seconds, bool)
            or not isinstance(heartbeat_interval_seconds, (int, float))
            or not 0.01 <= float(heartbeat_interval_seconds) <= 120.0
        ):
            raise ValueError("heartbeat_interval_seconds must be between 0.01 and 120")
        self._lease = lease
        self._supervisor = supervisor
        self._runtime = runtime
        self._heartbeat_interval = float(heartbeat_interval_seconds)
        self._heartbeat_stop = asyncio.Event()
        self._run_task: asyncio.Task[None] | None = None
        self._heartbeat_task: asyncio.Task[None] | None = None
        self._started = False
        self._closed = False
        self.last_error_code: str | None = None

    async def _heartbeat_loop(self) -> None:
        while not self._heartbeat_stop.is_set():
            try:
                await asyncio.wait_for(
                    self._heartbeat_stop.wait(),
                    timeout=self._heartbeat_interval,
                )
                return
            except asyncio.TimeoutError:
                pass
            try:
                renewed = await self._lease.renew()
            except Exception as exc:
                self.last_error_code = type(exc).__name__[:64]
                await self._supervisor.stop()
                return
            if not renewed:
                self.last_error_code = "ownership_lease_lost"
                await self._supervisor.stop()
                return

    async def run(self) -> None:
        """Acquire the exclusive source claim, supervise demand, then drain safely."""
        if self._closed:
            raise RuntimeError("BIQUOTE source lifecycle is closed")
        if self._started:
            raise RuntimeError("BIQUOTE source lifecycle is already running")
        self._started = True
        try:
            acquired = await self._lease.acquire()
            if not acquired:
                raise RuntimeError("BIQUOTE source ownership is held by another replica")
        except BaseException:
            self._started = False
            raise

        self._run_task = asyncio.current_task()
        self._heartbeat_stop.clear()
        self._heartbeat_task = asyncio.create_task(
            self._heartbeat_loop(),
            name="dezzta-biquote-source-lease-heartbeat",
        )
        shutdown_error: BaseException | None = None
        try:
            await self._supervisor.run()
        finally:
            # Stop new upstream demand first. Keep renewing the exclusive claim
            # until runtime.close() confirms the SignalR connection is stopped.
            try:
                await self._supervisor.stop()
                await self._runtime.close()
            except BaseException as exc:
                shutdown_error = exc
            finally:
                self._heartbeat_stop.set()
                heartbeat = self._heartbeat_task
                if heartbeat is not None:
                    try:
                        await heartbeat
                    except asyncio.CancelledError:
                        pass
                self._heartbeat_task = None
                self._run_task = None

            if shutdown_error is None:
                # Do not release on an unconfirmed upstream shutdown. The
                # persistent claim intentionally blocks a successor in that case.
                await self._lease.release()
                self._closed = True
            self._started = False
            if shutdown_error is not None:
                raise RuntimeError(
                    "BIQUOTE shutdown was not confirmed; source ownership remains reserved"
                ) from shutdown_error

    async def stop(self) -> None:
        """Request a graceful stop; run() owns the shutdown and lease release."""
        if self._run_task is None:
            return
        await self._supervisor.stop()

    @property
    def status(self) -> dict[str, object]:
        return {
            "provider": "biquote",
            "running": self._run_task is not None,
            "started": self._started,
            "closed": self._closed,
            "ownership_acquired": bool(getattr(self._lease, "acquired", False)),
            "ownership_lost": bool(getattr(self._lease, "lost", False)),
            "last_error_code": self.last_error_code,
        }


__all__ = ("BiquoteSourceLifecycle",)
