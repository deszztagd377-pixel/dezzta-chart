# Batch 275-01 — Final Server Master pre-start revalidation

## Scope
Close the remaining bounded stale-intent window where the production lifecycle reads shared Server Master ON, then waits for Redis provider-ownership acquisition before opening the upstream socket.

## Change
- Re-read shared Server Master state after provider ownership acquisition and immediately before the normal provider start.
- Apply the same final revalidation when recovering from an unconfirmed prior stop.
- Fail closed on unavailable, malformed, disabled, or non-shared production control state.
- Leave the existing provider lease and shutdown-confirmation semantics unchanged.

## Verification contract
The regression fixture flips Server Master OFF from the Redis lease-acquisition operation. The provider must never start, and the OFF reconciliation must release the unused claim only after the disconnected state is confirmed.

## Boundary
This reduces the stale-intent window but is not a distributed atomic transaction between the control key and an external provider socket. A control mutation can still occur after the final Redis read; strict global fencing needs a provider-enforced fencing token or a transactional control/lease protocol. Public WSS, live provider frames, Redis failover, Firebase, Android, and production quota remain separate acceptance gates.

## Cost boundary
Source/tests only. No Cloudflare deployment, Worker/DO creation, paid service, provider activation, Vercel deployment, or billing mutation.
