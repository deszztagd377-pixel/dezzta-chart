# Batch 272 — Provider claim heartbeat cadence

The source cleanup distinguishes heartbeat cadence from lease lifetime. The helper argument is `heartbeat_interval_ms`; it does not define a Redis TTL.

Validated values include:
- 5,000 ms → approximately 1.667 seconds
- 9,000 ms → 3 seconds
- 45,000 ms → 15 seconds
- 120,000 ms → 15 seconds (maximum cadence)

The test rejects boolean, below-minimum, above-maximum, float, string, and null inputs. Accepted range is integer milliseconds from 5,000 through 120,000 inclusive, excluding booleans.

The persistent provider-owner claim remains non-expiring. Heartbeat cadence must never be described as automatic claim expiry or crash recovery.
