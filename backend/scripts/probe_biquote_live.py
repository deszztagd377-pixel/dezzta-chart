"""One-shot smoke probe against the real BIQUOTE SignalR source.

Run from backend/: PYTHONPATH=. python scripts/probe_biquote_live.py --symbol EURUSD
This command never uses fixtures, REST polling, or generated market values.
"""
from __future__ import annotations

import argparse
import asyncio
import json
from datetime import datetime, timezone

from app.providers.biquote_signalr import BiquoteSignalRAdapter, BiquoteTick


async def probe(symbol: str, timeout_seconds: float) -> dict[str, object]:
    adapter = BiquoteSignalRAdapter()
    received: asyncio.Queue[BiquoteTick] = asyncio.Queue(maxsize=1)

    def on_tick(tick: BiquoteTick) -> None:
        if received.empty():
            received.put_nowait(tick)

    subscription = None
    try:
        subscription = await adapter.acquire(symbol, on_tick)
        tick = await asyncio.wait_for(received.get(), timeout=timeout_seconds)
        received_at = datetime.now(timezone.utc)
        provider_time = datetime.fromtimestamp(tick.timestamp, timezone.utc)
        age_seconds = max(0.0, (received_at - provider_time).total_seconds())
        return {
            "status": "tick_received",
            "transport": "BIQUOTE SignalR",
            "symbol": tick.symbol,
            "bid": tick.bid,
            "ask": tick.ask,
            "mid": tick.mid,
            "providerTimestamp": provider_time.isoformat(),
            "receivedAt": received_at.isoformat(),
            "providerQuoteAgeSeconds": round(age_seconds, 3),
            "isFreshWithinFiveMinutes": age_seconds <= 300,
        }
    finally:
        if subscription is not None:
            await subscription.release()
        await adapter.close()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Verify one real BIQUOTE SignalR tick reaches this backend."
    )
    parser.add_argument("--symbol", default="EURUSD", help="Canonical BIQUOTE symbol (default: EURUSD)")
    parser.add_argument(
        "--timeout",
        type=float,
        default=60.0,
        help="Seconds to wait for a provider tick after Subscribe is acknowledged (5-120; default: 60)",
    )
    args = parser.parse_args()
    if not 5 <= args.timeout <= 120:
        parser.error("--timeout must be between 5 and 120 seconds")

    try:
        result = asyncio.run(probe(args.symbol.strip().upper(), args.timeout))
    except asyncio.TimeoutError:
        print(json.dumps({
            "status": "no_tick_before_timeout",
            "symbol": args.symbol.strip().upper(),
            "note": "No ReceiveTick event arrived in the selected window; this is not proof of a live feed.",
        }, indent=2))
        return 2
    except Exception as exc:
        print(json.dumps({
            "status": "connection_or_subscription_failed",
            "errorType": type(exc).__name__,
        }, indent=2))
        return 3

    print(json.dumps(result, indent=2))
    return 0 if result["status"] == "tick_received" else 4


if __name__ == "__main__":
    raise SystemExit(main())
