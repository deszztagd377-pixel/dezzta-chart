"""Canonical OHLCV identity contract shared by WebSocket ticket issuance and use."""
from __future__ import annotations

import re
from typing import Any

_CANONICAL_UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$", re.IGNORECASE)

_SERIES_FIELDS = (
    "provider", "dataset", "publisherId", "instrumentId", "seriesType",
    "rawSymbol", "timeframe", "bucketPolicy", "calendarId", "calendarVersion",
    "canonicalInstrumentId",
)


def normalize_ohlcv_ticket_identity(value: Any) -> dict[str, object]:
    """Validate and normalize the exact series identity bound to a ticket."""
    if not isinstance(value, dict) or set(value) != set(_SERIES_FIELDS):
        raise ValueError("An exact canonical OHLCV ticket identity is required.")
    provider = value["provider"]
    dataset = value["dataset"]
    publisher_id = value["publisherId"]
    instrument_id = value["instrumentId"]
    series_type = value["seriesType"]
    raw_symbol = value["rawSymbol"]
    timeframe = value["timeframe"]
    bucket_policy = value["bucketPolicy"]
    calendar_id = value["calendarId"]
    calendar_version = value["calendarVersion"]
    canonical_id = value["canonicalInstrumentId"]
    if not isinstance(provider, str) or not provider or provider != provider.lower() or len(provider) > 32:
        raise ValueError("Invalid canonical OHLCV provider.")
    if not isinstance(dataset, str) or not dataset or len(dataset) > 64:
        raise ValueError("Invalid canonical OHLCV dataset.")
    if not isinstance(publisher_id, int) or isinstance(publisher_id, bool) or publisher_id <= 0:
        raise ValueError("Invalid canonical OHLCV publisher.")
    if not isinstance(instrument_id, int) or isinstance(instrument_id, bool) or instrument_id <= 0:
        raise ValueError("Invalid canonical OHLCV instrument.")
    if series_type != "contract":
        raise ValueError("Unsupported canonical OHLCV series type.")
    if not isinstance(raw_symbol, str) or not raw_symbol or len(raw_symbol) > 128:
        raise ValueError("Invalid canonical OHLCV raw symbol.")
    if not isinstance(timeframe, str) or not timeframe or len(timeframe) > 16:
        raise ValueError("Invalid canonical OHLCV timeframe.")
    if bucket_policy not in ("UTC_LEGACY", "UTC_FIXED_V1", "CME_SESSION_V1"):
        raise ValueError("Unsupported canonical OHLCV bucket policy.")
    if not isinstance(calendar_id, str) or len(calendar_id) > 128:
        raise ValueError("Invalid canonical OHLCV calendar identifier.")
    if not isinstance(calendar_version, str) or len(calendar_version) > 64:
        raise ValueError("Invalid canonical OHLCV calendar version.")
    if not isinstance(canonical_id, str) or not _CANONICAL_UUID_RE.fullmatch(canonical_id):
        raise ValueError("Invalid canonical instrument identifier.")
    return {
        "provider": provider, "dataset": dataset, "publisherId": publisher_id,
        "instrumentId": instrument_id, "seriesType": series_type,
        "rawSymbol": raw_symbol, "timeframe": timeframe,
        "bucketPolicy": bucket_policy, "calendarId": calendar_id,
        "calendarVersion": calendar_version, "canonicalInstrumentId": canonical_id.lower(),
    }
