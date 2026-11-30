# Batch 130 — Six-lane Stage 1 evidence reconciliation
Date: 29 November 2026
Branch: `work/batch129-canonical-series-ticket-binding`
Starting HEAD: `31f59f3022219e6a96502dc5a5a1dcc683bea0d2`
PR: https://github.com/deszztagd377-pixel/dezzta-chart/pull/15
Target: 24 December 2026 (25 calendar days from 29 November)

## Executive result

This cycle completed six distinct repository/account review lanes in parallel. It did not alter runtime code, create paid resources, deploy production infrastructure, or award Stage 1 acceptance points. Documentation and the exact-head CI record were reconciled. The CI run on the starting HEAD is 4/4 terminal SUCCESS.

| Lane | Work performed | Evidence/result | Acceptance boundary |
|---|---|---|---|
| A — CI/release integrity | Read back all four exact-HEAD workflow runs and backend job logs/steps | Automated Tests #46274955241, CodeQL #46274955069, OCI ARM64 #46274955124, Secret Audit #46274955026 all SUCCESS. Backend: 1,522 passed, 1 skipped, 6 warnings in 80.91s. | CI is repository evidence, not owner-host acceptance. |
| B — WebSocket protocol/security | Reconciled canonical OHLCV identity ticket binding and exact-series authentication/renewal contract | Canonical identity binds provider, dataset, publisher/instrument IDs, series type, raw symbol, timeframe, bucket policy, calendar ID/version and canonical instrument UUID. Code and CI coverage already exist at this branch. | Public WSS, Firebase entitlement E2E, real host Redis, browser/Android lifecycle and owner acceptance remain open. ACK remains disabled. |
| C — Cloudflare ingress | Reviewed connected-account inventory, Worker role, Tunnel Compose and runbook | Existing Worker is runner relay only. Connected account inventory has 0 DNS zones and 0 named Tunnels. Compose/runbook defines cloudflared sidecar → private FastAPI service; no live public WSS route is claimed. | Owner domain/zone, named Tunnel, host/origin and credentials are prerequisites; no Cloudflare resource was created. |
| D — Backup/recovery | Reviewed SQLite Online Backup API helper, encrypted backup helper, restore-drill CLI and Gate 30 runbook | Code supports consistent backup, integrity checking, atomic publication, encrypted backup format and a restore drill with schema/table/hash/domain checks and capacity preflight. | Actual source DB, owner host, separate backup/restore destinations, off-host storage and independent key recovery have not been exercised by the owner. |
| E — Android/Firebase | Reviewed Firebase client configuration and manual Android APK workflow | Firebase client fails closed when config is incomplete or default app config differs. APK workflow is manual; builds frontend debug APK, tests/builds web app, verifies package/signature/hash/provenance, 7-day artifact. | No current final release APK, release signing, real Firebase project E2E or physical-device WebView acceptance is claimed. |
| F — Operations/updates | Reviewed monitoring runbook, metrics collector acceptance boundary and Dependabot config | Same-host bounded SQLite metrics aggregation exists; Dependabot opens weekly PRs for npm, pip, backend Docker, cloudflared Docker and Actions. | No owner-host dashboard/notification/ack/escalation/recovery drill. Updates are reviewed PRs, not blind auto-deployment. |

## Exact-head CI evidence

Starting HEAD `31f59f3022219e6a96502dc5a5a1dcc683bea0d2`:
- Automated Tests [#46274955241](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46274955241) — SUCCESS.
- CodeQL [#46274955069](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46274955069) — SUCCESS.
- OCI ARM64 [#46274955124](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46274955124) — SUCCESS.
- Full Git History Secret Audit [#46274955026](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46274955026) — SUCCESS.

Backend test summary: 1,522 passed, 1 skipped, 6 warnings in 80.91s. The general suite skips the isolated Redis TLS integration invocation because the fixture is scoped to a separate workflow step. The dedicated step named “Start isolated Redis TLS fixture and test CA/hostname enforcement” completed SUCCESS. The backend smoke test also reported successful health, Redis ACL/AOF restart persistence, fail-closed outage response, reconnect, non-root runtime, persistent-volume ownership, SQLite integrity/restart persistence and HTTP rate-limit rejection.

## Critical distinctions

1. The successful TLS fixture is ephemeral CI infrastructure, not the owner’s Redis host.
2. The Cloudflare Worker is a GitHub runner preflight relay, not the chart's market-data WebSocket origin.
3. Tunnel Compose validation does not create a Tunnel, DNS zone, hostname, server or public WSS.
4. SQLite backup/restore code and synthetic tests do not prove the owner’s actual database has been backed up and restored.
5. A debug APK workflow is not a release-signed, device-accepted APK.
6. Dependabot weekly PRs provide controlled dependency updates; they do not automatically deploy updates to production.
7. No Stage 1 points are awarded for documentation, CI reruns, synthetic benchmarks or code that has not passed the corresponding owner-controlled acceptance.

## Remaining Stage 1 owner-evidence criteria

The ten outstanding criteria remain: **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39**.

- 8 — owner-host secret injection, file ownership/mode, runtime exposure and rotation.
- 20 — real Firebase sign-in, revocation, entitlement denial, ticket exchange and web/Android integration with billing disabled.
- 25 — owner-host Redis TLS certificate validation, ACL, private binding/firewall, persistence, restart and recovery.
- 30 — actual application database backup and restore to a new owner-host destination, with application-record verification.
- 31 — encrypted off-host backup, independent key custody and successful key-recovery restore.
- 34 — actual persistent volume, permissions, restart durability, disk pressure and recovery.
- 35 — backend running on existing owner-controlled zero-incremental-cost compute with health and secrets.
- 36 — authenticated HTTPS/WSS through owner-controlled Cloudflare ingress, with real browser and Android clients.
- 38 — owner-host metrics, retention, access control, dashboard and independent notification/ack/recovery evidence.
- 39 — delivered alert, acknowledgement, escalation and incident-recovery drill.

Stage 1 remains 30/40 provisional (75%). Gate 10 remains 0/10 and closed. Stage 2 is not authorized. No indicator feature development is included.

## Zero-cost and safety controls

- No paid services, domain purchase, paid trial or billing change.
- No Cloudflare resource creation or modification.
- No Vercel deployment.
- No merge, rebase, force-push, retarget or main-branch change.
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false`.
- No provider credentials or live market-data access enabled.
- No 10-minute automation recreated or re-enabled.
- Indicator feature work remains out of scope.

## Schedule reality

25 calendar days remain to 24 December 2026. Six-stage delivery plus final APK is a high-risk target because Stage 1 still depends on owner-controlled infrastructure and acceptance. Parallel repository work can reduce internal lead time, but it cannot manufacture the owner's domain, host, Firebase project, credentials, device access or incident operator. Stage transitions remain sequential: Stage 1 40/40 → explicit owner authorization → Gate 10 validation → next stage.

## Next execution order

1. Owner-host prerequisites and evidence capture for criteria 8, 25, 34 and 35.
2. Real Firebase E2E for criterion 20.
3. Backup/restore and key-recovery drills for criteria 30 and 31.
4. Public Cloudflare WSS plus browser/Android lifecycle acceptance for criterion 36.
5. Owner monitoring and incident drills for criteria 38 and 39.
6. Reconcile all 40 criteria with source links, test logs and owner evidence before Gate 10 authorization.

This report records work performed and evidence available as of 29 November 2026. It is not a production-readiness certificate.
