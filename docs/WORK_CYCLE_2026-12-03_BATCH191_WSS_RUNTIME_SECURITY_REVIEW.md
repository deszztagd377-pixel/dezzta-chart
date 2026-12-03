# Batch 191 — WebSocket runtime security review and exact-head CI evidence

Date: 3 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR #19: OPEN / DRAFT / UNMERGED  
Reviewed head: `6b08956f9bb62bace1eaf4a4e3eab52642f5a77d`  
Target deadline: 24 December 2026 (21 calendar days remained).

## 1. Exact-head CI evidence

Workflow run #3079 / run ID `47070497744` was inspected against the Batch 190 head.

- Job: `Test and Build`
- Job state: completed / success
- Job steps inspected: 48
- Successful steps: 48
- Non-success completed steps: 0
- Backend suite: 1,552 passed, 1 skipped, 6 warnings (88.87 seconds)
- Production-ingress Node contract suite: 12 passed, 0 failed
- Other isolated Worker/DO Node suites also completed successfully (3, 38, 11, 6, 5, 1 and 4 passing tests in their respective suites)
- Fresh Trivy vulnerability database downloaded (141.61 MiB); the retained report passed the configured HIGH/CRITICAL OS/library gate for `dezzta-chart-backend:ci`.
- Trivy report artifact ID: `15702340181`.

The one backend skip is not silently counted as a pass. The workflow separately runs the dedicated Redis TLS integration fixture. CI proves only the code and isolated fixtures exercised by that workflow; it is not public-origin, real-provider, owner-account, or physical Android acceptance.

## 2. Five parallel engineering lanes reviewed

### Lane A — Cloudflare ingress proxy

Reviewed `cloudflare/production-ingress/worker.mjs`, its Node tests and Wrangler manifest.

Existing controls:
- Explicit route/method/query allowlists.
- Credential-like query parameter rejection and duplicate-key rejection.
- URL and query-value bounds.
- HTTPS-only, pathless, public-looking origin validation and ingress-loop rejection.
- Explicit upstream-header allowlist; untrusted forwarding headers are stripped.
- Browser Origin and Authorization are forwarded for backend validation.
- Manual redirect handling; upstream redirects are rejected.
- Generic bounded responses for unavailable origin and upstream exceptions.
- Production ingress manifest has preview URLs and Observability disabled and declares no paid storage/queue bindings.

Source gap requiring a dedicated patch and regression tests:
- The ticket-issuance POST body is forwarded without an ingress-level byte cap or JSON media-type enforcement. URL/query limits do not bound the request body. The Cloudflare Free zone request-body ceiling is much larger than a ticket payload needs, so the Worker should enforce a small explicit cap (proposed 16 KiB) before forwarding. This must be implemented and tested before ingress source acceptance is marked complete.

### Lane B — Backend Origin and ticket authentication

Reviewed `backend/app/main.py`, `backend/app/websocket_tickets.py`, and `backend/app/shared_guard.py`.

Existing controls:
- Firebase Bearer identity is verified before ticket issuance.
- Production requires the Redis-backed shared guard; the in-memory ticket store is development/test-only.
- Tickets are short-lived (90 seconds), single-use, digest-indexed and bound to account subject, purpose, Origin and normalized canonical series identity.
- A ticket bound to one series cannot authorize another series.
- Redis failures fail closed.
- Exact disallowed Origins are rejected.

Hardening gap:
- The HTTP ticket route rejects an Origin only when one is present and unlisted. A missing Origin is currently accepted; the WebSocket route has the same optional-Origin behavior. That allows a ticket and handshake with a null Origin binding. Firebase authentication is still required, so this is not an unauthenticated access bypass, but it weakens the intended production Origin-binding guarantee.
- Before enforcing mandatory Origin in production, verify the actual Android WebView/native client sends the exact configured HTTPS Origin. Then add production-only missing-Origin rejection and tests for ticket issuance, initial handshake and renewal. Development/test behavior can remain compatible.

### Lane C — WebSocket message, lease and recovery controls

Reviewed backend WebSocket flow and `backend/Dockerfile`.

Verified source controls:
- Uvicorn is launched with `--ws-max-size 65536` and `--ws-max-queue 16`, bounding individual inbound WebSocket messages at the transport layer and limiting queued frames.
- Initial authentication has a 5-second deadline; subscription request has a 10-second deadline.
- Ping control is limited to 20 messages per 10-second window.
- Shared connection lease defaults to 45 seconds and is refreshed at roughly one-third of the lease interval.
- Authorization/entitlement is rechecked every 60 seconds.
- Per-account and global connection leases are atomic Redis operations and fail closed when Redis is unavailable.
- Client queue overflow closes with a retryable status so the client must reconnect and resnapshot.
- Second-based timeframes default OFF and the production allowlist is empty.

Acceptance boundary:
- These are source and CI controls. They do not establish a public WSS connection, a stable production Redis service, or physical Android background/foreground recovery.

### Lane D — Request quotas and zero-cost capacity

Current configured defaults in `backend/app/config.py`:
- HTTP per-client limit: 120/minute.
- HTTP global limit: 6,000/minute.
- WebSocket global connections: 500.
- WebSocket connections per account: 5.
- WebSocket lease: 45 seconds.

These are positive and bounded, but they are not yet a validated safe capacity profile for a single-phone, zero-budget deployment. The HTTP per-client key is derived from the ASGI peer address. Behind a proxy, that address can represent the proxy rather than the originating user; the ingress currently strips forwarding headers. Do not treat the per-client setting as proven end-user identity throttling until a trusted proxy boundary is designed and tested.

No limit values were changed in this batch. A lower production profile must be derived from measured backend capacity and the actual one-phone use case, not guessed.

### Lane E — Production and billing boundary

The Batch 190 Cloudflare inventory remains authoritative for this review:
- Only Runner Relay and the synthetic WSS lifetime probe are deployed.
- Production ingress Worker is not deployed.
- No public production origin is configured.
- No public edge-to-origin WSS handshake has been observed.
- Workers Free dashboard screenshot evidence conflicts with `usage_model: standard` returned for the account and both deployed Workers.
- Billing Read is unavailable to the connected session; local API reads are incomplete and do not certify the account has no invoice or debt.
- No permanent zero-cost live ES/NQ/GC market-data provider with required redistribution/display rights has been accepted.
- No Vercel deployment, paid provider, paid hosting, plan upgrade, payment method, Cloudflare resource creation, secret mutation, or production deployment was performed.

## 3. Current acceptance disposition

- Exact-head repository CI: GREEN for the executed scope.
- Ingress source contract tests: GREEN for the tested cases.
- Backend source/CI security controls: GREEN for the tested cases.
- Ticket POST body bound at ingress: OPEN — implementation and regression tests required.
- Mandatory production Origin: OPEN — client compatibility verification and production-only enforcement required.
- Proxy-aware end-user HTTP rate limiting: OPEN — trusted identity boundary not established.
- Public production WSS: NOT ACCEPTED — no deployed ingress/origin/handshake.
- Account-wide ZERO COST certification: NOT COMPLETE — Free/Standard discrepancy and incomplete Billing Read evidence.
- Real lawful zero-cost market-data provider: NOT ACCEPTED.
- Physical Android lifecycle/recovery: NOT ACCEPTED.
- Stage 1: 30/40 provisional; open criteria 8, 20, 25, 30, 31, 34, 35, 36, 38, 39.
- Gate 10: 0/10, locked.
- Stages 2–6: locked pending Stage 1 40/40 and explicit owner authorization.
- Pair remains OFF; Scanner Pair and indicator development remain deferred; final APK remains Stage 6 only.

## 4. Next source-only engineering order

1. Add a bounded JSON body reader to the Cloudflare ingress ticket route, enforce `application/json`, and test missing/invalid/oversized Content-Length plus oversized streaming bodies.
2. Add production-only mandatory-Origin checks to ticket issuance and WebSocket handshake after confirming the Android client sends the configured HTTPS Origin; test missing, unlisted, exact-match and renewal cases.
3. Add explicit tests proving Uvicorn transport limits and application close behavior for oversized authentication, subscription and control messages.
4. Reconcile trusted proxy identity for HTTP rate limiting without trusting client-supplied forwarding headers.
5. Re-run exact-head CI and inspect each test's purpose/result. Do not promote source tests to public production acceptance.

No source/runtime, Cloudflare resource, billing, payment, secret, deployment, merge, gate, provider, or APK change was made in this review.
