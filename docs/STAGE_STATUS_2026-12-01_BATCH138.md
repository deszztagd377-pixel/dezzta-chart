# DEZZTA CHART — Stage Status & WebSocket Evidence
**Cut-off:** 1 December 2026  
**Target:** 24 December 2026  
**Calendar time remaining:** 23 days  
**Repository:** `deszztagd377-pixel/dezzta-chart`  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**Code/test evidence SHA:** `16e0722e985c56971e2204a39f39f698109d7ecc`  
**PR:** [#18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18) — open, unmerged  
**Exact-SHA CI:** [run #46577322606](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46577322606) — terminal SUCCESS

## Status legend
- 🟢 **Verified:** directly supported by test output, source inspection, or a live read-only account response.
- 🟢🟡 **Partially verified:** implementation/test evidence exists, but production or owner-device acceptance remains outstanding.
- 🔵 **Not started / gated:** intentionally held behind the agreed stage boundary.
- A successful CI job is evidence only for the checks that it actually executes. It is not a substitute for public endpoint, owner credentials, or Android-device acceptance.

## 1. Exact-head CI and test evidence

Run #46577322606 completed successfully on code/test SHA `16e0722e985c56971e2204a39f39f698109d7ecc`. The single GitHub Actions job completed **45/45 steps**.

| Workstream | Evidence on the tested SHA | Status |
|---|---|---|
| Cloudflare ingress proxy | Real local-workerd WebSocket handshake and bidirectional frames through a service-bound origin passed | 🟢 |
| Ingress security contract | Route/method checks, upgrade requirement, auth-header forwarding, and spoofed proxy-header stripping tests passed | 🟢 |
| Synthetic Cloudflare Worker / Durable Object | Pinned local workerd and DO runtime suites completed successfully | 🟢 |
| FastAPI WebSocket POC | **17/17** unittest cases passed | 🟢 |
| Backend suite | **1,522 passed, 1 skipped, 6 warnings** in 60.57 seconds | 🟢🟡 |
| Redis TLS/ACL integration fixture | Dedicated ephemeral TLS test: **1 passed**; TLS-only Redis AOF/ACL survived container restart | 🟢 |
| Frontend | Unit tests, production build, and source/bundle secret scans completed successfully | 🟢 |
| Android release preparation | Read-only host preflight and immutable preview-publisher tests passed; this is not a final APK/device acceptance | 🟢🟡 |
| Backend container | Build, shared-Redis smoke, image scan, report export and cleanup steps completed | 🟢 |
| Dependency/security controls | npm/pip audit and full reachable-ref Gitleaks steps completed successfully | 🟢 |

The single skip in the broad backend suite is expected for the TLS integration test when that suite runs without the dedicated fixture variables. The same integration test was executed separately in the dedicated CI fixture step and passed once. The separate pass is recorded; the broad-suite skip is not hidden or relabelled.

The ingress WebSocket test now checks more than a mocked 101 response: it opens a workerd WebSocket through the ingress Worker, confirms the echo round-trip, verifies that the browser `Origin` and authorization survive forwarding, and verifies that spoofable `Forwarded` / `X-Forwarded-*` / `X-Real-IP` headers are removed.

## 2. Five parallel engineering lanes

1. **Transport and protocol:** browser/client heartbeat defaults, ticket renewal, reconnect state, ingress route contract and actual local-workerd WebSocket proxy round-trip reviewed.
2. **Cloudflare edge and account topology:** live read-only inventory, Workers.dev subdomain, Worker scripts, Tunnel inventory and Durable Object namespace inventory checked.
3. **Backend identity and durable storage:** Firebase verifier, entitlement gate, one-time ticket path, Redis shared guard, ACK lease and SQLite event/receipt logic reviewed; dedicated Redis TLS/ACL/AOF fixture executed in CI.
4. **POC, frontend and security:** FastAPI POC tests, frontend unit/build, secret scans, npm/pip audit and Gitleaks checked.
5. **Android, delivery and cost governance:** Android preflight/publisher tests, Vercel deployment history, Cloudflare free-tier quotas, stage gate boundaries and deadline reviewed.

These are five distinct repository/operations workstreams. They do not mean five live production services have been deployed.

## 3. Cloudflare live account inventory — read-only

The latest account API check returned:

| Resource | Current count | Interpretation |
|---|---:|---|
| DNS zones | 0 | No custom-zone hostname is available in the connected account |
| Named Cloudflare Tunnels | 0 | No Tunnel currently forwards to an owner-operated origin |
| Worker scripts | 2 | `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe` |
| Durable Object namespaces | 0 | No application DO namespace has been provisioned |
| Workers.dev account subdomain | `deszztagd377` | Subdomain identifier is present; this does not prove an application Worker route is deployed |

Neither existing Worker is the chart's production market-data ingress. The runner relay dispatches repository preflight work; the lifetime probe is synthetic-only. No production WSS application endpoint is claimed.

A Cloudflare Tunnel is not a backend host. It forwards traffic to a service that must already be running and reachable on an owner-controlled origin. No such public FastAPI origin was established by this inventory.

## 4. Zero-cost capacity model — hard limits, not unlimited service

Official Cloudflare references checked on 1 December 2026:

- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/): Free plan currently lists 100,000 Worker requests/day and 10 ms CPU time per HTTP request.
- [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/): Free plan currently lists 100,000 DO requests/day and 13,000 GB-s/day. Requests include HTTP requests, RPC sessions, WebSocket messages and alarms. Outgoing WebSocket messages and incoming WebSocket protocol-level ping frames are not charged; incoming application WebSocket messages use a 20:1 request-billing ratio.
- [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/): SQLite-backed DO storage is subject to Free-plan account limits and per-object limits.

The current browser client sends an application text heartbeat every 20 seconds (not a protocol-level WebSocket ping). A theoretical heartbeat-only budget is therefore:

`86,400 / 20 = 4,320` incoming application messages per continuously connected client per day.

At a 20:1 billing ratio, that is approximately `4,320 / 20 = 216` DO request-equivalents per client per day. The 100,000/day DO request allocation would therefore support at most about `100,000 / 216 = 462` continuously connected clients under the heartbeat-only assumption.

**This is an upper-bound planning calculation, not a capacity promise.** It excludes ACK frames, reconnects, ticket/HTTP calls, alarms, internal RPC calls, provider ingress, and other account workloads. Free-tier overages are hard stop conditions; they must not be allowed to create surprise paid usage. A production design needs a usage budget, backpressure, admission control and an explicit safe-stop policy before public rollout.

## 5. POC and production WebSocket acceptance boundary

| Item | Status | What the evidence means |
|---|---|---|
| FastAPI POC automated suite | 🟢 | 17/17 isolated tests pass |
| Cloudflare synthetic 270-second lifetime probe | 🟢 | Owner-provided evidence: 270,167 ms, 28 pong, normal close; synthetic edge lifetime only |
| Local workerd ingress handshake + frame round-trip | 🟢 | Real local runtime proxy behavior is now exercised |
| Public deployed POC endpoint | 🟢🟡 | Not accepted as current evidence; latest POC deployment records are canceled |
| Public application WSS endpoint | 🟢🟡 | Not established; no application ingress Worker/DO namespace or origin route exists |
| Real Firebase token revocation + entitlement E2E | 🟢🟡 | Source and CI seams exist; owner Firebase production E2E is not evidenced |
| Owner-host Redis TLS/ACL/persistence | 🟢🟡 | Ephemeral CI Redis TLS/ACL/AOF test passed; owner-host service acceptance remains outstanding |
| Durable event/replay/ACK across production restart | 🟢🟡 | Local synthetic DO and backend tests exist; cross-service production E2E is not evidenced |
| Physical Android WSS lifecycle | 🟢🟡 | Device acceptance remains for the owner-controlled Android test phase |
| Market-data provider connection | 🔵 | Intentionally disabled until Stage 6 release activation and provider rights/zero-cost gate |

The current production ingress Worker is an origin proxy. It cannot become a functioning application endpoint until a valid production origin is selected and configured. The other possible direction—native Worker + SQLite Durable Object handling the full app contract—requires a separately implemented and tested Firebase revocation, entitlement, ticket, durable event/replay/ACK and recovery adapter. Neither is production accepted today.

## 6. Stage and gate ledger

| Stage / gate | Current status | Boundary |
|---|---|---|
| Stage 1 — Foundation / security / data integrity | 🟢🟡 **30/40 provisional (75%)** | No new formal points awarded by this test-only change |
| Stage 1 remaining acceptance IDs | 🟢🟡 **8, 20, 25, 30, 31, 34, 35, 36, 38, 39** | Owner-environment / operational acceptance evidence still required |
| WebSocket production | 🟢🟡 | Local test coverage strengthened; public production acceptance remains open |
| Gate 10 | 🔵 **0/10; closed** | Only validate after Stage 1 reaches 40/40 and owner explicitly authorizes |
| Stage 2 — Market data infrastructure | 🔵 | Not started / not authorized |
| Stage 3 — Chart engine / timeframes | 🔵 | Not started / not authorized |
| Stage 4 — Indicators / analytics | 🔵 | Not started / not authorized |
| Stage 5 — Professional UI / tools | 🔵 | Not started / not authorized |
| Stage 6 — Hardening / validation / APK release | 🔵 | Final APK and device acceptance reserved for this stage |

No indicator feature or Scanner Pair work is included. No final release APK is created at this point.

## 7. Vercel and deployment controls

- No Vercel deployment was created for this work cycle.
- The POC project's latest deployment records remain canceled; the app project's READY deployment is on an older source SHA and is not evidence of the current branch's live production state.
- Preview deployments for the active engineering branch remain disabled by the repository's Vercel configuration and are covered by POC tests.
- No Cloudflare Worker, DNS zone, Tunnel, Durable Object namespace or production route was created or changed.
- No paid service, domain, provider subscription or upgrade was used.

## 8. Deadline and execution order

There are **23 calendar days** from 1 December to 24 December 2026. The requested all-six-stage delivery is a high-risk schedule because production WSS acceptance and ten Stage 1 owner-controlled criteria precede Gate 10 and Stages 2–6. CI speed is not the controlling dependency; the controlling dependencies are the production topology, owner Firebase/entitlement evidence, persistent storage acceptance, device E2E and the remaining staged implementation.

Execution order remains:
1. Complete the production WebSocket topology and its real identity/storage/transport acceptance.
2. Close the ten outstanding Stage 1 criteria with direct evidence.
3. Only then validate Gate 10 after explicit owner authorization.
4. Proceed through Stages 2, 3, 4, 5 and 6 in order.
5. Produce, sign, install and accept the final APK only in Stage 6.

## 9. Governance

- PR #18 remains open and unmerged.
- The application repository `main` branch is untouched.
- No merge, rebase, force-push or PR retarget was performed.
- The canceled 10-minute automation remains canceled; no background work is claimed.
- Zero-cost is a hard constraint. Any design that exceeds free limits or requires a paid host/provider is not acceptable without a separate owner decision.
