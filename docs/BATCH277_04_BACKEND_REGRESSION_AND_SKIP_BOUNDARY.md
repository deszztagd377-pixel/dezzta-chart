# Batch 277 — backend regression evidence and skip boundary

Status: GREEN for the executed backend pytest suite; one integration case remains unexecuted in that invocation.

Exact-head CI reported:
- 1,663 passed
- 1 skipped
- 12 warnings
- Runtime: 92.05 seconds

The skipped test was `tests/test_shared_guard_tls_integration.py:24`, because the isolated Redis TLS CI fixture was not configured for that pytest invocation. The workflow separately executed its Redis TLS fixture/CA/hostname checks successfully.

Do not describe the skipped pytest case as passed. The separate fixture step and the skipped integration test are distinct evidence items.
