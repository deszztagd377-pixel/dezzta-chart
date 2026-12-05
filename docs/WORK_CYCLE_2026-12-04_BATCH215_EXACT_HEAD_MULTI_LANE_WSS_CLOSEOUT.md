# Batch 215 — exact-head multi-lane WSS closeout and zero-cost gate

Date: 4 December 2026  
Target: 24 December 2026 (**20 calendar days remain**)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR: [#19](https://github.com/deszztagd377-pixel/dezzta-chart/pull/19) — OPEN / DRAFT / UNMERGED  
Audited source head: `e9178422630fbccc7dc201b2009049e155ab310d`  
Exact-head workflow run: [#47288404761](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47288404761) — terminal SUCCESS, event `push`, commit matches the audited head.

## Executive decision

The current WebSocket transport implementation has strong repository-level and local workerd evidence. **Production WSS is not accepted as complete.** There is no verified production origin, no deployed production-ingress Worker, no real live market-data feed, and no owner-environment Firebase/Redis end-to-end acceptance. The exact-head CI success does not close those external integration gates.

No runtime code was changed in this batch because the remaining blockers are external prerequisites, not a demonstrated source defect. No production deployment, Vercel deployment, paid-plan activation, billing mutation, secret change, or APK release was performed.

## Five parallel engineering lanes

### Lane 1 — Cloudflare ingress and real WebSocket transport

- 🟢 Worker source syntax and ingress contract: passed on the exact audited head.
- 🟢 Ingress Node contract suite: **17/17**.
- 🟢 Wrangler manifest contract suite: **3/3**.
- 🟢 Pinned local workerd suite: **6/6**. Test 5 executes a WebSocket handshake and bidirectional frames through a service-bound origin fixture; this is a real workerd runtime exchange, not merely a mocked HTTP status.
- 🟠 Public production-ingress Worker: not deployed / not found in the account inventory at the previous read-only audit.
- 🟠 Public origin: no verified HTTPS origin URL or live upstream handshake is available.
- Interpretation: proxy mechanics are tested; the production endpoint is not live.

### Lane 2 — Authentication, subscription admission, and second-timeframe quota guard

- 🟢 Ticket issuance rejects second-based intervals unless the backend enable flag is true and the requested interval is explicitly allowlisted.
- 🟢 WebSocket subscription independently applies the same backend gate, so bypassing the ticket endpoint does not bypass the subscription check.
- 🟢 Backend defaults are fail-closed: `WEBSOCKET_LIVE_SECOND_TIMEFRAMES_ENABLED=false`, with an empty second-timeframe allowlist.
- 🟢 Frontend has no verified live second-timeframe entries; the 1s–45s controls remain unavailable even when the local preference is opted in.
- 🟠 The UI preference is not a remote server kill switch. The backend environment gate is the server-side safety boundary, but a user-operated authenticated ON/OFF control that changes upstream demand at runtime is not evidenced as implemented.
- Decision: keep all second-based live subscriptions disabled. Do not connect a provider or consume second-level upstream quota until a real provider and a server-owned demand-control design are accepted.

### Lane 3 — Client lifecycle and Android readiness

- 🟢 Frontend test suite: **36 test files passed**.
- 🟢 Frontend build and source/bundle credential scans passed.
- 🟢 Android host preflight and immutable preview-publisher checks passed in CI.
- 🟠 These checks are not physical Android handset acceptance. No device E2E, background/foreground handover, mobile-network switch, battery/doze, or APK installation test was performed in this batch.
- No APK was produced; final APK remains Stage 6 only.

### Lane 4 — Zero-cost, Cloudflare policy, and deployment restraint

- 🟢 CI zero-deployment policy passed.
- 🟢 Ingress manifest policy passed: workers.dev endpoint enabled, preview URLs disabled, observability disabled, and no Durable Objects/KV/R2/D1/Queues/Hyperdrive bindings declared in the ingress manifest.
- 🟢 Backend suite: **1,555 passed, 1 skipped, 6 warnings**.
- 🟢 Backend dependency audit reported no known vulnerabilities; frontend dependency audit reported 0 vulnerabilities for the audited snapshot.
- 🟢 Fresh Trivy report was retained (artifact ID `15818886289`); the configured gate found no HIGH/CRITICAL OS or library findings in the scanned backend image.
- 🟠 Account-wide zero-cost certification remains unverified. Prior read-only account inventory showed both existing Workers reporting `usage_model=standard`, while the owner dashboard showed Workers Free. Billing Read access was denied. This discrepancy is not resolved by CI or by the ingress manifest.
- Decision: no deploy, no usage-model write, no paid upgrade, no new Cloudflare resource, and no Vercel deployment. The Workers Free dashboard screenshot is not sufficient to certify every Cloudflare product or the entire account at $0.

### Lane 5 — Provider, origin, persistence, and production data reality

- 🟢 Backend source defaults and startup guards are fail-closed when optional Redis runtime wiring is not explicitly enabled.
- 🟢 Ticket and subscription admission validate the canonical series identity and timeframe policy in source.
- 🟠 No owner-controlled production origin, production Firebase identity path, owner Redis TLS/ACL runtime, or durable production publisher/gateway acceptance is demonstrated.
- 🟠 No permanent zero-cost live futures/market-data provider has been established. Databento live access remains disabled under the project's zero-money rule.
- 🟠 The chart's verified sample dataset is daily-only. A real proxy handshake is not equivalent to a real market-data stream.
- Decision: do not synthesize market data or weaken production startup/authentication guards to make readiness appear green.

## Exact-head CI purpose-level result

Workflow run #47288404761 was read back from GitHub and its only job, `Test and Build` (ID `144890606285`), completed SUCCESS. All 46 listed job steps, including setup and cleanup, reported success. Relevant purpose-specific evidence:

| Check purpose | Result | What it establishes |
|---|---:|---|
| Gitleaks reachable refs/history scan | 🟢 | No detected secret finding under configured scan |
| Zero-deployment policy | 🟢 | Branch workflow did not deploy |
| Cloudflare ingress exposure policy | 🟢 | Manifest satisfies configured free-endpoint/no-extra-binding policy |
| Ingress Node contract | 🟢 17/17 | Source route, origin, header, query and fail-closed contracts |
| Wrangler manifest contract | 🟢 3/3 | Manifest constraints |
| Local workerd integration | 🟢 6/6 | Local runtime proxy and bidirectional WebSocket fixture |
| Durable Object test suite | 🟢 38 tests | Local synthetic runtime behavior only |
| Frontend tests/build | 🟢 36 files | Frontend unit/build integrity |
| Backend tests | 🟢 1,555 passed / 1 skipped | Backend unit/integration fixtures |
| Container security gate | 🟢 | Fresh report; configured HIGH/CRITICAL threshold clear |
| Public WSS / real feed / owner environment | 🟠 NOT TESTED | Not established by this workflow |

## Gate and stage ledger

| Deliverable | Status | Evidence / reason |
|---|---|---|
| Repository WSS source contract | 🟢 | Exact-head tests passed |
| Local workerd WebSocket exchange | 🟢 | 6/6 runtime suite |
| Production ingress Worker | 🟠 | Not deployed; cost gate and origin unresolved |
| Public production origin | 🟠 | No verified owner origin |
| Real live data provider | 🟠 | No accepted permanent-zero-cost source |
| Runtime second-timeframe ON/OFF demand control | 🟠 | Backend fail-closed gate exists; user-operated runtime kill switch not proven |
| Owner Firebase + Redis E2E | 🟠 | Not accepted in owner environment |
| Physical Android acceptance | 🟠 | CI preflight only |
| Account-wide $0 certification | 🟠 | Workers Free vs `standard` metadata discrepancy; Billing Read unavailable |
| Stage 1 | 🟠 **30/40 provisional** | No score increase claimed |
| Gate 10 | 🔒 **0/10 locked** | Must follow Stage 1 40/40 evidence |
| Stage 2–5 | 🔒 Locked | Stage order preserved |
| Stage 6 / final APK | 🔒 Locked | Final APK only at Stage 6 |

## Next execution order

1. Resolve the production origin and runtime ownership contract without asking the client to expose credentials in chat.
2. Complete a source-level server demand controller design for second timeframes, including immediate release of upstream leases/subscriptions on OFF, cancellation propagation, and tests that assert provider demand reaches zero.
3. Validate production authentication, entitlement/revocation, durable replay, snapshot recovery and Redis ownership against an authorized real environment.
4. Reconcile Cloudflare account usage-model and billing evidence before any Worker deployment.
5. Only after the above are evidenced, perform a deliberately budgeted production ingress deployment and external WSS handshake/soak test.
6. Re-run exact-head CI after every code change; then reassess Stage 1 criteria. Gate 10 remains closed until Stage 1 is 40/40.

## Integrity and scope

This batch records actual source and CI evidence; it does not convert local fixtures into production acceptance. It intentionally makes no false 100% claim. Scanner Pair implementation remains deferred until the WebSocket production acceptance is complete. Indicator development remains deferred. No live trading signal, directional prediction, or synthetic market-data source is introduced.
