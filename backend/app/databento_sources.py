"""Thin wrappers around the official ``databento`` SDK.

*** UNVERIFIED ***  This repository has never executed these wrappers against
the real SDK (no network/credentials in CI or in the authoring sandbox). The
calls below follow the SDK's documented client names (``databento.Live`` with
subscribe/add_callback/start/stop/block_for_close and
``databento.Historical().timeseries.get_range``) but argument types, exact
signatures and behaviour for the pinned SDK version are UNKNOWN until verified
by running them. The SDK is imported lazily so the backend (and CI) never need
it, an API key, or the network.
"""
from __future__ import annotations

import threading
from datetime import datetime, timezone
from typing import Any, Callable

_NS = 1_000_000_000


def _iso(ns: int) -> str:
    """Format Unix nanoseconds as an exact UTC ISO-8601 timestamp.

    Databento accepts nanosecond-precision ISO-8601 strings. Do not truncate
    historical query boundaries to whole seconds: that can create overlap or
    gaps between adjacent backfill windows.
    """
    if not isinstance(ns, int) or isinstance(ns, bool) or ns < 0:
        raise ValueError("timestamp must be a non-negative integer of nanoseconds")
    seconds, fraction_ns = divmod(ns, _NS)
    whole = datetime.fromtimestamp(seconds, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
    suffix = f".{fraction_ns:09d}" if fraction_ns else ""
    return f"{whole}{suffix}Z"


class DatabentoLiveSource:
    """Live ohlcv-1s session for EXPLICIT raw contract symbols only."""

    CLOSE_TIMEOUT_SECONDS = 7.0
    FORCE_CLOSE_TIMEOUT_SECONDS = 2.0

    def __init__(self, api_key: str, dataset: str, symbols: tuple[str, ...], schema: str = "ohlcv-1s"):
        self._key, self._dataset, self._symbols, self._schema = api_key, dataset, symbols, schema
        self._client: Any = None
        # Live.stop() requests shutdown but does not itself wait for transport
        # closure. The watcher owns the blocking close confirmation when started.
        self._closed = threading.Event()
        self._closed.set()
        self._watch_started = False
        self._stop_requested = False
        self._terminate_requested = False

    def start(self, on_record: Callable[[Any], None], on_close: Callable[[BaseException | None], None]) -> None:
        import databento  # lazy: UNVERIFIED API surface

        # ts_out is a documented Live option: preserve the gateway-send timestamp
        # for downstream diagnostics. It does not by itself prove end-to-end latency.
        client = databento.Live(key=self._key, ts_out=True)
        # Retain the handle before any network-facing setup. subscribe() or
        # start() can raise after the SDK has allocated transport resources;
        # ProviderManager must still be able to attempt a confirmed stop.
        self._client = client
        self._closed.clear()
        self._watch_started = False
        self._stop_requested = False
        self._terminate_requested = False
        client.subscribe(
            dataset=self._dataset, schema=self._schema,
            symbols=list(self._symbols), stype_in="raw_symbol",
        )
        client.add_callback(on_record)
        client.start()

        def watch() -> None:
            error: BaseException | None = None
            try:
                # Databento documents that block_for_close returns only after
                # the session is closed (or raises for an unexpected close).
                client.block_for_close()
            except BaseException as exc:
                error = exc
            finally:
                # Publish closure before notifying asyncio; a supervisor awakened
                # by on_close must not race a redundant SDK stop against closure.
                self._closed.set()
                on_close(error)

        watcher = threading.Thread(target=watch, name="databento-live-watch", daemon=True)
        self._watch_started = True
        try:
            watcher.start()
        except BaseException:
            self._watch_started = False
            raise

    def stop(self) -> None:
        client = self._client
        if client is None:
            return

        # A remote disconnect may already have been confirmed by the watcher.
        # Otherwise request stop once, then wait for actual session closure.
        if not self._closed.is_set():
            if not self._stop_requested:
                client.stop()
                self._stop_requested = True

            if self._watch_started:
                closed = self._closed.wait(timeout=self.CLOSE_TIMEOUT_SECONDS)
                if not closed and not self._terminate_requested:
                    # Live.stop() is graceful and may not close promptly. Use
                    # the SDK's documented force-stop only after the graceful
                    # deadline, then still require the watcher to confirm close.
                    terminate = getattr(client, "terminate", None)
                    if callable(terminate):
                        terminate()
                        self._terminate_requested = True
                if not closed:
                    closed = self._closed.wait(timeout=self.FORCE_CLOSE_TIMEOUT_SECONDS)
                if not closed:
                    raise TimeoutError("Databento live session did not confirm closure after graceful and forced stop.")
            else:
                # start()/watcher startup did not complete, so no watcher owns
                # block_for_close. Use its bounded form as the close proof.
                client.block_for_close(timeout=self.CLOSE_TIMEOUT_SECONDS)
                self._closed.set()

        # Do not drop the only SDK handle until close is confirmed. A timeout
        # or SDK exception leaves the handle and stop state available for retry.
        if self._client is client:
            self._client = None
            self._watch_started = False
            self._stop_requested = False
            self._terminate_requested = False


class DatabentoHistoricalSource:
    """One bounded get_range window per call (caller enforces window size)."""

    def __init__(self, api_key: str, dataset: str):
        self._key, self._dataset = api_key, dataset

    def fetch(self, *, schema: str, symbols: tuple[str, ...], stype_in: str,
              start_ns: int, end_ns: int) -> list[Any]:
        import databento  # lazy: UNVERIFIED API surface

        client = databento.Historical(self._key)
        store = client.timeseries.get_range(
            dataset=self._dataset, schema=schema, symbols=list(symbols),
            stype_in=stype_in, start=_iso(start_ns), end=_iso(end_ns),
        )
        return list(store)