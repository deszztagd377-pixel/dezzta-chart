import json

import pytest

from app.providers.biquote_signalr import (
    BiquoteTick,
    parse_biquote_tick,
    parse_signalr_frames,
)


def test_parse_signalr_json_records():
    frames = parse_signalr_frames('{"type":6}\x1e{"type":1,"target":"ReceiveTick","arguments":[]}\x1e')
    assert frames == [
        {"type": 6},
        {"type": 1, "target": "ReceiveTick", "arguments": []},
    ]


def test_parse_signalr_rejects_non_object_and_invalid_json():
    with pytest.raises(ValueError):
        parse_signalr_frames('[]\x1e')
    with pytest.raises(json.JSONDecodeError):
        parse_signalr_frames('{broken\x1e')
    with pytest.raises(TypeError):
        parse_signalr_frames(b'{"type":6}\x1e')


def test_parse_biquote_tick_uses_midpoint_and_preserves_source_timestamp():
    tick = parse_biquote_tick({
        "symbol": "EURUSD",
        "bid": 1.08,
        "ask": 1.10,
        "timestamp": "2026-02-24T10:30:00Z",
    })
    assert tick == BiquoteTick(
        symbol="EURUSD",
        bid=1.08,
        ask=1.10,
        mid=1.09,
        timestamp=1_771_929_000,
    )


@pytest.mark.parametrize("payload", [
    None,
    [],
    {"symbol": "EURUSD", "bid": True, "ask": 1.1, "timestamp": 1_765_000_000},
    {"symbol": "EURUSD", "bid": 1.2, "ask": 1.1, "timestamp": 1_765_000_000},
    {"symbol": "EURUSD", "bid": float("nan"), "ask": 1.1, "timestamp": 1_765_000_000},
    {"symbol": "EURUSD", "bid": 1.0, "ask": 1.1, "timestamp": True},
    {"symbol": "EURUSD", "bid": 1.0, "ask": 1.1, "timestamp": "2026-02-24T10:30:00"},
    {"symbol": "EURUSD", "bid": 1.0, "ask": 1.1, "timestamp": "not-a-date"},
    {"symbol": "bad symbol", "bid": 1.0, "ask": 1.1, "timestamp": 1_765_000_000},
])
def test_parse_biquote_tick_fails_closed(payload):
    with pytest.raises((TypeError, ValueError)):
        parse_biquote_tick(payload)
