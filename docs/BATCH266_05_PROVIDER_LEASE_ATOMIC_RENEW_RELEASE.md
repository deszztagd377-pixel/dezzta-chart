# 266.05 — Atomic Lease Renewal and Release

**GREEN — source contract inspected; exact-head CI pending.**

- File: `backend/app/websocket_provider_lease.py`.
- Redis Lua scripts compare the stored token before PEXPIRE or DEL.
- Stale owners cannot renew or delete a successor's lease.
- Renewal mismatch marks ownership lost; Redis uncertainty is not interpreted as a successful renewal.
- This protects lease-key mutation, not an already-open upstream socket.
