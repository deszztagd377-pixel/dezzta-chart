# Batch 131 — 2 December 2026 current-state reconciliation

## Scope
Read-only engineering reconciliation of the active WebSocket branch, PR #13, current commit checks, source contracts, and connected Cloudflare account. No application source, workflow, secret, deployment, DNS, Tunnel, PR metadata/body, merge, rebase, force-push, or default-branch changes were made.

## Five independent workstreams

### 1. Backend WebSocket identity and security — SOURCE VERIFIED
- The HTTPS ticket endpoint requires a verified Firebase principal.
- Production ticket requests require a canonical OHLCV series; the server normalizes the series, checks instrument entitlement, and binds its digest to the one-time ticket.
- Ticket consumption checks the same Origin and series digest; subscription rechecks the canonical series; renewal issues a ticket against the existing series and rechecks entitlement.
- Origin allowlisting and exact-Origin binding are present in the in-memory and Redis-backed ticket stores.
- Repository tests include cross-Origin replay rejection, same-Origin renewal, entitlement revocation, and a 1s-ticket/5s-subscription mismatch rejection.
- This is source/test evidence, not a production-host acceptance result.

### 2. Frontend transport and lifecycle — SOURCE VERIFIED; DEVICE ACCEPTANCE PENDING
- Client source includes HTTPS-to-WSS URL derivation, Firebase ticket exchange over HTTPS, heartbeat/pong timeout, ticket renewal, sequence and digest validation, replay cursor, resnapshot handling, durable ACK negotiation only when advertised, and timer cleanup.
- Supervisor source waits for the authoritative close before opening a replacement connection.
- Real Android WebView background/foreground, process recreation, network handover, and reconnect takeover have not been accepted on the user's device.

### 3. GitHub branch, PR, and current CI evidence — GOVERNANCE RECONCILED
- Active branch: `work/batch95-websocket-ack-protocol`.
- PR #13 is OPEN, unmerged, and GitHub reports `mergeable=false`.
- Fresh compare against `phase-2/market-data-foundation` at audit start: **317 commits ahead / 16 behind**, status `diverged`; Batch 131 then added documentation-only commits, so the ahead count has increased. The branch remains 16 commits behind; merge base `4979bd4a69dfd37b4571a125790150931c4154ee`; base tip `106082a92b1876125ccdf24065b751c000f1de8a`.
- This corrects the Batch 130 wording that described the branch as having no behind commits. Do not merge, rebase, force-push, or retarget without explicit owner authorization.
- Application-code baseline inspected: `3facc4a43f76f29e2570abcc564494f93fc80570`. The connected GitHub status endpoint returned no status checks for this SHA, and the PR-triggered workflow-run lookup returned no runs. Batch 131 added documentation-only commits after that baseline; no current application-code CI success is claimed. Previously documented CI results remain scoped to their exact earlier SHAs.

### 4. Cloudflare ingress and zero-cost boundary — ACCOUNT INVENTORY VERIFIED; LIVE ROUTE ABSENT
- A fresh read-only Cloudflare API inventory on 2 December returned **0 DNS zones and 0 named Tunnels**.
- Repository Tunnel Compose/runbook remains present, with outbound-only cloudflared, health-gated FastAPI startup, token-file secret mount, persistent backend volume, and provider/ACK safety defaults.
- No DNS record, Tunnel, hostname, production WSS endpoint, Worker deployment, or other Cloudflare resource was created.
- The existing Worker/DO proof is synthetic-only and is not a production market-data transport.

### 5. Provider, release, and stage controls — POLICY VERIFIED
- Production configuration explicitly disables/rejects the paid Databento path under the ZERO MONEY policy; Compose also forces its credentials and feature flags off.
- No accepted real production market-data provider/feed is currently configured. No synthetic candles may be presented as real data.
- Durable ACK remains disabled by default pending owner-host Redis/SQLite and end-to-end acceptance.
- Stage 1 remains **30/40 provisional (75%)**. This reconciliation awards no acceptance points.
- Gate 10 remains **0/10 and closed**. Stage 2 is not authorized. Indicator and Scanner Pair feature development remain out of scope.
- APK packaging, signing, provider activation, and final device acceptance remain Stage 6 work.

## Historical CI job-level inspection
The following previously recorded GitHub Actions runs were re-opened and their individual jobs/steps inspected during Batch 131:
- Automated Tests run [46677134702](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46677134702): Test and Build job completed with conclusion SUCCESS; frontend install/audit, synthetic Cloudflare Worker and Durable Object checks, Tunnel Compose validation, frontend tests/build, Redis TLS CA/hostname fixture, backend tests, synthetic SQLite/metrics benchmarks, dependency audit, container build/smoke/image scan, and cleanup steps all completed successfully.
- CodeQL [46677134707](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46677134707): JavaScript/TypeScript and Python analysis jobs both completed SUCCESS.
- OCI ARM64 [46677134711](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46677134711): native ARM64 image build and backend smoke test with unprivileged runtime/persistent volume completed SUCCESS.
- Full Git History Secret Audit [46677134656](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46677134656): complete reachable-history scan completed SUCCESS.

These results establish the terminal outcomes and purposes of those runs. The current PR-head status endpoint still returned no checks, and this inspection did not independently establish that each historical run is attached to the current PR head. They are not production ingress, real-feed, Android-device, or Gate 10 acceptance.

## Schedule
As of 2 December 2026, **22 calendar days** remain until 24 December 2026. The 24 December whole-project APK target is not currently evidenced as achievable: the Stage 1 acceptance gap, owner-controlled public ingress/credentials/persistence, real feed selection, device acceptance, and all later stages remain. This report does not convert those dependencies into green completion claims.

## Status key
- 🟢 Source implementation verified in repository.
- 🟢🟡 Repository configuration or prior CI evidence exists, but live/owner-side acceptance is not complete.
- 🟡 Owner-controlled or device-level proof remains outstanding.
- No status is promoted to green solely from a workflow badge or synthetic test.

## Decision
Continue only Stage 1 work that can be completed and tested without crossing the Stage 2 authorization boundary. Keep Gate 10 closed until WebSocket acceptance is genuinely complete and the owner explicitly authorizes validation. Preserve zero cost and do not deploy or create Cloudflare resources.
