# DEZZTA CHART public WSS foundation

Standalone public `workers.dev` transport candidate. It does not proxy to the legacy ingress and does not generate synthetic or market data.

## Required configuration
- Set `FIREBASE_PROJECT_ID` to the Firebase project used by the app.
- Replace `ALLOWED_ORIGINS` with exact production app origins before ticket issuance or WebSocket upgrades.
- Keep Workers Paid disabled. Do not deploy until Free-plan request and Durable Object write budgets are reviewed.
- The `ACCOUNT_SESSION` SQLite Durable Object binding and migration are declared in `wrangler.jsonc`.

## Browser-compatible protocol
1. Client obtains a Firebase ID token from the existing Firebase Auth session.
2. Client calls `POST /v1/auth/websocket-ticket` with the Firebase token in the Authorization header.
3. The response includes a short-lived one-time ticket and the Firebase UID.
4. Client opens `wss://<worker-subdomain>.workers.dev/ws/market-data` offering WebSocket subprotocols `dezzta.v1` and `dezzta-ticket.<base64url(uid)>.<ticket>`. The handshake does not require a custom Authorization header, which the browser WebSocket API cannot set.
5. The ticket is hashed in the account Durable Object, expires after 30 seconds, and is consumed once. One active connection per account is enforced by replacing the prior socket.

## Explicit readiness boundary
The transport can establish an authenticated account session, but it does not yet provide market data. Until a separately reviewed, legally authorized, zero-cost provider adapter is implemented, the socket reports `provider_not_configured`. It never labels fixture data as live.

Not yet complete: provider adapter and rights verification, entitlement/revocation integration, full protocol replay/snapshot/ACK, Android reconnect/soak tests, and public external deployment proof. The sample origin in `wrangler.jsonc` is intentionally non-production and must be replaced. Do not publish an endpoint or claim live market feed from this foundation.
