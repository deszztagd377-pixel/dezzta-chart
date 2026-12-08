"""Synthetic-only benchmark for durable OHLCV ACK receipts plus Redis TLS leases.

Run from the backend directory while the isolated Redis TLS fixture is active:
    python scripts/benchmark_ohlcv_ack.py --acks-per-consumer 250 --consumers 4

This measures the SQLite receipt commit followed by the token-checked Redis lease
renewal used by the ACK path. It does not measure WebSocket transport, provider
ingestion, or production-host performance. All identifiers and events are synthetic.
"""
from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
import platform
import sqlite3
import statistics
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.ohlcv_consumer_receipts import SQLiteOhlcvConsumerReceiptStore
from app.ohlcv_redis_ack_lease import RedisOhlcvAckConsumerLease
from app.shared_guard import RedisSharedGuard


def _positive_int(value: str) -> int:
    try:
        parsed = int(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("must be an integer") from exc
    if parsed < 1:
        raise argparse.ArgumentTypeError("must be greater than zero")
    return parsed


def _percentile(samples_ms: list[float], percentile: float) -> float:
    if not samples_ms:
        return 0.0
    ordered = sorted(samples_ms)
    rank = max(1, int(percentile * len(ordered) + 0.9999999999))
    return round(ordered[min(rank - 1, len(ordered) - 1)], 6)


def _summary(samples_ms: list[float]) -> dict[str, float | int]:
    return {
        "samples": len(samples_ms),
        "p50_ms": _percentile(samples_ms, 0.50),
        "p95_ms": _percentile(samples_ms, 0.95),
        "p99_ms": _percentile(samples_ms, 0.99),
        "mean_ms": round(statistics.fmean(samples_ms), 6) if samples_ms else 0.0,
        "max_ms": round(max(samples_ms), 6) if samples_ms else 0.0,
    }


async def run_benchmark(*, acks_per_consumer: int, consumers: int) -> dict[str, object]:
    if not 1 <= acks_per_consumer <= 5_000:
        raise ValueError("acks_per_consumer must be between 1 and 5000")
    if not 1 <= consumers <= 8:
        raise ValueError("consumers must be between 1 and 8")

    redis_url = os.environ.get("REDIS_TLS_TEST_URL", "")
    ca_path = os.environ.get("REDIS_TLS_TEST_CA", "")
    if not redis_url.startswith("rediss://") or not ca_path or not Path(ca_path).is_file():
        raise RuntimeError("A verified Redis TLS test URL and CA file are required.")

    guard = RedisSharedGuard(redis_url, redis_tls_ca_certs=ca_path)
    await guard.start()
    acquired: list[RedisOhlcvAckConsumerLease] = []
    try:
        with tempfile.TemporaryDirectory(prefix="dezzta-ack-benchmark-") as directory:
            database_path = str(Path(directory) / "ack-receipts.sqlite3")
            store = SQLiteOhlcvConsumerReceiptStore(database_path)
            account_subject = "synthetic-ack-benchmark-account"
            series_key = hashlib.sha256(b"synthetic-ack-benchmark-series").hexdigest()
            leases: list[RedisOhlcvAckConsumerLease] = []
            fences: dict[str, int] = {}

            for index in range(consumers):
                consumer_id = f"ack-benchmark-device-{index + 1}"
                lease = RedisOhlcvAckConsumerLease(
                    guard._redis,
                    account_subject=account_subject,
                    consumer_id=consumer_id,
                    series_key=series_key,
                    ttl_ms=120_000,
                )
                await lease.acquire()
                leases.append(lease)
                # Preserve the production lock order: win Redis exclusivity
                # before allocating and binding the durable SQLite fence.
                fence = store.allocate_fencing_token(
                    account_subject=account_subject,
                    consumer_id=consumer_id,
                    series_key=series_key,
                )
                fences[consumer_id] = fence
                lease.set_fencing_token(fence)
                acquired.append(lease)

            async def run_consumer(index: int, lease: RedisOhlcvAckConsumerLease) -> list[float]:
                consumer_id = f"ack-benchmark-device-{index + 1}"
                stream_id = f"ack-benchmark-stream-{index + 1}"
                samples: list[float] = []
                for sequence in range(1, acks_per_consumer + 1):
                    event_id = f"ack-benchmark-event-{index + 1}-{sequence}"
                    event_digest = hashlib.sha256(event_id.encode("ascii")).hexdigest()
                    started = time.perf_counter_ns()
                    await lease.assert_owned()
                    receipt = await asyncio.to_thread(
                        store.commit_receipt,
                        account_subject=account_subject,
                        consumer_id=consumer_id,
                        series_key=series_key,
                        cursor=sequence,
                        event_id=event_id,
                        event_digest=event_digest,
                        stream_id=stream_id,
                        sequence=sequence,
                        fencing_token=fences[consumer_id],
                    )
                    if receipt.get("accepted") is not True:
                        raise RuntimeError(f"synthetic ACK receipt was not accepted: {receipt}")
                    if not await lease.renew():
                        raise RuntimeError("Redis TLS ACK lease renewal was not confirmed.")
                    samples.append((time.perf_counter_ns() - started) / 1_000_000)
                return samples

            started_all = time.perf_counter_ns()
            consumer_samples = await asyncio.gather(*[
                run_consumer(index, lease) for index, lease in enumerate(leases)
            ])
            wall_seconds = (time.perf_counter_ns() - started_all) / 1_000_000_000
            all_samples = [sample for samples in consumer_samples for sample in samples]
            total_acks = acks_per_consumer * consumers

            receipts_verified = 0
            for index in range(consumers):
                consumer_id = f"ack-benchmark-device-{index + 1}"
                receipt = store.get_receipt(
                    account_subject=account_subject,
                    consumer_id=consumer_id,
                    series_key=series_key,
                )
                if (
                    receipt is None
                    or receipt["committed_cursor"] != str(acks_per_consumer)
                    or receipt["sequence"] != acks_per_consumer
                    or receipt["receipt_version"] != acks_per_consumer
                    or receipt["fencing_token"] != fences[consumer_id]
                ):
                    raise RuntimeError(f"durable receipt verification did not match: {consumer_id}")
                receipts_verified += 1

            with sqlite3.connect(database_path, timeout=10.0) as db:
                integrity = db.execute("PRAGMA integrity_check").fetchone()
                if integrity is None or integrity[0] != "ok":
                    raise RuntimeError(f"SQLite integrity check did not return ok: {integrity}")
                receipt_rows = int(db.execute(
                    "SELECT COUNT(*) FROM ohlcv_consumer_receipts"
                ).fetchone()[0])
                fence_rows = int(db.execute(
                    "SELECT COUNT(*) FROM ohlcv_consumer_fence_counters"
                ).fetchone()[0])
                db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()

            if receipt_rows != consumers or fence_rows != consumers:
                raise RuntimeError(
                    f"SQLite row verification mismatch: receipts={receipt_rows}, fences={fence_rows}"
                )

            return {
                "data_source": "synthetic_only_not_market_data",
                "benchmark": "sqlite_durable_ack_receipt_plus_redis_tls_lease_renewal",
                "github_sha": os.environ.get("GITHUB_SHA", "local"),
                "python_version": platform.python_version(),
                "sqlite_version": sqlite3.sqlite_version,
                "redis_transport": "rediss",
                "tls_ca_validation": "required",
                "consumers": consumers,
                "acks_per_consumer": acks_per_consumer,
                "total_acks": total_acks,
                "lease_renewals_confirmed": total_acks,
                "receipts_verified": receipts_verified,
                "receipt_rows": receipt_rows,
                "fence_rows": fence_rows,
                "sqlite_integrity": "ok",
                "wall_seconds": round(wall_seconds, 6),
                "throughput_acks_per_second": round(total_acks / wall_seconds, 3) if wall_seconds > 0 else 0.0,
                "ack_commit_and_lease_renewal_latency": _summary(all_samples),
                "per_consumer_latency": [
                    {"consumer": index + 1, **_summary(samples)}
                    for index, samples in enumerate(consumer_samples)
                ],
            }
    finally:
        release_results = []
        for lease in acquired:
            try:
                release_results.append(await lease.release())
            except Exception:
                release_results.append(False)
        await guard.close()
        if release_results and not all(release_results):
            raise RuntimeError("One or more synthetic ACK benchmark leases could not be released.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--acks-per-consumer", type=_positive_int, default=250)
    parser.add_argument("--consumers", type=_positive_int, default=4)
    args = parser.parse_args()
    report = asyncio.run(run_benchmark(
        acks_per_consumer=args.acks_per_consumer,
        consumers=args.consumers,
    ))
    print(json.dumps(report, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
