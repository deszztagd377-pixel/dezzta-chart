# 266.10 — Stop Confirmation Before Lease Release

**GREEN — lifecycle source sequence inspected; fencing remains open.**

- Files: `backend/app/main.py`, `backend/app/provider.py`.
- Lifecycle retries an unconfirmed stop even if the local started flag is false.
- Lease release requires provider state disconnected and no `source_stop_unconfirmed` detail.
- Graceful shutdown attempts provider stop before stopping heartbeat and closing the shared guard.
- Focused tests cover stop retry and no restart before confirmation.
- This does not establish upstream fencing or cross-replica OFF ACK.
