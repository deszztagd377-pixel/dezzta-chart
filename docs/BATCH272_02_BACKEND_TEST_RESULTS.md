# Batch 272 — Backend test result

Exact HEAD: `c042cbd3d713f5a085f17c88f739d87e4fed4d84`  
Workflow: #48073037626

Backend pytest result from the job log:

- 1,658 passed
- 1 skipped
- 12 warnings
- Duration: 91.25 seconds

The skipped test is `tests/test_shared_guard_tls_integration.py:24`, because the isolated Redis TLS CI fixture is not configured in that pytest process. A separate workflow step starts and exercises an isolated Redis TLS fixture; that separate result must not be misreported as the skipped pytest test running.

The test count is source-level/CI evidence, not proof of live production Redis topology.
