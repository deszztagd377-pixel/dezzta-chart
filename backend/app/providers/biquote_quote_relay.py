"""Redis quote relay for BIQUOTE's indicative bid/ask stream.

Quotes are published as quote events, never coerced into OHLCV bars. The latest
snapshot is retained briefly for reconnects; Pub/Sub carries live updates and
is intentionally not advertised as a durable historical feed.
"""
from __future__ import annotations

import json
import math
import re
import time
from decimal import Decimal, InvalidOperation
from typing import Any, Callable
from uuid import UUID

from app.provider_demand import ProviderDemandKey
from app.providers.biquote_signalr import BiquoteTick


_CANONICAL_UUID = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    re.IGNORECASE,
)


class BiquoteQuoteRelay:
    """Publish per-canonical-instrument quote events to Redis.

    Redis keys and channels are scoped by canonical UUID, not provider symbols.
    This prevents client-controlled channel selection and lets independent
    gateway replicas subscribe without opening their own BIQUOTE sockets.
    """

    def __init__(
        self,
        redis_client: Any,
        *,
        key_prefix: str = "dezzta:{guard-ws}:biquote",
        snapshot_ttl_seconds: int = 30,
        clock_ns: Callable[[], int] = time.time_ns,
    ) -> None:
        if redis_client is None or not callable(getattr(redis_client, "publish", None)):
            raise TypeError("redis_client must provide async publish()")
        if not callable(getattr(redis_client, "set", None)) or not callable(
            getattr(redis_client, "get", None)
        ):
            raise TypeError("redis_client must provide async set() and get()")
        if (
            not isinstance(key_prefix, str)
            or not key_prefix.startswith("dezzta:{guard-ws}:")
            or len(key_prefix) > 120
            or any(ord(char) < 33 for char in key_prefix)
        ):
            raise ValueError("key_prefix must use the DEZZTA guard-ws Redis namespace")
        if type(snapshot_ttl_seconds) is not int or not 5 <= snapshot_ttl_seconds <= 300:
            raise ValueError("snapshot_ttl_seconds must be between 5 and 300")
        if not callable(clock_ns):
            raise TypeError("clock_ns must be callable")
        self._redis = redis_client
        self._prefix = key_prefix
        self._snapshot_ttl = snapshot_ttl_seconds
        self._clock_ns = clock_ns

    @staticmethod
    def _canonical_id(value: str) -> str:
        if not isinstance(value, str) or not _CANONICAL_UUID.fullmatch(value):
            raise ValueError("A canonical instrument UUID is required")
        normalized = str(UUID(value))
        if normalized != value.lower():
            raise ValueError("Canonical instrument UUID must use normalized form")
        return normalized

    def channel_for(self, canonical_instrument_id: str) -> str:
        canonical_id = self._canonical_id(canonical_instrument_id)
        return f"{self._prefix}:quotes:{canonical_id}"

    def snapshot_key_for(self, canonical_instrument_id: str) -> str:
        canonical_id = self._canonical_id(canonical_instrument_id)
        return f"{self._prefix}:latest:{canonical_id}"

    @staticmethod
    def _decimal_text(value: Any, field: str) -> str:
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError(f"{field} must be numeric")
        number = float(value)
        if not math.isfinite(number) or number <= 0:
            raise ValueError(f"{field} must be finite and positive")
        text = str(value)
        try:
            decimal = Decimal(text)
        except InvalidOperation as exc:
            raise ValueError(f"{field} is not a valid decimal") from exc
        if not decimal.is_finite() or decimal <= 0:
            raise ValueError(f"{field} must be finite and positive")
        return text

    def build_event(self, key: ProviderDemandKey, tick: BiquoteTick) -> dict[str, Any]:
        if (
            not isinstance(key, ProviderDemandKey)
            or key.source != "biquote"
            or key.dataset != "INDICATIVE"
            or key.channel != "quote"
            or key.symbology != "canonical_id"
        ):
            raise ValueError("Only BIQUOTE indicative quote demand keys with canonical identity can be relayed")
        canonical_id = self._canonical_id(key.instrument)
        if not isinstance(tick, BiquoteTick):
            raise TypeError("tick must be a validated BiquoteTick")
        if not isinstance(tick.symbol, str) or not tick.symbol or tick.symbol != tick.symbol.upper():
            raise ValueError("tick symbol must be canonical uppercase text")
        bid = self._decimal_text(tick.bid, "bid")
        ask = self._decimal_text(tick.ask, "ask")
        mid = self._decimal_text(tick.mid, "mid")
        bid_value, ask_value, mid_value = Decimal(bid), Decimal(ask), Decimal(mid)
        if bid_value > ask_value or not bid_value <= mid_value <= ask_value:
            raise ValueError("Quote bid/ask/mid relationship is invalid")
        if type(tick.timestamp) is not int or tick.timestamp <= 0:
            raise ValueError("Provider timestamp must be a positive Unix-second integer")
        received_ns = self._clock_ns()
        if type(received_ns) is not int or received_ns <= 0:
            raise ValueError("Relay receive timestamp must be a positive integer")
        return {
            "type": "market_data.quote.tick",
            "version": 1,
            "provider": "biquote",
            "dataset": "INDICATIVE",
            "venue": key.venue,
            "canonicalInstrumentId": canonical_id,
            "quoteType": "indicative",
            "bid": bid,
            "ask": ask,
            "mid": mid,
            "providerTimestampSeconds": tick.timestamp,
            "receivedAtNs": str(received_ns),
        }

    async def publish(self, key: ProviderDemandKey, tick: BiquoteTick) -> int:
        """Persist the latest quote, then fan it out to connected gateways."""
        event = self.build_event(key, tick)
        payload = json.dumps(event, separators=(",", ":"), sort_keys=True)
        canonical_id = event["canonicalInstrumentId"]
        await self._redis.set(
            self.snapshot_key_for(canonical_id),
            payload,
            ex=self._snapshot_ttl,
        )
        subscribers = await self._redis.publish(self.channel_for(canonical_id), payload)
        if type(subscribers) is not int or subscribers < 0:
            raise RuntimeError("Redis returned an invalid quote subscriber count")
        return subscribers

    async def latest(self, canonical_instrument_id: str) -> dict[str, Any] | None:
        """Read the short-lived last quote; expired/malformed data is not served."""
        canonical_id = self._canonical_id(canonical_instrument_id)
        raw = await self._redis.get(self.snapshot_key_for(canonical_id))
        if raw is None:
            return None
        if not isinstance(raw, str):
            raise RuntimeError("Redis quote snapshot must be decoded text")
        try:
            event = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise RuntimeError("Redis quote snapshot is malformed") from exc
        return self.validate_event(event, canonical_id)

    @classmethod
    def validate_event(cls, event: Any, canonical_instrument_id: str) -> dict[str, Any]:
        """Validate a quote event from either Redis snapshot or Pub/Sub."""
        canonical_id = cls._canonical_id(canonical_instrument_id)
        allowed_fields = {
            "type",
            "version",
            "provider",
            "dataset",
            "venue",
            "canonicalInstrumentId",
            "quoteType",
            "bid",
            "ask",
            "mid",
            "providerTimestampSeconds",
            "receivedAtNs",
        }
        if (
            not isinstance(event, dict)
            or set(event) != allowed_fields
            or event.get("type") != "market_data.quote.tick"
            or type(event.get("version")) is not int
            or event.get("version") != 1
            or event.get("provider") != "biquote"
            or event.get("canonicalInstrumentId") != canonical_id
            or event.get("quoteType") != "indicative"
            or event.get("dataset") != "INDICATIVE"
            or not isinstance(event.get("venue"), str)
            or not event["venue"]
            or type(event.get("providerTimestampSeconds")) is not int
            or event["providerTimestampSeconds"] <= 0
            or not isinstance(event.get("receivedAtNs"), str)
            or not event["receivedAtNs"].isdigit()
            or int(event["receivedAtNs"]) <= 0
        ):
            raise RuntimeError("Redis quote event does not match the quote contract")
        for field in ("bid", "ask", "mid"):
            value = event.get(field)
            if not isinstance(value, str):
                raise RuntimeError("Redis quote event contains an invalid price")
            try:
                parsed = Decimal(value)
            except InvalidOperation as exc:
                raise RuntimeError("Redis quote event contains an invalid price") from exc
            if not parsed.is_finite() or parsed <= 0:
                raise RuntimeError("Redis quote event contains an invalid price")
        if not Decimal(event["bid"]) <= Decimal(event["mid"]) <= Decimal(event["ask"]):
            raise RuntimeError("Redis quote event has inconsistent bid/ask/mid")
        return event

    async def subscribe(self, canonical_instrument_id: str) -> Any:
        """Create and subscribe a Redis Pub/Sub reader for one canonical quote."""
        self._canonical_id(canonical_instrument_id)
        factory = getattr(self._redis, "pubsub", None)
        if not callable(factory):
            raise TypeError("redis_client must provide pubsub()")
        pubsub = factory()
        try:
            await pubsub.subscribe(self.channel_for(canonical_instrument_id))
        except Exception:
            close = getattr(pubsub, "aclose", None) or getattr(pubsub, "close", None)
            if callable(close):
                result = close()
                if hasattr(result, "__await__"):
                    await result
            raise
        return pubsub


__all__ = ("BiquoteQuoteRelay",)
