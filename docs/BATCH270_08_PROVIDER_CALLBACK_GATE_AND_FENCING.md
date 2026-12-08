# Batch 270.08 — Provider Callback Gate and Upstream Fencing

**GREEN — late-callback regression; YELLOW — strict external single-owner fencing.**

ProviderManager closes its active callback gate before cancelling lifecycle tasks and beginning source shutdown. The exact-HEAD regression proves a retained callback invoked after stop does not enqueue another record.

Existing lifecycle behavior retains the source handle when shutdown is unconfirmed and blocks a successor start until a later stop retry confirms shutdown.

Still open: the Redis provider lease is TTL-based, not an upstream fencing token. A paused process may retain an already-open upstream socket after lease expiry. Do not claim strict production exclusivity until an enforceable external/relay fencing mechanism is implemented and tested.
