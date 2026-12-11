"""Redis Pub/Sub quote gateway for authenticated downstream WebSocket routes."""
from __future__ import annotations

import asyncio
import json
from typing import Any, AsyncIterator

from app.providers.biquote_quote_relay import BiquoteQuoteRelay


class BiquoteQuoteGateway:
    """Bridge one canonical instrument's Redis quote stream to a WebSocket sender.

    The caller must authenticate the account and authorize the canonical
    instrument before iterating stream(). Subscribe happens before snapshot
    read to avoid a reconnect gap; receive timestamps suppress queued events
    older than the snapshot. BIQUOTE has no provider sequence number.
    """

    def __init__(self, relay: BiquoteQuoteRelay, *, heartbeat_seconds: float = 15.0) -> None:
        if relay is None or not callable(getattr(relay, "subscribe", None)):
            raise TypeError("relay must provide subscribe()")
        if not isinstance(heartbeat_seconds, (int, float)) or isinstance(heartbeat_seconds, bool) or not 1 <= heartbeat_seconds <= 60:
            raise ValueError("heartbeat_seconds must be between 1 and 60")
        self._relay = relay
        self._heartbeat_seconds = float(heartbeat_seconds)

    async def stream(self, canonical_instrument_id: str) -> AsyncIterator[dict[str, Any]]:
        canonical_id = self._relay._canonical_id(canonical_instrument_id)
        pubsub = await self._relay.subscribe(canonical_id)
        last_received_ns = 0
        try:
            snapshot = await self._relay.latest(canonical_id)
            if snapshot is not None:
                last_received_ns = int(snapshot["receivedAtNs"])
                yield {**snapshot, "deliveryMode": "snapshot"}

            while True:
                message = await pubsub.get_message(
                    ignore_subscribe_messages=True,
                    timeout=self._heartbeat_seconds,
                )
                if message is None:
                    yield {
                        "type": "market_data.quote.heartbeat",
                        "version": 1,
                        "canonicalInstrumentId": canonical_id,
                    }
                    continue
                if not isinstance(message, dict) or message.get("type") != "message":
                    continue
                raw = message.get("data")
                if isinstance(raw, bytes):
                    raw = raw.decode("utf-8", errors="strict")
                if not isinstance(raw, str):
                    raise RuntimeError("Redis Pub/Sub quote payload must be text")
                try:
                    event = json.loads(raw)
                except json.JSONDecodeError as exc:
                    raise RuntimeError("Redis Pub/Sub quote payload is malformed") from exc
                event = self._relay.validate_event(event, canonical_id)
                received_ns = int(event["receivedAtNs"])
                if received_ns <= last_received_ns:
                    continue
                last_received_ns = received_ns
                yield {**event, "deliveryMode": "live"}
        finally:
            close = getattr(pubsub, "aclose", None) or getattr(pubsub, "close", None)
            if callable(close):
                result = close()
                if hasattr(result, "__await__"):
                    await result


__all__ = ("BiquoteQuoteGateway",)
