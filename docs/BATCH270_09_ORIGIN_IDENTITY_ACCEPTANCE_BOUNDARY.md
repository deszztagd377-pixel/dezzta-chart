# Batch 270.09 — Origin and Identity Acceptance Boundary

**GREEN — inspected source contracts; YELLOW — live environment E2E.**

Inspected source shows:
- Worker exposes a fixed route/method set and requires an HTTPS-shaped configured origin;
- credential query parameters are rejected;
- ticket issuance checks Origin against configured allowed origins;
- the market-data WebSocket handler checks Origin and consumes a purpose-bound ticket;
- Firebase Admin ID-token verification requests `check_revoked=True`;
- the owner Server Master route checks the verified principal against the configured owner UID.

Still open: configured real Firebase project, owner/revocation E2E, Android token lifecycle, public WSS origin, and actual HTTP 101 handshake. Source inspection and mocked tests are not production acceptance.
