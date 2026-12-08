# Batch 131 — Deep WebSocket A–F audit and Stage 1 parallel evidence

Date: 29 November 2026  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch129-canonical-series-ticket-binding`  
Audit starting HEAD: `ee0cd41c0ceb51fe1e3c43aa48d39434b8d0d53d`  
PR: https://github.com/deszztagd377-pixel/dezzta-chart/pull/15  
Deadline: 24 December 2026 — 25 calendar days remain.

## Executive decision

The repository-level WebSocket implementation has a substantial, CI-validated security and protocol foundation. **A production-grade 100% WebSocket acceptance claim is not supported yet.** This is not a wording preference: the public Cloudflare WSS path, owner Firebase project, owner Redis host, and real browser/Android lifecycle have not been exercised together.

The six A–F lanes below were reviewed in parallel. This report records the actual evidence boundary; it awards no Stage 1 points merely for documentation, source inspection, or a CI rerun.

## A — Source security and identity binding

**Repository evidence: 🟩 reviewed and CI-validated. Production evidence: 🟨 owner-host acceptance pending.**

Verified in source:
- Production ticket issuance requires a canonical OHLCV identity and canonical instrument UUID.
- Ticket identity includes provider, dataset, publisher ID, instrument ID, series type, raw symbol, timeframe, bucket policy, calendar ID/version and canonical instrument ID.
- Ticket issuance resolves the provider mapping, checks symbol/canonical ID correspondence, active instrument, calendar identity and entitlement for the verified subject.
- The ticket store hashes ticket values before storage, enforces TTL, single-use consumption, purpose, Origin binding and expected-series identity equality.
- Production legacy identity-less ticket authentication is rejected.
- Initial authentication and renewal compare the ticket-bound identity with the requested/active series.
- Subscription authorization is rechecked against the active mapping, instrument state, calendar and entitlement.

Key source:
- `backend/app/main.py` — ticket endpoint and `/ws/market-data` route.
- `backend/app/ohlcv_ticket_identity.py`
- `backend/app/websocket_tickets.py`
- `src/services/ohlcvWebSocketTicket.ts`

Boundary:
- Code review and CI do not prove that the real Firebase project's signing keys, project identity, revocation policy and entitlement records are configured correctly on the owner host.
- Origin validation currently rejects a supplied non-allowlisted Origin; the owner must verify the exact production browser origins and native-client behavior before release.
- No claim is made that every possible security defect has been ruled out by a static review.

## B — Protocol integrity, replay and delivery semantics

**Repository evidence: 🟩 core protocol paths covered. Production delivery acceptance: 🟨 pending.**

Verified in source/tests:
- Snapshot registration captures a consistent boundary on the event loop.
- Fan-out is indexed by the complete series identity; unrelated series are isolated.
- Slow consumers are marked for resnapshot rather than silently skipping queue sequence values.
- Durable replay filters by exact series and checks cursor progress and replay bounds.
- Client validates replay bounds, stream identity, sequence continuity and event digest before applying updates.
- The frontend has tests for snapshot/replay, digest mismatch, ACK negotiation, invalid ACK confirmation, cursor handling and renewal behavior.
- Ticket renewal sends the same canonical series identity and the server checks the renewed ticket against the active subject and series.

Important release control:
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false` remains the production default and the Tunnel Compose override. The durable consumer-ACK path must not be described as active production acceptance while this flag is false.
- The existing durable ACK implementation has source and test coverage, but its owner-host Redis lease + SQLite receipt workflow has not been accepted under the real production deployment.
- The 25 November traceability record identifies durable-delivery acceptance cases that were not run in that earlier work cycle. Do not erase that historical distinction or infer that all 15 acceptance points passed.

Key source/tests:
- `backend/app/ohlcv_stream.py`
- `backend/app/ohlcv_ack_session.py`
- `backend/app/ohlcv_consumer_receipts.py`
- `backend/app/ohlcv_redis_ack_lease.py`
- `backend/tests/test_ohlcv_stream.py`
- `src/services/ohlcvWebSocketClient.ts`
- `src/services/ohlcvWebSocketClient.test.ts`
- `docs/WEBSOCKET_ACCEPTANCE_TRACEABILITY_2026-11-25.md`

## C — Cloudflare ingress and transport

**Repository configuration: 🟩 prepared and Compose-validated. Public ingress: 🟨 not provisioned.**

Verified:
- `cloudflare/tunnel/compose.yaml` keeps FastAPI private to the Compose network and runs cloudflared as the ingress sidecar.
- The Tunnel token is mounted from a Docker secret file; it is not embedded in the command or source.
- The backend health check gates cloudflared startup.
- The production template requires Redis TLS and non-empty ACL credentials.
- The connected Cloudflare account inventory reviewed on 29 November had zero DNS zones and zero named Tunnels.
- The deployed Worker is a runner relay/preflight component, not the market-data WebSocket origin.
- No live public WSS hostname, owner origin, named Tunnel or production deployment is claimed.

Owner prerequisites:
1. An already-owned domain/zone in the intended Cloudflare account.
2. An owner-controlled host with the backend and Docker Compose runtime.
3. A remotely managed named Tunnel and protected token.
4. Exact hostname-to-origin routing and TLS/browser verification.
5. Real WSS handshake, long-lived connection, reconnect and edge/origin log evidence.

Cloudflare officially documents support for WebSockets through Tunnel and proxied connections; this establishes product capability, not that this application's route is live:
- https://developers.cloudflare.com/cloudflare-one/faq/cloudflare-tunnels-faq/
- https://developers.cloudflare.com/network/websockets/

## D — Browser, Firebase and Android client security

**Client source/unit evidence: 🟩 reviewed. Real identity/device acceptance: 🟨 pending.**

Verified:
- The frontend requests a short-lived ticket over HTTPS using an Authorization Bearer Firebase ID token; the Firebase token is not placed in the WebSocket URL or authentication frame.
- Ticket request code applies a deadline, disables redirects/cache and validates the returned ticket shape.
- Firebase client initialization returns no auth instance when required configuration is absent and rejects a mismatched pre-existing default Firebase app.
- The Android workflow runs frontend tests/build, creates a temporary Capacitor wrapper, assembles a debug APK, verifies package identity/signature/checksum and records source provenance.
- The Android workflow is manual and the produced artifact is a frontend-only debug APK with seven-day CI retention. It is not a final release-signed APK.

Not yet accepted:
- Real Firebase sign-in, token expiry/revocation, entitlement denial and ticket exchange against the intended Firebase project.
- Real browser origin and WSS lifecycle on the owner domain.
- Android WebView foreground/background, process recreation, token renewal, network handover and reconnect on a physical owner device.
- Final release signing and installation/upgrade acceptance.

Firebase's official guidance requires sending the client ID token to the backend over HTTPS and verifying it server-side. Its standard verification call does not automatically check revocation unless the revocation option is enabled:
- https://firebase.google.com/docs/auth/admin/verify-id-tokens
- https://firebase.google.com/docs/reference/admin/node/firebase-admin.auth.baseauth

## E — Resilience, persistence, backup and recovery

**Repository/CI evidence: 🟩 helper and fixture coverage. Owner recovery acceptance: 🟨 pending.**

Reviewed:
- Redis TLS/ACL integration fixture, including CA/hostname validation, TLS-only listener and AOF persistence across a fixture restart.
- Backend smoke checks for Redis outage fail-closed behavior, reconnection, non-root execution, volume ownership, SQLite integrity/restart persistence and HTTP rate limiting.
- SQLite consistent backup and atomic publication helpers.
- Encrypted backup/decryption helpers and restore-drill code with integrity, schema, row-hash and domain readback checks.
- Bounded WebSocket queues and explicit resnapshot behavior for slow consumers.

Not yet accepted:
- Redis TLS/ACL, secrets, persistence and restart on the actual owner host.
- Actual application DB backup to an independent destination and restore into a new owner-host path.
- Encrypted off-host retention and independent key custody/recovery.
- Owner-host disk-pressure, process-restart and recovery drills.
- Real connection-load, long-duration and network-fault tests through the public WSS path.

A CI fixture is not equivalent to an owner-host recovery drill. A local encrypted file is not an off-host backup until copied to a separately controlled destination.

## F — Observability, operations, updates and evidence closure

**Repository evidence: 🟩 instrumentation/update controls reviewed. Owner operations acceptance: 🟨 pending.**

Verified:
- Bounded process-local WebSocket lifecycle metrics exist.
- Internal metrics endpoints require a bearer operator token and use no-store response headers.
- The project has a metrics collector and incident/alert operational code.
- Dependabot is configured for weekly PRs for npm, pip, backend Docker, cloudflared Docker and GitHub Actions.
- Dependency changes therefore arrive as reviewable PRs subject to CI; this is not blind production auto-deployment.

Not yet accepted:
- Owner-host dashboard and independent alert delivery.
- Cross-instance/long-duration metrics retention and operational SLO evidence.
- Alert acknowledgement, escalation and incident recovery exercise.
- Demonstrated safe dependency update from Dependabot PR through CI/review to an approved deployment.

## Exact-head CI evidence at audit start

Commit: `ee0cd41c0ceb51fe1e3c43aa48d39434b8d0d53d`

- Automated Tests #46276095894 — SUCCESS: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46276095894
- CodeQL #46276095978 — SUCCESS: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46276095978
- OCI ARM64 #46276095897 — SUCCESS: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46276095897
- Full Git History Secret Audit #46276096010 — SUCCESS: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46276096010

All four runs were terminal and associated with the exact audit-start SHA. Backend suite: 1,522 passed, 1 skipped, 6 warnings. The Redis TLS integration test was separately executed in its dedicated fixture step and passed. These results are repository CI evidence, not a production penetration test or owner-host acceptance.

## WebSocket acceptance verdict

| Area | Repository evidence | Production acceptance |
|---|---|---|
| Canonical identity and entitlement binding | 🟩 | 🟨 real Firebase/owner data pending |
| Single-use ticket, TTL, purpose and series binding | 🟩 | 🟨 real host and browser acceptance pending |
| Snapshot, replay, sequence and digest checks | 🟩 | 🟨 production end-to-end replay pending |
| Durable consumer ACK | 🟨 feature gated off | 🟨 owner Redis/SQLite receipt acceptance pending |
| Cloudflare public WSS | 🟩 configuration prepared | 🟨 no live zone/Tunnel/hostname |
| Browser and Android lifecycle | 🟩 unit/source coverage | 🟨 physical device and public WSS pending |
| Load, observability and incident recovery | 🟩 code/CI fixtures | 🟨 owner-host evidence pending |

**Conclusion:** WebSocket source/test foundation is substantially implemented and its exact-head CI is green. It is not accurate to issue a 100% production WebSocket certificate yet. A certificate requires the owner-controlled evidence listed above and an explicit end-to-end acceptance run.

## Stage 1 and deadline governance

- Stage 1: 30/40 provisional (75%); criteria 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39 remain outstanding.
- Gate 10: 0/10; closed.
- Stages 2–6: not authorized and not scored.
- Deadline: 24 December 2026; 25 calendar days remain from 29 November.
- Six-stage completion and final APK by the deadline is high-risk until owner prerequisites are available. Parallel repository work cannot substitute for owner domain, host, Firebase project, credentials, physical device and operator evidence.

## Execution order

1. Close owner-host secret, Redis TLS/ACL, persistence and compute prerequisites.
2. Execute real Firebase token, revocation, entitlement and ticket E2E.
3. Provision the owner-approved Cloudflare Tunnel and prove public WSS.
4. Execute browser and Android WebView lifecycle tests on the real endpoint.
5. Execute backup/restore/key-recovery and operational alert/incident drills.
6. Re-run exact-head CI after any source change; bind every acceptance artifact to the exact commit.
7. Reconcile all Stage 1 criteria; only then request Gate 10 validation and owner authorization for Stage 2.

## Controls retained

ZERO COST only. No Cloudflare resource was created or changed. No Vercel deployment. No merge, rebase, force-push or PR retarget. No 10-minute automation. No indicator feature development. Provider live access remains disabled. `WEBSOCKET_CONSUMER_ACK_ENABLED=false` remains unchanged.

## External engineering references

- OWASP WebSocket Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html
- Cloudflare Tunnel WebSocket support: https://developers.cloudflare.com/cloudflare-one/faq/cloudflare-tunnels-faq/
- Cloudflare proxied WebSocket behavior: https://developers.cloudflare.com/network/websockets/
- Firebase Admin ID-token verification: https://firebase.google.com/docs/auth/admin/verify-id-tokens

This report is an evidence audit, not a claim that every possible security weakness has been excluded. It records the state at the stated commit and date.
