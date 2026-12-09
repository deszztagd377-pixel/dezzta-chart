# DEZZTA CHART public WSS foundation

This Worker is a standalone public `workers.dev` transport candidate. It does not proxy to the legacy production ingress and does not generate synthetic or market data.

## Required configuration
- Set `FIREBASE_PROJECT_ID` as a non-secret Worker variable matching the Firebase project used by the app.
- Replace `ALLOWED_ORIGINS` with the exact production app origins before enabling browser ticket issuance.
- Bind `ACCOUNT_SESSION` to the SQLite Durable Object migration in this directory.
- Keep Workers Paid disabled. Do not deploy until the Free-plan request and Durable Object write budgets have been reviewed.

## Protocol
1. Client obtains a Firebase ID token from the existing Firebase Auth session.
2. Client sends `POST /v1/auth/websocket-ticket` with that token in the Authorization header.
3. Client opens `wss://<worker-subdomain>.workers.dev/ws/market-data` and offers subprotocols `dezzta.v1` and `dezzta-ticket.<one-time-ticket>`. The Firebase bearer token is also required on the handshake. Native browser WebSocket cannot set arbitrary Authorization headers; the app's current transport must therefore be verified or a secure cookie/short-lived signed handshake alternative implemented before browser integration.
4. Ticket is single-use and stored hashed in the account Durable Object. One active connection per account is enforced by replacing the prior socket.
5. Until a separately reviewed, legally authorized, zero-cost provider adapter is implemented, the socket reports `provider_not_configured`. It never labels fixture data as live.

## Not production-ready yet
- No provider adapter, provider rights verification, entitlement/revocation integration, or Android reconnect/soak proof.
- The sample origin in wrangler.jsonc is intentionally non-production and must be replaced.
- Do not publish an endpoint or claim live market feed from this foundation.
