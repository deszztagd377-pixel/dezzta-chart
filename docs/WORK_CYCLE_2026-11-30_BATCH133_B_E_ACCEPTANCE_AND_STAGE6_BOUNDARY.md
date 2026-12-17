# Batch 133 — Workstreams B–E and Stage 6 APK boundary
Date: 30 November 2026
Parent: PR #16, source SHA `8c53956ce8813bb29c079f5da0de39575282a415`
Branch: `work/batch133-b-e-acceptance-separation`

## Executive decision

This dossier separates repository-complete preparation from owner-environment acceptance. It does not award Stage 1 points and does not mark any production gate passed without the required evidence.

The target remains 24 December 2026. From 30 November to 24 December there are 24 calendar days by date difference. Stage 1 must reach 40/40 before Gate 10 is validated; Stage 2–6 remain behind the stage authorization boundary.

## Workstream B — Cloudflare ingress and WebSocket transport

### Repository evidence already present
- Cloudflare Worker + Durable Object synthetic proof implements WebSocket hibernation, ticket consumption, snapshot, ordered stream, cursor replay, reconnect, ACK/lease fencing, retention floor and resnapshot behavior.
- Wrangler compatibility date is `2026-11-23`; proof mode is explicitly `synthetic-only`.
- Tunnel Compose blueprint routes cloudflared to a private FastAPI service and keeps the backend port un-published.
- The runner relay Worker is not the market-data WSS service.

### Acceptance still required
- Owner-controlled DNS zone and named Cloudflare Tunnel.
- A continuously running owner-controlled origin host with the backend and persistent storage.
- Public HTTPS health and WSS handshake against the configured hostname.
- Real end-to-end snapshot, live update, replay, reconnect, Origin policy and ticket renewal.
- Redacted edge/origin logs tied to the exact tested release SHA.

### Safety boundary
No Cloudflare resource, DNS record, Tunnel, production Worker, secret, or route is created or changed by this work. A Tunnel cannot route to an origin that is not running; a phone can operate GitHub workflows but does not replace the always-on origin host.

## Workstream C — Firebase identity, entitlement and ticket security

### Repository evidence already present
- Firebase Admin verification uses revocation-aware verification (`check_revoked=True`).
- Ticket issue/consume path has a 90-second TTL, one-time consumption and canonical OHLCV series binding.
- Entitlement, provider mapping, active instrument and calendar identity are checked before ticket issuance.
- Renewal rechecks identity/entitlement and preserves the session's canonical series identity.

### Acceptance still required
Run against the actual owner Firebase project using dedicated test identities:
- entitled identity accepted;
- unentitled identity denied;
- expired and revoked identity denied;
- wrong-project issuer/audience denied;
- ticket expires and cannot be replayed;
- cross-series ticket/session reuse denied.

No service-account key, ID token, bearer token or ticket may be committed or pasted into issue comments or reports. Record only redacted evidence and project identifier metadata.

## Workstream D — Persistence, backup and recovery

### Repository/CI evidence already present
- Redis TLS/ACL integration fixture and restart-persistence checks are part of the automated workflow.
- SQLite integrity/restart checks and encrypted backup/restore tooling are present in the repository.
- Compose defines a persistent backend data volume and keeps secrets in a mounted Docker secret file.

### Acceptance still required
- Owner-host Redis TLS CA/hostname validation, least-privilege ACL and persistence/restart.
- Owner-host SQLite backup, encrypted off-host copy, key custody and restore into a separate target path.
- Application-level readback and integrity verification after restore.
- Measured recovery point and recovery time.

A temporary CI fixture is not evidence that the owner's target host is configured or recoverable.

## Workstream E — Operational readiness, quotas and observability

### Repository evidence already present
- Bounded queues, consumer lease/fencing and retention/replay controls have synthetic and automated test coverage.
- Runbooks define production ingress, identity, Redis, backup, device, load and rollback gates.
- ACK remains opt-in and disabled by default.

### Acceptance still required
- Owner-environment load/soak profile with explicit concurrency, event rate, duration, message size and stop conditions.
- Quota accounting and measured request/message volume for the actual symbol count and update cadence.
- Metrics retention, alert delivery and acknowledgement, incident escalation and rollback drill.
- Evidence that idle WebSocket sessions use the Durable Objects Hibernation API without an always-active timer or ordinary `accept()` path that prevents hibernation.

No claim of permanent zero cost is valid without measuring the actual workload against the current free-tier limits. Coalescing and batching reduce overhead but do not guarantee unlimited free capacity.

## Stage boundary — Android APK belongs to Stage 6

The Android workflow is deliberately manual and currently creates a **frontend-only debug APK** with provenance and checksum. It is useful as an installable preview artifact, not the final application release.

- APK packaging, native wrapper refinement, signing-key custody, release signing, physical-device QA and final distribution are Stage 6.
- The current debug APK workflow does not satisfy Stage 1 WebSocket acceptance.
- No release signing key is created, exposed, or committed by this work.
- A successful debug APK build must not be described as final APK acceptance.

This corrects scope mixing: APK preparation may be planned in parallel, but it cannot be counted as Stage 1 completion and must not bypass the Stage 1 → Gate 10 → Stage 2–6 authorization sequence.

## Current exact evidence boundary

- PR #16 head at dossier creation: `8c53956ce8813bb29c079f5da0de39575282a415`.
- PR #16 pull-request workflow runs for that SHA: none returned by GitHub at review time.
- Combined status contains only Vercel preview statuses; those are not test evidence and do not count as CI.
- Miniflare 5 is pinned to an exact beta release to match the selected Workers runtime date; its API compatibility remains unverified until the exact-head Worker/DO suite completes.
- Stage 1: last authoritative score 30/40 provisional; remaining owner-evidence criteria 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39.
- Gate 10: 0/10, closed.
- Stage 2–6: not authorized; APK is Stage 6.
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false`.
- No merge, rebase, force-push, retarget, deployment, Cloudflare account mutation or Vercel preview build is authorized by this dossier.

## Phone-only validation route

GitHub Actions workflow `DEZZTA CHART - Automated Tests` declares `workflow_dispatch`. From GitHub Mobile:
1. Repository → Actions.
2. Select `DEZZTA CHART - Automated Tests`.
3. Select Run workflow.
4. Choose `work/batch132-miniflare-runtime-parity`.
5. Run and wait for terminal completion.

Only the run associated with the exact SHA is valid evidence. The current branch filter on `pull_request` excludes PR #16's stacked base branch; manual dispatch is the available path without changing protected branch topology.

## References

- Cloudflare Durable Objects WebSockets: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- Cloudflare Tunnel setup and published application routes: https://developers.cloudflare.com/tunnel/get-started/
- Cloudflare Tunnel fundamentals: https://developers.cloudflare.com/tunnel/concepts/
- Durable Objects pricing and hibernation billing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Firebase ID token verification: https://firebase.google.com/docs/auth/admin/verify-id-tokens
- GitHub manual workflow dispatch from GitHub Mobile: https://github.blog/changelog/2024-07-30-run-workflows-set-as-workflow_dispatch-manually/
