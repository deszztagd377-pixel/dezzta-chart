# Batch 271.05 — Provider Claim State Machine and Operational Semantics

The provider-owner claim has four important states:

1. **Unclaimed:** no local claim; provider start is not permitted until SET NX succeeds.
2. **Claimed:** this instance holds the random token stored in Redis; provider lifecycle may proceed subject to Server Master state.
3. **Lost / uncertain:** token comparison fails or a Redis operation times out. Local ownership is invalidated immediately; lifecycle reconciliation must stop the provider and fail closed.
4. **Released:** provider shutdown has been confirmed, then the matching token is removed with an atomic comparison-and-delete operation.

The claim has no TTL. A process crash therefore leaves a stale claim rather than silently authorizing a successor. This is a deliberate safety-versus-availability trade-off.

**Recovery rule:** never delete a stale claim merely because its owner process is absent from a registry. First establish that the old upstream session is stopped. If that cannot be established, keep the claim and keep the provider OFF. A release is permitted only after confirmed stop and only if the Redis value still matches the original token.

**Heartbeat math:** the current production recheck interval is 15 seconds. At one active owner this is approximately 5,760 ownership rechecks per 24-hour day, excluding retries and all other Redis traffic. This is a control-plane estimate, not a total usage forecast.
