# Batch 210 — exact-head CI artifact audit and Cloudflare quota mathematics

**Date:** 4 December 2026  
**Branch:** `work/batch144-fresh-trivy-container-gate`  
**PR:** [#19](https://github.com/deszztagd377-pixel/dezzta-chart/pull/19) — OPEN / DRAFT / UNMERGED  
**Verified source/documentation head:** `27a02b6bc5e8163e1fc154a7b481f541b690a2ad`  
**CI run:** [#47234389162](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47234389162) — terminal SUCCESS  
**CI job:** `Test and Build` — 48/48 steps successful, zero non-success steps.

## 1. Purpose-level verification

This batch inspected the actual artifacts produced by the exact-head CI run rather than relying on the green workflow badge.

Downloaded and independently parsed:
- `container-vulnerability-reports`, artifact 15789355659
- `synthetic-metrics-collector-benchmark`, artifact 15788396183
- `synthetic-outbox-benchmark`, artifact 15788821422
- `synthetic-websocket-ack-benchmark`, artifact 15788661853

Artifact SHA-256:
- Trivy ZIP: `8a7a2093fc06f389ea9a4adac29814fc25c13d87cd80bc3bf56532607757ccc3`
- Metrics ZIP: `bb5bcd1e97ac8260766738ef36959b86015e93b8d5fa1154b613f930edb0a3dd`
- Outbox ZIP: `8e9ac287c3688305ad6174fc32fc402295f83d7efe50d35d863908aa48cc8028`
- ACK ZIP: `52c08ff31dd5e86990e171a2149a6bfdd289f79b0aeb35355243339ca8454330`

## 2. Security scan artifact

The Trivy JSON identifies the expected image `dezzta-chart-backend:ci` and contains:
- Alpine 3.24.4 OS package result group: zero HIGH/CRITICAL findings.
- Python package result group: zero HIGH/CRITICAL findings.

The CI enforcement step also verified that the JSON report existed, parsed correctly, matched the expected image, contained a Results array, and had no HIGH/CRITICAL OS/library findings.

Scope boundary: this is a severity- and package-type-scoped container report. It is not proof that all severities, all scanner categories, all source code, or a future production host are free of vulnerabilities.

## 3. Metrics collector benchmark — 16 independent OS processes

The JSON declares 899 logical metric series and verifies all 899. It uses 16 independent OS processes with 32 flushes per process: 512 successful flushes per process scenario. Both process scenarios reported SQLite integrity `ok`.

| 16-process scenario | Successful flushes | Lock retries | Flush p95 | Flush p99 | SQLite integrity |
|---|---:|---:|---:|---:|---|
| Simultaneous startup | 512/512 | 66 | 301.75 ms | 548.53 ms | `ok` |
| Production-style startup staggering | 512/512 | 0 | 9.88 ms | 16.20 ms | `ok` |

In this CI run, phase staggering reduced lock retries from 66 to 0 and p95 flush latency by approximately 96.7%. The p99 reduction was approximately 97.0%.

The staggered scenario used the production UUID-prefix phase policy with a 15-second logical cadence, a 0.01 wall-clock scale factor for CI, and phase delays spanning 0–14 logical seconds. The result supports the contention-reduction mechanism; it does not establish production-host latency, a persistent-volume SLA, multi-host SQLite support, or an application-wide capacity guarantee. The benchmark itself labels the counters synthetic and not market data.

The 16-thread case remains more contended in this run: 85 retries, p95 372.31 ms and p99 549.23 ms. The independent-process staggered result is the relevant validation for the production multi-process startup phase.

## 4. SQLite outbox benchmark

The local synthetic outbox artifact records:
- 1,000 bars inserted.
- 1,000 events replayed.
- Two concurrent replay readers, each observing 1,000 events.
- Persist latency p95 2.87 ms and p99 3.33 ms.
- Concurrent replay-page latency p95 1.30 ms and p99 1.54 ms.

This is a single-process SQLite microbenchmark with one writer and concurrent reader threads. It is not a provider, WebSocket reconnect-storm, multi-process, multi-host, or production-host benchmark.

## 5. WebSocket ACK / durable receipt benchmark

The synthetic ACK artifact records:
- 1,000 ACKs across four consumers (250 each).
- 1,000 confirmed Redis TLS lease renewals.
- Four receipt rows and four fence rows verified.
- SQLite integrity `ok`.
- TLS CA validation required.
- Throughput: 1,081.8 ACK/s in this local CI fixture.
- ACK commit + lease-renewal latency p95 10.29 ms and p99 34.99 ms.

This is a synthetic Redis-TLS fixture plus SQLite receipt/fencing benchmark. It is not the owner's production Redis, Firebase, Android app, public WSS, or live market-data provider. Do not treat the throughput as a production capacity commitment.

## 6. Test and build result audit

The completed run reports:
- `Test and Build`: SUCCESS.
- 48 workflow steps: all 48 SUCCESS.
- Backend suite: 1,555 passed, 1 skipped, 6 warnings.
- Dedicated Redis TLS CA/hostname fixture: 1 passed in 0.08 seconds.
- Frontend unit tests: 36 test files passed.
- Frontend source/bundle secret scans: 92 source files and 5 built files checked.
- npm audit output: zero vulnerabilities in the audited frontend dependency snapshot.
- Fresh Trivy report enforcement: passed for the scoped HIGH/CRITICAL OS/library scan.

Warnings and one skipped backend test remain disclosed; the skipped case is not silently counted as a pass. The dedicated Redis TLS fixture is separate and does not convert owner-host Redis acceptance to green.

## 7. Cloudflare Free quota mathematics

Official Cloudflare documentation:
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
- [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
- [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [WebSocket runtime behavior](https://developers.cloudflare.com/workers/runtime-apis/websockets/)
- [Cloudflare WebSockets](https://developers.cloudflare.com/network/websockets/)

The current Workers Free documentation lists 100,000 requests/day and 10 ms CPU per invocation. Cloudflare's Workers pricing page explicitly says a WebSocket connection counts as one request for its initial Upgrade; WebSocket messages routed through a Worker do not each count as requests.

For a theoretical 500 continuously active client connections, if every client reconnects on average every (T) seconds, the daily upgrade count is:

`requests/day = 500 × 86,400 / T`

Consequences:
- At a 5-minute mean connection lifetime: 144,000 upgrades/day, above 100,000/day.
- At a 10-minute mean lifetime: 72,000 upgrades/day.
- At a 15-minute mean lifetime: 48,000 upgrades/day.
- To fit 500 continuous connections under 100,000 upgrades/day, the mean lifetime must be at least 432 seconds (7.2 minutes), even if every daily request is reserved for WebSocket upgrades.
- If only half the quota is reserved for WSS, the mean lifetime must be at least 864 seconds (14.4 minutes).

These are upper-bound quota calculations, not observed traffic. HTTP ticket issuance, health checks, other Workers, and other account activity consume additional budget. The configured backend connection limit of 500 is not a measured active-user count.

Durable Objects have a separate request meter. Their Free pricing page counts HTTP requests, RPC sessions, WebSocket messages, and alarm invocations, and lists 100,000 requests/day plus 13,000 GB-s/day duration. SQLite-backed Durable Objects have a 5 GB account-wide Free storage limit and a 1 GB per-object Free storage limit. Hibernation reduces eligible idle duration usage; it does not make the request meter unlimited.

Architecture decision:
- Keep the current Worker ingress as a bounded proxy design; do not assume each forwarded WebSocket message consumes another Worker request.
- Do not move every high-frequency data message through a Durable Object without a message-rate budget. The synthetic DO proof is not the production data plane.
- Maintain client reconnect backoff, foreground/network gating, snapshot recovery, and connection caps.
- Keep deployment blocked until the actual account plan/billing state and an owner-controlled production origin are verified.

## 8. Production WSS and Stage gate status

This artifact audit does not change production acceptance:
- Local Worker handshake/frame exchange: 🟢.
- FastAPI protocol/auth contracts: 🟢 repository-level tests.
- Public production WSS: 🟠 no deployed Worker/origin and no public authenticated handshake.
- Real provider ingestion: 🟠 live/historical provider flags remain disabled.
- Owner Firebase + production Redis E2E: 🟠 not performed.
- Account-wide billing proof: 🟠 billing read scope unavailable.
- Physical Android acceptance: 🟠 not performed.
- Stage 1: 30/40 provisional; no score increase from this CI run.
- Gate 10: 0/10, locked.
- Stage 2–6: locked pending Stage 1 40/40 and explicit owner authorization.
- Final APK: Stage 6 only.

No production deployment, Cloudflare resource, DNS/Tunnel, paid plan, billing setting, secret, PR merge, or final APK was created or changed.
