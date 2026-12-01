# DEZZTA CHART — Stage Status Batch 149: Exact-head WebSocket evidence and production boundary

**Cut-off:** 1 December 2026, 13:05 UTC  
**Delivery target:** 24 December 2026 — 23 calendar days remaining  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**PR:** [#18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18) — OPEN, unmerged  
**Audited HEAD:** `915e09c262a8b4f9b1112d572be90027382e2dcd`  
**Exact-head CI:** [#46651009399](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46651009399) — terminal SUCCESS

---

## 1. Executive decision

The repository-level WebSocket and Cloudflare ingress proof is green on the audited HEAD. Public production WebSocket is **not accepted** because no owner-controlled, reachable FastAPI origin or production ingress deployment is present in the connected Cloudflare account.

This is a strict evidence distinction, not a cosmetic status choice:

- **🟢 Green:** the exact test or inventory operation completed and its stated narrow purpose is proven.
- **🟢🟡 Green-near-yellow:** source/runtime evidence exists, but production or owner-device acceptance is still outstanding.
- **🔵 Locked:** a stage/gate is not authorized to proceed.

No production readiness percentage is awarded from CI alone.

## 2. Exact-head CI: purpose-by-purpose results

Run: [#46651009399](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46651009399)  
Commit: `915e09c262a8b4f9b1112d572be90027382e2dcd`  
Workflow: `DEZZTA CHART - Automated Tests`  
Job: `Test and Build`  
Terminal state: **completed / success**  
Job steps: **45/45 completed successfully**  
Completed: 1 December 2026, 13:00:46 UTC

| CI step group | Purpose actually exercised | Result | Does not prove |
|---|---|---|---|
| Supply-chain scan | Pinned Gitleaks binary verification and reachable Git history scan | 🟢 | Secret absence in unscanned external systems |
| Frontend dependencies | npm install and configured dependency audit enforcement | 🟢 | Runtime performance on physical Android |
| Cloudflare ingress contract | Route/method allowlist, origin validation, query credential rejection, header filtering and fail-closed behavior | 🟢 | Public Worker deployment or real origin reachability |
| Synthetic Cloudflare Worker | Isolated Worker proof in pinned local workerd | 🟢 | Live market-data transport |
| Durable Objects | Hibernation, alarms and per-series isolation simulation | 🟢 | Production namespace provisioning or live multi-user load |
| Frontend | Unit tests, production build, source and built-bundle secret scans | 🟢 | Physical device acceptance |
| Android release tooling | Read-only host preflight and immutable preview publisher tests | 🟢 | Final signed APK or install/upgrade acceptance |
| FastAPI WebSocket POC | Isolated POC test suite | 🟢 | Public ingress connected to the project backend |
| Backend | Backend test suite | 🟢 | Owner Firebase project and host-side production behavior |
| Redis TLS fixture | Test CA/hostname enforcement using an isolated CI fixture | 🟢 | Owner-host Redis ACL, persistence and recovery |
| SQLite/outbox/metrics | Bounded synthetic benchmarks and report uploads | 🟢 | Production capacity or account-wide quota headroom |
| Container | Backend image build, shared-Redis/persistent-volume smoke and image scan | 🟢 | Deployment to an owner-controlled persistent host |

The workflow uploaded these artifacts for the exact run:
- `synthetic-websocket-ack-benchmark` — artifact ID `15488114659`
- `synthetic-outbox-benchmark` — artifact ID `15490330416`
- `synthetic-metrics-collector-benchmark` — artifact ID `15488244754`
- `container-vulnerability-reports` — artifact ID `15489464663`

The benchmark reports are synthetic and are not production SLO certification.

## 3. Six independent engineering workstreams reconciled

### A — Cloudflare account and deployment inventory
Read-only Cloudflare API inventory returned two deployed Worker scripts:
- `dezzta-chart-runner-relay`
- `dezzta-chart-wss-lifetime-probe`

It returned **zero Durable Object namespaces**. The production ingress script `dezzta-chart-production-ingress` is not deployed. The existing scripts are not the public DEZZTA market-data ingress.

Result: 🟢 inventory verified; 🟢🟡 production ingress not deployed.

### B — Production ingress implementation and contract
Source reviewed:
- `cloudflare/production-ingress/worker.mjs`
- `cloudflare/production-ingress/worker.node-test.mjs`
- `cloudflare/production-ingress/worker.miniflare-test.mjs`
- `cloudflare/production-ingress/worker.websocket-origin-fixture.mjs`
- `cloudflare/production-ingress/wrangler.jsonc`

The Worker exposes only `/health`, `/v1/auth/websocket-ticket` and `/ws/market-data`; enforces HTTPS public DNS origin configuration; rejects credentials in query strings; filters upstream headers; requires a WebSocket upgrade for the market-data route; blocks ingress loops; and fails closed if the origin cannot be reached.

The local workerd fixture exercises the proxy handshake contract and bidirectional synthetic frames. This proves Worker transport behavior against a test service, not a public FastAPI connection.

Result: 🟢 local contract; 🟢🟡 public integration pending.

### C — FastAPI identity, ticket and entitlement boundary
Source reviewed:
- `backend/app/main.py`
- `backend/app/identity.py`
- `backend/app/entitlements.py`
- `backend/app/websocket_tickets.py`
- `backend/app/ohlcv_ticket_identity.py`

The backend contains authenticated WebSocket and ticket paths, Firebase Admin token verification with revocation checking, canonical series binding, short-lived single-use tickets and deny-by-default instrument entitlements. Preserve these controls; do not bypass them in a Worker adapter.

The real Firebase signed-token/revocation/entitlement path has not been exercised through a deployed public ingress.

Result: 🟢 source and CI tests; 🟢🟡 owner Firebase E2E pending.

### D — Durable ACK, Redis and replay
Source reviewed:
- `backend/app/ohlcv_ack_session.py`
- `backend/app/ohlcv_redis_ack_lease.py`
- `backend/app/ohlcv_redis_config.py`
- related backend tests for ACK, receipts, leases, replay, publisher and replica lifecycle.

The code has a bounded per-socket ACK event ledger and Redis lease/fencing primitives. CI covers backend tests and an isolated Redis TLS fixture. The ACK capability must remain disabled until the target runtime proves durable receipt commit, lease takeover/fencing, restart/replay recovery and reconnect behavior.

Required guard remains: `WEBSOCKET_CONSUMER_ACK_ENABLED=false`.

Result: 🟢 repository test coverage; 🟢🟡 production Redis/receipt acceptance pending.

### E — Android/client lifecycle and release tooling
CI passed frontend tests/build, secret scans and Android release-tooling checks. This is not equivalent to a real phone test. Physical Android acceptance still needs public WSS, Firebase session lifecycle, app background/foreground, process recreation, network handover, reconnect/replay and close-handshake checks.

No final APK release is claimed. Final release remains Stage 6.

Result: 🟢 tooling checks; 🟢🟡 physical device acceptance pending.

### F — Runtime portability and cost boundary
Batch 148's Cloudflare Python runtime audit remains authoritative: FastAPI's ASGI integration exists, but the current backend dependency/runtime/storage assumptions are not proven portable unchanged to Python Workers. Cloudflare Containers are not selected under ZERO COST because their required allocation is not available on the Free plan.

Do not force a Python Workers migration without dependency-level compatibility proof. Do not use a paid Container, paid Redis, paid host, paid domain or Vercel deployment as a shortcut.

Result: 🟢 compatibility boundary documented; 🟢🟡 zero-cost production topology unresolved.

## 4. Why public production WSS is not yet accepted

The following prerequisites are not evidenced:
1. A reachable, owner-controlled HTTPS origin running the DEZZTA FastAPI service.
2. A configured and verified `PRODUCTION_ORIGIN_URL` Worker secret.
3. A deployed `dezzta-chart-production-ingress` Worker.
4. A production Durable Object namespace if the selected architecture requires it.
5. Real Firebase token, revocation and entitlement E2E through public ingress.
6. Target-host Redis TLS/ACL/persistence/recovery and durable receipt acceptance.
7. Public WSS browser and physical Android lifecycle/network-handover acceptance.
8. Measured load, quota headroom, monitoring, backup/restore and incident recovery.

Cloudflare Tunnel is an ingress path to an existing service; it does not itself host the FastAPI application. A Workers.dev URL for a proxy without an origin would only return the fail-closed response. Deploying that now would not advance production acceptance and would create unnecessary operational surface.

**Decision:** do not deploy the ingress Worker until the origin exists and its HTTPS identity is verified. No Vercel deployment or Cloudflare production resource change was made in this work cycle.

## 5. Stage and gate accounting

| Area | Status | Evidence |
|---|---|---|
| Exact-head repository CI | 🟢 | Run #46651009399 terminal SUCCESS, 45/45 steps |
| Cloudflare ingress source contract | 🟢 | Exact-head contract tests passed |
| Local workerd handshake/frame fixture | 🟢 | Exact-head Miniflare/workerd step passed |
| Backend WebSocket/auth test suite | 🟢 | Exact-head backend test step passed |
| Redis TLS test fixture | 🟢 | Exact-head isolated fixture step passed |
| Public production WSS | 🟢🟡 | Origin, secret, deployment and public E2E absent |
| Stage 1 | 🟢🟡 | 30/40 provisional (75%); ten owner-evidence criteria remain open |
| Gate 10 | 🔵 Locked | 0/10 formally validated |
| Stages 2–6 | 🔵 Locked | Stage sequence not yet authorized |
| Final APK | 🔵 Stage 6 only | No final release claim |

Stage 1 criteria still open: **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39**. This batch adds no Stage 1 acceptance points. CI reruns and documentation do not award owner-environment points.

## 6. Deadline arithmetic and critical path

From 1 December to 24 December 2026: **23 calendar days**.

The critical path is:
1. establish the owner-controlled FastAPI origin and persistent runtime;
2. verify Firebase and Redis production bindings;
3. configure and deploy Cloudflare ingress;
4. pass public WSS lifecycle and physical Android acceptance;
5. close remaining Stage 1 owner-evidence criteria;
6. obtain explicit authorization for Gate 10 validation;
7. proceed through Stages 2–6 in their defined order and produce the final signed APK only in Stage 6.

Independent repository engineering can continue in parallel, but these owner-environment dependencies cannot be bypassed by parallel CI jobs. The 24 December target is high-risk and cannot be guaranteed while the origin and target-host prerequisites remain absent.

## 7. Governance confirmation

- PR #18 remains OPEN and unmerged.
- App repository `main` remains untouched.
- No Vercel deployment was initiated.
- No Cloudflare production Worker, Durable Object namespace, DNS zone or Tunnel was created.
- The 10-minute interval automation remains cancelled.
- No indicator feature development was started.
- No Scanner Pair implementation was started.
- Final APK release remains reserved for Stage 6.
- ZERO COST remains mandatory; free-tier quotas are finite and must be checked before activation.

**Batch 149 outcome:** exact-head repository validation is green. Local Cloudflare and FastAPI WebSocket evidence is materially stronger and now tied to terminal CI run #46651009399. Production WSS remains green-near-yellow until the actual origin, secrets, deployment and owner-device acceptance are evidenced. Stage 1 remains 30/40; Gate 10 stays locked.
