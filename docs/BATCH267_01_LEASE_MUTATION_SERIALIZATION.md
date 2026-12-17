# Batch 267.01 — Provider Lease Mutation Serialization

**Implemented in source; exact-head CI pending.**

The lifecycle poller and independent heartbeat both mutate the same Redis provider-owner lease. Their network operations now share a dedicated asyncio lock. The lock is intentionally not held across `provider.start()`, preserving independent renewal during slow SDK startup. The lock also serializes confirmed release against heartbeat renewal.

Verification added: `test_provider_lease_redis_mutations_are_serialized_with_heartbeat`, using delayed Redis eval calls and asserting maximum concurrent lease mutations is exactly one.
