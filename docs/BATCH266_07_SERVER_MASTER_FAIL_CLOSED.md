# 266.07 — Server Master Fail-Closed Gate

**GREEN — source contract inspected; global OFF acknowledgement open.**

- Files: `backend/app/main.py`, `backend/app/websocket_server_control.py`.
- Production start requires enabled state and `scope == shared`.
- Missing/malformed/disabled/shared-control outage is treated as OFF.
- Process-local control is explicitly non-production.
- Existing focused tests cover scope, startup OFF, socket drain and control outage.
- No evidence yet that every replica ACKs OFF for the same revision.
