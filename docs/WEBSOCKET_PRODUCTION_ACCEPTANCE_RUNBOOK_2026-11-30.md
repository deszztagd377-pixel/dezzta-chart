# WebSocket Production Acceptance Runbook — 30 November 2026

Repository: `deszztagd377-pixel/dezzta-chart`  
PR: #15 — `work/batch129-canonical-series-ticket-binding`  
Parent evidence HEAD: `3398ef90d1ad0a31cd70e5007a46354d8c31786f`  
Purpose: define reproducible owner-environment acceptance evidence. This runbook does not assert that any owner-host test has already passed.

## Release decision

**Current decision: NOT YET ACCEPTED FOR PRODUCTION.**

Repository source and CI evidence are substantial. The connected Cloudflare account inventory previously showed no DNS zones and no named Tunnels; the deployed `dezzta-chart-runner-relay` Worker is not the market-data WebSocket ingress. Therefore public WSS, owner Firebase, owner Redis, and real-device acceptance cannot be inferred from repository tests.

Production release remains blocked until every mandatory gate below has an evidence artifact bound to the release commit and signed off by the project owner.

## Safety and change controls

- ZERO COST: do not enable paid services, create a paid resource, or incur usage charges.
- Do not paste Firebase service-account JSON, Cloudflare Tunnel tokens, Redis passwords, private keys, ID tokens, or backup encryption keys into GitHub, issue comments, chat, shell history, or test reports.
- Inject secrets only through the owner-controlled secret manager or protected host files with least-privilege permissions.
- Do not deploy, modify Cloudflare DNS/Tunnel, rotate production secrets, change production data, or enable provider ingestion as part of a test without an explicit change window and owner approval.
- Keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false` until Gate P4 is passed and a separate controlled activation approval is recorded.
- No merge, PR retarget, rebase, force-push, or production deployment is authorized by this runbook.

## Gate matrix

| Gate | Acceptance evidence required | Current state |
|---|---|---|
| P0 — Environment identity | Owner confirms domain, host, Firebase project ID, release SHA, operator and rollback owner | BLOCKED — owner inputs absent |
| P1 — Public ingress | Public HTTPS health, WSS handshake, correct Cloudflare Tunnel route, origin TLS, reconnect and edge/origin logs | PENDING — no live zone/Tunnel evidence |
| P2 — Firebase and entitlement | Valid token accepted; expired, revoked, wrong-project, malformed and unentitled identities denied; ticket TTL and single-use verified | PENDING — no owner Firebase E2E |
| P3 — Redis and runtime | Redis TLS CA/hostname verification, ACL least privilege, persistence/restart, outage fail-closed, reconnect and connection leases on target host | PENDING — CI fixture only |
| P4 — Durable ACK | Redis lease fencing + SQLite receipt commit, restart/reconnect/replay semantics, duplicate/out-of-order ACK rejection and measured latency on target host | DISABLED — ACK feature remains off |
| P5 — Browser and Android | Browser origin, token renewal, tab lifecycle, Android WebView background/foreground, process recreation, network handover and reconnect on physical device | PENDING — unit tests only |
| P6 — Backup and recovery | Independent off-host encrypted backup, key custody/recovery, restore into a new path, SQLite integrity and domain readback | PENDING — helper/fixture evidence only |
| P7 — Operations and load | Connection/load soak, quotas, bounded queues, metrics retention, alert delivery/acknowledgement and incident/rollback drill | PENDING — no owner operational evidence |
| P8 — Final release | All gates pass, evidence references exact SHA, owner sign-off, final CI green, rollback tested | NOT AUTHORIZED |

## Execution procedure

### P0 — Freeze the test target

Record, without secrets:
- release commit SHA and PR number;
- public application hostname and API hostname;
- Cloudflare account/zone/Tunnel identifiers (IDs are operational metadata; never include Tunnel tokens);
- owner host identifier and deployment image digest;
- Firebase project ID;
- Redis deployment identifier and TLS CA fingerprint;
- browser/device model and OS/WebView versions;
- test operator, approver, test window and rollback owner.

Do not continue to P1 if the hostname, owner host, or rollback procedure is not confirmed.

### P1 — Public WSS ingress

1. Confirm the named Tunnel and hostname route in the owner's Cloudflare account.
2. Confirm the backend is reachable only through the intended private origin path; do not expose the backend port directly.
3. Verify HTTPS health and TLS certificate hostname/chain from an external network.
4. Obtain a short-lived ticket through the authenticated HTTPS endpoint and establish WSS to `/ws/market-data`.
5. Verify canonical series identity, snapshot, replay, heartbeat, ticket renewal, reconnect and clean close.
6. Confirm non-allowlisted browser Origin is denied and approved browser Origin succeeds.
7. Capture redacted Cloudflare edge and origin logs with timestamps and correlation IDs. Never capture ticket values or bearer tokens.

**Pass condition:** approved public WSS handshake and full session lifecycle succeed; unauthorized Origin and invalid ticket cases are rejected; no public origin bypass exists.

### P2 — Firebase and entitlement

Use dedicated test identities only:
- entitled account;
- authenticated but unentitled account;
- revoked account;
- expired-token fixture;
- wrong-project token fixture.

Verify server-side Firebase Admin token verification with revocation checking, correct issuer/audience/project, entitlement denial, ticket expiry (90-second ticket TTL), one-time ticket consumption and identity/series binding. Confirm that no Firebase ID token or WebSocket ticket appears in URL query strings or logs.

**Pass condition:** positive case succeeds and every negative case is denied with no ticket reuse or cross-series access.

### P3 — Redis and runtime

On the target host, verify:
- TLS-only Redis listener and trusted CA/hostname validation;
- wrong CA and wrong hostname are rejected;
- default/unauthorized Redis user is disabled and application ACL is least-privilege;
- ticket single-use, rate limits and WebSocket connection leases work across backend instances;
- AOF/persistence survives controlled restart;
- Redis outage fails closed, and recovery does not duplicate or silently skip stream events;
- process runs as non-root and persistent volume permissions are correct.

Record configuration fingerprints and test outcomes, not credentials.

**Pass condition:** every check passes on the target host and a restart/outage drill leaves the stream consistent.

### P4 — Durable consumer ACK

ACK remains disabled. Do not enable it merely because source tests or synthetic CI benchmarks pass.

Before requesting activation approval, run a controlled target-host test for:
- consumer identity isolation and lease fencing;
- receipt persistence before ACK confirmation;
- duplicate, stale, out-of-order and wrong-digest ACK rejection;
- lease expiry, takeover and old-owner fencing;
- backend restart between event delivery, receipt commit and confirmation;
- reconnect from the durable cursor without skipped or duplicated committed events;
- SQLite integrity and Redis TLS/ACL after restart.

**Pass condition:** all scenarios pass under the approved test window, evidence is tied to the exact SHA, and the owner separately approves activation. Until then keep the flag false.

### P5 — Browser and Android

On the real public hostname:
- verify exact browser Origin allowlisting;
- test sign-in, sign-out, token renewal, expired/revoked session and entitlement change;
- background/foreground tab and mobile app transitions;
- process recreation, network loss/restore and Wi-Fi/mobile handover;
- confirm a single active supervisor/socket per selected series;
- verify clean shutdown and bounded reconnect behavior;
- install and test the intended Android artifact on a physical device. A debug APK is not a release-signed APK.

**Pass condition:** no stale authenticated session, cross-series state, unbounded reconnect loop or silent cursor loss.

### P6 — Backup and recovery

1. Create an encrypted backup using the approved owner procedure.
2. Transfer it to a separately controlled off-host destination.
3. Verify retention, immutability/access controls and key custody.
4. Restore into a new isolated path; do not overwrite the active database.
5. Verify SQLite integrity, schema version, row/hash checks and application-level readback.
6. Record recovery time and recovery point achieved.

**Pass condition:** independent backup can be decrypted and restored using the documented key-recovery procedure, with application-level data verified.

### P7 — Load and operations

Run a pre-approved load/soak profile with synthetic data only. Define expected concurrent connections, event rate, message size, test duration, CPU/memory/disk limits and stop conditions before execution. Verify per-account/global quotas, bounded queues, slow-consumer resnapshot, metrics retention, alert delivery and incident escalation. Exercise rollback and recovery.

**Pass condition:** agreed SLO/thresholds are met, no unbounded resource growth occurs, alerts reach the operator, and rollback is demonstrated.

### P8 — Final acceptance

- Re-run required CI on the exact release SHA; wait for terminal results.
- Attach redacted evidence for P0–P7 and identify the test environment and timestamps.
- Confirm no unresolved security findings or unexplained test skips.
- Obtain explicit owner sign-off for production acceptance.
- Only then issue a 100% production acceptance record.

## Evidence record template

For each test, record: gate ID, test ID, exact commit SHA, environment identifier, UTC start/end, operator, expected result, observed result, PASS/NOT PASS, redacted log/artifact reference, and reviewer approval.

A gate is not PASS if evidence is missing, generated from a different commit without explanation, based only on a mock/fixture where owner-host testing is required, or contains unreviewed exceptions.

## Current source-review notes

- Firebase verifier calls Admin SDK token verification with `check_revoked=True`; this still requires real owner-project configuration and E2E proof.
- Ticket issuance rejects a supplied non-allowlisted Origin. The current code path does not itself require an Origin header to be present. The owner must validate browser-origin behavior and explicitly decide/document the native-client policy before production acceptance; do not treat absence of Origin as proof of browser authenticity.
- Canonical OHLCV ticket identity includes provider, dataset, publisher/instrument IDs, series type, raw symbol, timeframe, bucket policy, calendar identity/version and canonical instrument UUID.
- Consumer ACK has implementation and automated tests, including a synthetic CI benchmark; production ACK is not accepted and remains disabled.
- The CI Redis TLS fixture is isolated test infrastructure, not the owner's Redis deployment.
- Compose validation proves configuration syntax, not a live Cloudflare Tunnel or public WSS endpoint.

## References

- OWASP WebSocket Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html
- Cloudflare Tunnel FAQ: https://developers.cloudflare.com/cloudflare-one/faq/cloudflare-tunnels-faq/
- Cloudflare WebSockets: https://developers.cloudflare.com/network/websockets/
- Firebase ID token verification: https://firebase.google.com/docs/auth/admin/verify-id-tokens
- Firebase Admin revocation-aware verification: https://firebase.google.com/docs/reference/admin/node/firebase-admin.auth.baseauth
