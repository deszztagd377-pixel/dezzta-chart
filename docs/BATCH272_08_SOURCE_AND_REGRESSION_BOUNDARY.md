# Batch 272 — Source and regression boundary

The code-bearing changes in this batch:
1. Rename the heartbeat helper parameter from `ttl_ms` to `heartbeat_interval_ms`.
2. Clarify in its docstring and validation message that the value controls heartbeat cadence, not lease lifetime.
3. Enforce integer/non-boolean bounds of 5,000–120,000 ms.
4. Add direct boundary and invalid-input regression tests.

No provider activation, production endpoint configuration, or production deployment was performed. The CI result validates this exact source/test commit only.
