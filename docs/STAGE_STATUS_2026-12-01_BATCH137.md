# DEZZTA CHART — Batch 137 Stage Status & Engineering Evidence
**Cut-off:** 1 December 2026  
**Target:** 24 December 2026  
**Remaining:** 23 calendar days  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**Exact source/documentation HEAD reviewed:** `da660f9c2102c75a5facc17729d315fca8b5860b`  
**PR:** [#18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18) — OPEN, unmerged  
**Exact-HEAD CI:** [run 46447115307](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46447115307)

## 1. Exact-head verification

GitHub Actions run 46447115307 is terminal **SUCCESS** on exact HEAD `da660f9c2102c75a5facc17729d315fca8b5860b`. The single Test and Build job completed **44/44 steps**.

- FastAPI isolated WebSocket POC: **16/16 unittest cases passed**.
- Backend suite: **1,522 passed, 1 skipped, 6 warnings in 73.28 seconds**.
- Redis TLS CA/hostname and ACL fixture step: completed successfully.
- Cloudflare Worker syntax/node tests, pinned local workerd runtime and Durable Object hibernation/alarm/per-series isolation: passed.
- Frontend unit tests, production build, source/bundle secret scans: passed.
- Android read-only host preflight and immutable preview publisher tests: passed.
- Backend container build, shared Redis guard/persistent-volume smoke, image scan and report upload: passed.
- Dependency audit enforcement and full reachable-ref Gitleaks scan: passed.

The one backend skip remains a separately scoped integration test; the successful Redis TLS fixture workflow step is distinct evidence. CI does not establish owner-host production acceptance.

## 2. Owner-provided 270-second probe — accepted within scope

The Cloudflare synthetic-only one-connection probe supplied by the project owner on 30 November records:

| Measure | Result |
|---|---:|
| Required duration | 270,000 ms |
| Observed duration | **270,167 ms** |
| Heartbeat pong | **28** |
| Last ping sequence | 28 |
| Close | Normal |
| Result | **PASS for synthetic edge lifetime** |

This criterion is closed. The owner does not need to repeat the 270-second session.

**Scope boundary:** this probe is not production application routing. It does not establish Cloudflare-to-FastAPI WSS, Firebase signed-token/revocation and entitlement E2E, owner-host Redis TLS/ACL/persistence, durable replay/ACK and restart reconciliation, reconnect/resume across real instances, Android WebView lifecycle, or production monitoring/load acceptance. The earlier Android/Vercel probe was a separate 62,344 ms session and is not substituted for this Cloudflare evidence.

## 3. Five distinct engineering workstreams inspected

1. **WebSocket protocol / client:** isolated POC origin policy, ping/pong, bounded lifetime, ticket and client lifecycle source reviewed; POC tests pass. Production transport still requires public WSS E2E.
2. **Cloudflare edge / Durable Objects:** Worker and DO source, Wrangler configuration, workerd/Miniflare runtime tests, and Tunnel Compose model inspected. Existing deployed Worker is runner relay; no application ingress is provisioned.
3. **Backend identity / storage:** FastAPI ticket, identity, entitlement and Redis guard paths inspected; CI suite and Redis TLS fixture pass. Owner Firebase and owner Redis are not connected for E2E.
4. **Frontend / security / build:** client lifecycle, source/bundle secret scans, frontend tests and build pass in CI. No real authenticated Cloudflare WSS browser session is evidenced.
5. **Android / release / operations:** Android host preflight and preview publisher tests pass. Workflow packages frontend-only debug preview; no integrated backend-on-device lifecycle or final signed APK is accepted.

These are five distinct technical tracks inspected by source and workflow evidence. They are not five live production environments and do not award owner-controlled Stage 1 points.

## 4. Stage ledger

| Area | Status | Evidence / boundary |
|---|---|---|
| Cloudflare synthetic 270-second lifetime | 🟢🟢 | 270,167 ms, 28 pong, normal close |
| Isolated FastAPI POC tests | 🟢🟢 | 16/16 |
| Exact-HEAD CI | 🟢🟢 | 44/44 steps, run 46447115307 |
| Stage 1 | 🟢🟡 | 30/40 provisional; ten owner-controlled criteria remain |
| WebSocket production | 🟢🟡 | Not accepted; public ingress and owner E2E evidence absent |
| Gate 10 | Closed | 0/10; only after Stage 1 40/40 and explicit authorization |
| Stages 2–5 | Not started / not authorized | Preserve stage order; no indicator implementation |
| Stage 6 / final APK | Reserved | Integrated release build, signing, install and device acceptance only in Stage 6 |

Stage 1 open criteria: **8, 20, 25, 30, 31, 34, 35, 36, 38, 39**. These are owner-environment acceptance items, not ten source files that can be closed by writing more code or rerunning CI.

## 5. Production WebSocket critical path

The repository contains a synthetic Cloudflare Worker/DO proof and a separate FastAPI WebSocket backend. The live Cloudflare account inventory most recently read on 30 November showed **0 DNS zones, 0 named Tunnels and 0 Durable Object namespaces**. The existing `dezzta-chart-runner-relay` Worker is not the chart's market-data ingress.

Consequently, the next engineering path is:
1. Finish a Cloudflare-native WSS/DO adapter against the exact existing market-data contract; do not relabel the synthetic fixture as production.
2. Verify server-side Firebase identity, revocation and entitlement before issuing short-lived series-bound tickets.
3. Establish the durable event/snapshot/replay/ACK contract and Redis/DO persistence semantics, including restart and reconnect fencing.
4. Prove quotas, bounded connection/message/queue limits, observability and rollback on a genuinely public zero-cost endpoint.
5. Run real browser and Android lifecycle acceptance against that exact endpoint and commit.

No DNS zone, public hostname, origin host or DO namespace currently exists in the connected Cloudflare inventory. A Cloudflare Tunnel forwards to an existing owner-operated origin; it does not create the missing FastAPI host. Do not deploy or mutate Cloudflare resources without a quota and rollback review. Do not use Vercel deployment as a test substitute; Vercel usage remains protected.

## 6. Schedule and release controls

23 calendar days remain to the owner deadline. Completing all six stages by 24 December is a high-risk schedule because production WSS and ten owner-controlled Stage 1 criteria precede Gate 10 and the remaining stages. The critical dependency is real owner-side infrastructure evidence, not CI throughput.

- PR #18 remains open and unmerged; `main` untouched.
- No Vercel deployment, paid upgrade, domain purchase or Cloudflare resource mutation.
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false`; provider ingestion remains disabled.
- No indicator/scanner feature work; no final APK before Stage 6.
- The cancelled 10-minute interval remains cancelled. No autonomous background work is claimed.
