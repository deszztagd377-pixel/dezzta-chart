# DEZZTA CHART — Batch 136 Stage Status & Engineering Evidence
**Cut-off:** 30 November 2026  
**Target:** 24 December 2026  
**Remaining:** 24 calendar days  
**Branch:** work/batch134-websocket-evidence-reconciliation  
**Source/test baseline HEAD:** `33322105b8fe889535666108f21c6e5c8183d7aa` (documentation checkpoint)  
**PR:** [#18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18) — OPEN, unmerged  
**Latest documentation CI:** [run 46445845263](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46445845263)

## 1. Verified latest result

GitHub Actions reports terminal completed/success for source/test baseline `33322105b8fe889535666108f21c6e5c8183d7aa`. The run completed **44/44 steps successfully**; the run is [46445845263](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46445845263).

| Engineering area | Verified result | Boundary |
|---|---|---|
| FastAPI WebSocket POC | 16/16 unittest cases passed | In-process TestClient; separate from deployed Cloudflare edge lifetime probe |
| Backend integration | 1,522 passed, 1 skipped, 6 warnings | Dedicated Redis integration skip remains; separate Redis TLS CA/hostname fixture passed |
| Cloudflare Worker | Synthetic Worker test passed | Local synthetic runtime, not public ingress |
| Cloudflare Durable Objects | Hibernation, alarms and per-series isolation step passed | Local workerd/Miniflare proof, not deployed namespace |
| Frontend | Unit tests, source secret scan, build and built-bundle secret scan passed | Does not certify backend production |
| Android release engineering | Read-only host preflight and immutable preview publisher tests passed | No final APK or physical-device lifecycle acceptance |
| Supply chain | Pinned Gitleaks history/ref scan and dependency audits passed | CI scan is not a permanent guarantee against future changes |
| Container/runtime | Backend image build, Redis/persistent-volume smoke, image scan and report upload passed | CI fixture, not owner-host infrastructure |
| Synthetic performance | ACK, outbox and metrics collector reports uploaded | Synthetic benchmark only; not provider throughput or production capacity |

Artifacts: container-vulnerability-reports, synthetic-outbox-benchmark, synthetic-metrics-collector-benchmark, synthetic-websocket-ack-benchmark.

Backend test summary: **1,522 passed, 1 skipped, 6 warnings in 54.19 seconds**. The skipped pytest case reports that its isolated Redis TLS fixture was not configured for that case. Separately, the workflow step `Start isolated Redis TLS fixture and test CA/hostname enforcement` completed successfully.

## 2. POC change and protocol evidence

Latest source commits in this continuation:
- d5c4e05175cc5268a6a27fd14864f0025e80ed60 — add same-origin policy to the isolated POC.
- 31dd74d625fb07ec430b72bfcd5bf4a9a7c9df7f — bind the origin guard to the intended /ws route.
- a665f53eb9bba89c99675756873dbce7847d50e9 — preserve native/non-browser client compatibility when the Origin header is absent.

Current POC behavior covered by tests: same-origin browser Origin accepted; cross-origin and empty Origin rejected before protocol-ready data; native clients may omit Origin; synthetic-only health response; bounded 270-second probe configuration under a 300-second function ceiling; ping/pong correlation, session identity, sequence, rate limits, message shape/size and close behavior.

**Owner-submitted Cloudflare lifetime evidence — PASS:** on 30 November 2026 the user supplied the Cloudflare synthetic-only WebSocket probe result for one continuous connection: **270,167 ms (04:30/04:30)** against a 270,000 ms target (+167 ms), **28 pong** heartbeat responses, final ping sequence 28, and **normal close**. The accompanying log records open at 19:32:10 and target reached/normal close at 19:36:40. This satisfies the single-connection 270-second lifetime criterion for that Cloudflare synthetic edge probe; the user is not required to repeat it.

**Scope boundary:** this result is not the production application path. The earlier Android/Vercel POC session was separately observed for 62,344 ms and ended with close code 1006; it did not meet the 270-second duration criterion. The Cloudflare 270-second probe must not be misrepresented as proof of Cloudflare-to-FastAPI production routing, Firebase auth/entitlement, Redis durability, replay/ACK, reconnect/resume, or Android application lifecycle. Those production integration criteria remain open. No new Vercel deployment was made.

## 3. Five parallel engineering tracks evidenced by this CI cycle

1. **WebSocket protocol/POC:** origin policy, native-client compatibility, 270-second probe configuration and 16 tests.
2. **Cloudflare runtime:** pinned local workerd execution, Durable Object hibernation/alarm/isolation tests and Tunnel Compose validation.
3. **Backend identity/storage:** 1,522 backend tests, Redis TLS fixture, backend container and persistent-volume smoke.
4. **Frontend security/build:** frontend tests, server-credential source scan, build and final-bundle secret scan.
5. **Android/release + supply chain:** Android host preflight/publisher tests, Gitleaks history scan, dependency audits and container image report.

These are distinct work types executed by the same exact-head CI workflow. They do not imply five independent production environments are available.

## 4. Cloudflare account inventory and architecture decision

Read-only Cloudflare connector inspection authenticated successfully and returned 2 existing Worker records, 0 DNS zones, 0 named Cloudflare Tunnels and 0 Durable Object namespaces. No Worker, namespace, Tunnel, zone, DNS record, secret, billing setting or deployment was created or changed.

Official documentation establishes that FastAPI is supported on Python Workers through ASGI and native Workers support WebSocket connections. The official FastAPI integration guide does not explicitly establish that DEZZTA's current FastAPI WebSocket route, application lifespan, Redis lifecycle, Firebase revocation checks and durable replay/ACK path run unchanged on Python Workers. A workers.dev hostname avoids a custom domain, but Cloudflare describes it as a Free/hobby website and not business-critical production. Workers Free quotas are finite.

**Engineering decision:** keep Cloudflare as the preferred investigation path, but do not move the existing backend wholesale or label workers.dev business-critical production. Next proof: a minimal pinned Cloudflare-native WSS/DO slice plus a backend dependency/lifespan compatibility matrix. Any live deployment or resource mutation requires explicit approval and a quota/rollback review.

Official references:
- [Cloudflare FastAPI on Python Workers](https://developers.cloudflare.com/workers/languages/python/packages/fastapi/)
- [Cloudflare WebSockets API](https://developers.cloudflare.com/workers/runtime-apis/websockets/)
- [Cloudflare workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)
- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)

## 5. Stage and gate ledger

| Stage / gate | Current status | Evidence / exit condition |
|---|---|---|
| Stage 1 | 🟢🟡 **30/40 provisional (75%)** | Ten owner-side criteria remain open: 8, 20, 25, 30, 31, 34, 35, 36, 38, 39 |
| WebSocket POC | 🟢🟢 **270-second Cloudflare synthetic lifetime probe passed; 16/16 tests passed** | Single-connection lifetime criterion is met. Application-path auth, backend routing, durable replay/ACK and Android lifecycle remain unverified |
| WebSocket production | 🟢🟡 **Not accepted** | Requires Cloudflare public WSS, real auth/entitlement, durable storage/replay, quota/operations and Android E2E |
| Gate 10 | **0/10 — closed** | Only after Stage 1 40/40 and explicit owner authorization |
| Stage 2–5 | **Not started / not authorized** | No indicator implementation until its stage |
| Stage 6 / final APK | **Reserved for Stage 6** | Signed artifact, checksum, install and physical-device acceptance |

The owner-submitted 270-second probe is accepted for its explicitly bounded synthetic edge-lifetime criterion. It does not award production integration or Stage 1 owner-environment acceptance points. No other acceptance points are awarded from source presence, CI, deployment readiness labels or documentation alone.

## 6. Deadline and critical path

24 calendar days remain. The target is complete Stages 1–6, not Stage 1 alone. The Cloudflare synthetic 270-second lifetime checkpoint is now closed; remaining WebSocket production integration work stays on the critical path.

Critical path: (1) prove viable zero-cost Cloudflare WSS ingress without a paid domain or owner PC; (2) prove identity/entitlement and backend dependency portability; (3) prove persistent replay/ACK/restore and quota headroom; (4) complete physical Android lifecycle acceptance; (5) close all ten Stage 1 owner-evidence criteria; (6) obtain explicit authorization and validate Gate 10; (7) execute Stages 2–5 in prescribed order; (8) Stage 6 build/sign/install/verify final APK.

Schedule risk remains high. The missing domain, owner-controlled backend host and owner-side Firebase/Redis evidence cannot be replaced by synthetic CI. Zero cost may require an architecture change rather than the current Tunnel recipe.

## 7. Controls retained

- PR #18 remains open and unmerged; no change to main.
- No Vercel deployment or paid usage was initiated in this cycle.
- No Cloudflare resources or account configuration were mutated.
- WEBSOCKET_CONSUMER_ACK_ENABLED=false; provider ingestion remains disabled.
- No final APK, indicator implementation or scanner implementation was created.
- The cancelled 10-minute automation remains cancelled; no background-work claim is made.