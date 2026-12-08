# 266.04 — Provider Lease Acquisition

**GREEN — source contract inspected; production exclusivity open.**

- File: `backend/app/websocket_provider_lease.py`.
- Acquisition uses Redis `SET NX PX`, a random per-instance token and bounded TTL.
- Ordinary competing replicas cannot both acquire the same valid lease key.
- Six focused tests exist for acquisition, stale tokens, outages, loss and release.
- This is a coordination lease, not an upstream fencing token; paused-process split brain is not ruled out.
