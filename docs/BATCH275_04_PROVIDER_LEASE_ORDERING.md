# Batch 275-04 — Provider ownership and ordering

The Redis provider-owner claim remains persistent and token-checked. It has no TTL by design: a process pause must not silently expire ownership while an upstream socket may still exist.

Batch 275 does not change claim acquisition, renewal, release, heartbeat cadence, or the one-provider-owner policy. It adds a shared Server Master authorization read after the ownership operation.

Shutdown ordering remains unchanged: close/fence callbacks, request upstream stop, require confirmed shutdown, and only then release the persistent owner claim. If shutdown cannot be confirmed, retain the claim and fail closed.

AOF restart fixture evidence is not Redis replica-failover fencing. The persistent claim is not a provider-native fencing token, and Redis acknowledged-write loss remains an open production acceptance item.
