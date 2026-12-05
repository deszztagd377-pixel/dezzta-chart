"""Contract test for the local-only full-cardinality metrics benchmark."""
import json
from pathlib import Path
import subprocess
import sys


def test_metrics_collector_benchmark_measures_full_cardinality_at_one_four_and_sixteen_workers():
    backend_dir = Path(__file__).resolve().parents[1]
    script = backend_dir / "scripts" / "benchmark_metrics_collector.py"
    result = subprocess.run(
        [sys.executable, str(script), "--flushes-per-worker", "2"],
        cwd=backend_dir,
        check=True,
        capture_output=True,
        text=True,
        timeout=120,
    )
    report = json.loads(result.stdout)
    assert report["benchmark"] == "sqlite_metrics_collector_full_cardinality_local_synthetic"
    assert report["data_source"] == "synthetic_operational_counters_only_not_market_data"
    assert report["declared_logical_series"] == 899
    assert report["request_series"] == 762
    assert report["latency_series"] == 127
    assert report["websocket_series"] == 10
    assert report["snapshot_payload_bytes"] <= report["snapshot_payload_limit_bytes"]
    assert [case["workers"] for case in report["cases"]] == [1, 4, 16]
    for case in report["cases"]:
        assert case["successful_flushes"] == case["workers"] * 2
        assert case["worker_count_verified"] == case["workers"]
        assert case["logical_series_verified"] == 899
        assert case["logical_series_expected"] == 899
        assert case["aggregated_request_count_verified"] == case["workers"] * 2
        assert case["sqlite_integrity"] == "ok"
        assert case["flush_latency"]["samples"] == case["workers"] * 2
        assert case["writer_lock_wait"]["samples"] == case["workers"] * 2
        assert case["transaction_body_and_commit"]["samples"] == case["workers"] * 2
        assert case["peak_file_sizes_bytes"]["total"] > 0
        assert case["post_checkpoint_file_sizes_bytes"]["database"] > 0

    process_staggered = report["process_staggered_case"]
    assert process_staggered["worker_type"] == "production_startup_phase_staggered_os_processes"
    assert process_staggered["workers"] == 16
    assert process_staggered["successful_flushes"] == 32
    assert process_staggered["worker_count_verified"] == 16
    assert process_staggered["logical_series_verified"] == 899
    assert process_staggered["logical_series_expected"] == 899
    assert process_staggered["aggregated_request_count_verified"] == 32
    assert process_staggered["sqlite_integrity"] == "ok"
    assert process_staggered["flush_latency"]["samples"] == 32
    assert process_staggered["writer_lock_wait"]["samples"] == 32
    assert process_staggered["transaction_body_and_commit"]["samples"] == 32
    assert len(process_staggered["startup_phase_delays_seconds"]) == 16
    assert all(0 <= delay <= 14 for delay in process_staggered["startup_phase_delays_seconds"])
    assert process_staggered["production_flush_interval_seconds"] == 15

    staggered = report["startup_staggered_case"]
    assert staggered["worker_type"] == "production_startup_phase_staggered_threads"
    assert staggered["workers"] == 16
    assert staggered["successful_flushes"] == 32
    assert staggered["worker_count_verified"] == 16
    assert staggered["logical_series_verified"] == 899
    assert staggered["aggregated_request_count_verified"] == 32
    assert staggered["sqlite_integrity"] == "ok"
    assert staggered["flush_latency"]["samples"] == 32
    assert staggered["writer_lock_wait"]["samples"] == 32
    assert staggered["transaction_body_and_commit"]["samples"] == 32
    assert len(staggered["startup_phase_delays_seconds"]) == 16
    assert all(0 <= delay <= 14 for delay in staggered["startup_phase_delays_seconds"])
    assert staggered["production_flush_interval_seconds"] == 15

    process_case = report["process_case"]
    assert process_case["worker_type"] == "separate_os_processes"
    assert process_case["workers"] == 16
    assert process_case["successful_flushes"] == 32
    assert process_case["worker_count_verified"] == 16
    assert process_case["logical_series_verified"] == 899
    assert process_case["logical_series_expected"] == 899
    assert process_case["aggregated_request_count_verified"] == 32
    assert process_case["sqlite_integrity"] == "ok"
    assert process_case["flush_latency"]["samples"] == 32
    assert process_case["writer_lock_wait"]["samples"] == 32
    assert process_case["transaction_body_and_commit"]["samples"] == 32
