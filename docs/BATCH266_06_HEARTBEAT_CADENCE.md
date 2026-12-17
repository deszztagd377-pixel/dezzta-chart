# 266.06 — Independent Provider Lease Heartbeat

**GREEN — source implementation inspected; exact-head regression pending.**

- File: `backend/app/main.py`.
- Heartbeat runs in its own asyncio task, independent of the 10-second Server Master poll.
- For a 45,000 ms lease, configured maximum renewal cadence is 15 seconds (TTL/3).
- Unconfirmed renewal marks ownership lost and wakes lifecycle reconciliation.
- Regression: `test_provider_lease_heartbeat_renews_independently_during_slow_start`; workflow #48014887170 pending.
