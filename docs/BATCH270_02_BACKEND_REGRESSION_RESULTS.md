# Batch 270.02 — Backend Regression Results

**GREEN — exact-HEAD backend regression suite.**

Result: **1,656 passed, 1 skipped, 12 warnings, 92.20 seconds**.

The new HEAD test `test_late_provider_callbacks_are_fenced_after_shutdown_begins` retains a provider callback, accepts one record, stops ProviderManager, then invokes the retained callback from a worker thread and asserts that ingestion receives no second record.

The skipped test is `tests/test_shared_guard_tls_integration.py:23`; its own pytest process reports that the isolated TLS fixture was not configured. Separate TLS fixture checks are documented in 03.

This is automated lifecycle regression evidence, not a real upstream session or production soak.
