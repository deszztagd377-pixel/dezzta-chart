import json
import logging

import pytest

from app.alert_operations import LocalAlertReporter


def test_local_reporter_emits_one_sanitized_attention_alert_per_state(caplog):
    logger = logging.getLogger("test.dezzta.alert_operations.batch")
    reporter = LocalAlertReporter(logger)

    with caplog.at_level(logging.WARNING, logger=logger.name):
        reporter.report_batch(
            claimed=1, delivered=0, retry_scheduled=1,
            terminal_failed=0, lease_lost=0,
        )
        reporter.report_batch(
            claimed=3, delivered=0, retry_scheduled=2,
            terminal_failed=0, lease_lost=0,
        )
        reporter.report_batch(
            claimed=1, delivered=0, retry_scheduled=0,
            terminal_failed=1, lease_lost=0,
        )

    records = [json.loads(record.message) for record in caplog.records]
    assert len(records) == 2
    assert records[0]["event"] == "alert_delivery_attention"
    assert records[0]["retry_scheduled"] == 1
    assert records[1]["terminal_failed"] == 1
    serialized = " ".join(record.message for record in caplog.records)
    assert "owner_id" not in serialized
    assert "registration_token" not in serialized
    assert "provider_payload" not in serialized


def test_local_reporter_emits_recovery_only_after_degraded_state(caplog):
    logger = logging.getLogger("test.dezzta.alert_operations.recovery")
    reporter = LocalAlertReporter(logger)

    with caplog.at_level(logging.INFO, logger=logger.name):
        reporter.report_batch(
            claimed=0, delivered=0, retry_scheduled=0,
            terminal_failed=0, lease_lost=0,
        )
        assert caplog.records == []
        reporter.report_batch(
            claimed=1, delivered=0, retry_scheduled=0,
            terminal_failed=1, lease_lost=0,
        )
        reporter.report_batch(
            claimed=0, delivered=0, retry_scheduled=0,
            terminal_failed=0, lease_lost=0,
        )

    records = [json.loads(record.message) for record in caplog.records]
    assert [record["event"] for record in records] == [
        "alert_delivery_attention", "alert_delivery_recovered"
    ]


def test_local_reporter_sanitizes_and_deduplicates_worker_errors(caplog):
    logger = logging.getLogger("test.dezzta.alert_operations.errors")
    reporter = LocalAlertReporter(logger)
    error = RuntimeError("secret token and provider response must never be logged")

    with caplog.at_level(logging.ERROR, logger=logger.name):
        reporter.report_error(error)
        reporter.report_error(error)

    assert len(caplog.records) == 1
    record = json.loads(caplog.records[0].message)
    assert record == {
        "error_code": "RuntimeError",
        "event": "alert_delivery_worker_error",
        "state": "error",
    }
    assert "secret token" not in caplog.records[0].message


@pytest.mark.parametrize("value", [-1, True, 1.5, "1"])
def test_local_reporter_rejects_invalid_counters(value):
    reporter = LocalAlertReporter(logging.getLogger("test.dezzta.alert_operations.invalid"))
    with pytest.raises(ValueError):
        reporter.report_batch(
            claimed=value, delivered=0, retry_scheduled=0,
            terminal_failed=0, lease_lost=0,
        )


def test_local_reporter_recovers_after_worker_error_without_leaking_details(caplog):
    logger = logging.getLogger("test.dezzta.alert_operations.error_recovery")
    reporter = LocalAlertReporter(logger)
    secret_message = "private provider response and credential material"

    with caplog.at_level(logging.INFO, logger=logger.name):
        reporter.report_error(RuntimeError(secret_message))
        reporter.report_batch(
            claimed=0, delivered=0, retry_scheduled=0,
            terminal_failed=0, lease_lost=0,
        )

    records = [json.loads(record.message) for record in caplog.records]
    assert [record["event"] for record in records] == [
        "alert_delivery_worker_error", "alert_delivery_recovered"
    ]
    assert records[0]["error_code"] == "RuntimeError"
    assert records[1] == {
        "event": "alert_delivery_recovered",
        "state": "healthy",
    }
    assert secret_message not in " ".join(record.message for record in caplog.records)


def test_degraded_incident_write_is_retried_without_duplicate_attention_logs(caplog):
    class FlakyStore:
        def __init__(self):
            self.calls = 0

        def record_incident(self, **fields):
            self.calls += 1
            if self.calls == 1:
                raise RuntimeError("private database detail must not be logged")

    logger = logging.getLogger("test.dezzta.alert_operations.retry_write")
    store = FlakyStore()
    reporter = LocalAlertReporter(logger, incident_store=store)
    batch = dict(claimed=1, delivered=0, retry_scheduled=1, terminal_failed=0, lease_lost=0)

    with caplog.at_level(logging.WARNING, logger=logger.name):
        reporter.report_batch(**batch)
        reporter.report_batch(**batch)

    assert store.calls == 2
    assert sum('"event":"alert_delivery_attention"' in r.message for r in caplog.records) == 1
    assert any('"event":"incident_journal_write_failed"' in r.message for r in caplog.records)
    assert "private database detail" not in " ".join(r.message for r in caplog.records)


def test_recovery_resolution_is_retried_until_the_incident_journal_confirms(caplog):
    class FlakyStore:
        def __init__(self):
            self.resolve_calls = 0

        def record_incident(self, **fields):
            return None

        def resolve_category(self, category):
            self.resolve_calls += 1
            if self.resolve_calls == 1:
                raise RuntimeError("private resolution detail")
            return 1

    logger = logging.getLogger("test.dezzta.alert_operations.retry_recovery")
    store = FlakyStore()
    reporter = LocalAlertReporter(logger, incident_store=store)
    degraded = dict(claimed=1, delivered=0, retry_scheduled=0, terminal_failed=1, lease_lost=0)
    healthy = dict(claimed=0, delivered=0, retry_scheduled=0, terminal_failed=0, lease_lost=0)

    with caplog.at_level(logging.INFO, logger=logger.name):
        reporter.report_batch(**degraded)
        reporter.report_batch(**healthy)
        assert not any('"event":"alert_delivery_recovered"' in r.message for r in caplog.records)
        reporter.report_batch(**healthy)

    assert store.resolve_calls == 2
    assert sum('"event":"alert_delivery_recovered"' in r.message for r in caplog.records) == 1
    assert "private resolution detail" not in " ".join(r.message for r in caplog.records)


def test_worker_error_incident_write_retries_for_the_same_error(caplog):
    class FlakyStore:
        def __init__(self):
            self.calls = 0

        def record_incident(self, **fields):
            self.calls += 1
            if self.calls == 1:
                raise RuntimeError("secret storage error")

    logger = logging.getLogger("test.dezzta.alert_operations.retry_worker_error")
    store = FlakyStore()
    reporter = LocalAlertReporter(logger, incident_store=store)
    error = RuntimeError("sensitive provider payload")

    with caplog.at_level(logging.ERROR, logger=logger.name):
        reporter.report_error(error)
        reporter.report_error(error)

    assert store.calls == 2
    assert sum('"event":"alert_delivery_worker_error"' in r.message for r in caplog.records) == 1
    assert "sensitive provider payload" not in " ".join(r.message for r in caplog.records)
    assert "secret storage error" not in " ".join(r.message for r in caplog.records)
