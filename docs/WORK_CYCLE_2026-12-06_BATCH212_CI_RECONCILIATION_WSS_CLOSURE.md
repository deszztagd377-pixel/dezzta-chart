# DEZZTA CHART — Batch 212 Exact-Head CI Reconciliation & Production WSS Blocker Audit

Date: 2026-12-06 (WIB)
Branch: work/batch202-fastapi-redis-server-time-lease
Repository: deszztagd377-pixel/dezzta-chart
Purpose: reconcile stale Batch210/211 status text against live GitHub evidence and isolate the remaining production WSS closure dependencies.
No deployment, DNS/Tunnel change, Cloudflare plan change, billing change, Vercel deployment, or product-code modification was performed.

## 1. Authoritative CI reconciliation

Workflow run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47631406421
Exact tested commit: 0fcd3787c26b1fdf3b16cddb53c2358ded31ec28
Job ID: 146025674944

Live GitHub job readback on 2026-12-06:
- Job status: completed
- Job conclusion: success
- All required numbered steps 1–42: completed / success
- Post-job cleanup steps 80–85: completed / success

Additional coverage verified from step names:
- Cloudflare ingress proxy contract tests (13)
- Synthetic Worker proof (14)
- Production Tunnel ingress Compose validation (15)
- Pinned local workerd runtime (17)
- Durable Object hibernation, alarms, and per-series isolation (18)
- Frontend tests/build and bundle secret scans (19–25)
- Isolated FastAPI WebSocket POC (27)
- Redis TLS CA/hostname enforcement fixture (29)
- Backend tests (31)
- Backend container build (37)
- Backend container + shared Redis guard + persistent-volume smoke test (38)
- Backend container image scan and vulnerability report (39–41)
- Secret/dependency audit enforcement (42)

Correction: Batch211 was written while this run was still in progress. Its statements that step 37 was running and steps 38–42 had not started are stale. The live job readback now supersedes those statements. Batch210's "exact repository test run YELLOW" is also superseded: the exact-head workflow is GREEN. This is not a new test run; it is a correction based on the completed existing run. Do not rerun these green checks without a code/configuration change that warrants it.

## 2. What this CI proves — and does not prove

GREEN:
- Exact-head repository workflow completed successfully.
- Backend test suite and container runtime smoke test passed.
- Container image scan/report steps and final audit enforcement passed.
- Cloudflare ingress contract and local workerd/DO tests passed.

Not proven by this CI:
- Public production hostname/TLS reachability.
- Public WSS HTTP 101 through the deployed Worker/ingress.
- Real authenticated ticket issuance against production Firebase.
- Real bidirectional production market-data payloads.
- Production provider entitlement/session and payload correctness.
- Native Android application runtime integration.
- Production reconnect/replay under a real network interruption.

No claim of WSS Production 100% is made from CI alone.

## 3. Production origin and Origin-policy source boundary

Owner statement on 2026-12-06: production origin is successful. Record this as OWNER-CONFIRMED GREEN, not independently probed.

Active branch source readback:
- backend/app/main.py blob 599dcc3cdfff9c34e8ff27353bc49f4b82e83d2b
- backend/app/websocket_origin_policy.py blob 776204a05bcbda5538d3e8584d1cde145dda18d7
- backend/tests/test_websocket_origin_policy.py blob 7c487836993882a04b2abda8f8ae41def1e15464

Verified source behavior:
- Browser Origin must exactly match configured allowlist.
- Foreign Origin is rejected even when the Android marker is supplied.
- Production requests with no Origin require X-Dezzta-Client: android.
- Ticket issuance still depends on a verified Firebase principal.
- The Android marker is not authentication and is forgeable.
- Ticket storage receives request Origin, preserving origin binding.

Remaining source/runtime checks:
- Confirm actual Android transport and whether it sends Origin or the explicit native marker.
- Verify ticket TTL, one-time consumption, subject binding, entitlement checks and rate limits on the deployed production path.
- Do not widen CORS allowed headers unless the actual Android client uses a browser/WebView transport requiring preflight.

## 4. Five-angle engineering review

### Technical mechanism
The repository has a tested ingress contract, local Worker runtime proof, FastAPI WebSocket POC, Redis TLS fixture, and container smoke coverage. The missing proof is the external production path joining Cloudflare ingress to the owner-confirmed origin and a real provider stream.

### Security and abuse surface
A native-client header is spoofable; it cannot be treated as app attestation. Firebase identity and server-issued short-lived, single-use, subject-bound tickets remain mandatory. Public WSS must reject invalid/expired/replayed tickets and foreign browser origins.

### Cost and quota
No billing or plan entitlement is established by CI. Batch211's Cloudflare inventory recorded usage_model=standard for both Worker scripts; this is not evidence of Free entitlement. Keep Workers Paid and all paid services disabled. Do not create additional DO message-per-tick paths or run quota-consuming deployments as a substitute for production evidence. Zero-cost status remains [PERLU VERIFIKASI] until account billing/plan is inspected under explicit authorization.

### Real-world operations
A real production test needs the exact public WSS endpoint and a valid production identity/ticket. A successful HTTPS origin response alone cannot establish WebSocket Upgrade, bidirectional flow, or provider delivery.

### Delivery constraints
There are 18 calendar days from 2026-12-06 to 2026-12-24. Stage 1 must reach 40/40 before Gate 10; Gate 10 requires owner authorization; Stages 2–6 and final APK remain gated. Scanner Pair implementation is still deferred until WebSocket Production is fully proven and the stage gate is authorized.

## 5. Architecture decision

Winning strategy: keep the existing Cloudflare Worker ingress as the WebSocket establishment/proxy boundary and the FastAPI origin as the authenticated session/data authority. Keep the global WebSocket Server ON/OFF independent from the seconds-timeframe quota switch. Do not route every market-data message through a Durable Object RPC. Avoid new paid services, paid Workers, Vercel deployments, and production resource creation during proof gathering.

Reason: it preserves the existing tested architecture and avoids adding request-counting/storage surfaces before production behavior is demonstrated.

## 6. Red-team / premortem — five highest-risk gaps

| Risk | Root cause | Early signal | Blast radius | Hard prevention | Fallback |
|---|---|---|---|---|---|
| Public WSS cannot upgrade | Worker route/hostname/origin binding mismatch | TLS works but Upgrade is not 101 | All real-time clients | Probe exact public WSS route and inspect deployed route config | Keep server master OFF; correct route before activation |
| Ticket rejected in production | Firebase audience/issuer/config or ticket store mismatch | HTTP ticket request denied or ticket unavailable | Authenticated session establishment | Validate deployed identity config and one-time ticket lifecycle | Keep local POC; do not bypass identity |
| No real market data | Provider entitlement, dataset, symbols, or live session not configured | WSS opens but no validated market events | Scanner/chart data path | Verify provider session and entitlement separately | Mark provider disconnected; never synthesize live proof |
| Android client cannot authenticate | Actual transport differs from assumed Origin behavior | Native request lacks expected header or browser preflight fails | Android release readiness | Inspect actual client transport and test exact request | Use allowlisted HTTPS Origin where available; do not treat marker as auth |
| Zero-cost boundary breached | Workers Paid/other paid product or over-quota resource enabled | usage_model standard, paid subscription, unexpected usage | Account billing | Keep paid products disabled; explicit plan/quota review before resource changes | Disable affected feature and revert to free-tier-safe configuration |

## 7. Quantitative operating guard

- One public WSS connection establishment is one Worker request; do not add per-tick Worker fetches.
- Durable Object usage has separate request/duration/storage accounting; avoid one DO request per quote/bar update.
- Seconds-based timeframes remain opt-in and bounded by the existing allowlist.
- The server master switch remains independent and must be capable of disabling the gateway without changing timeframe preferences.
- No numeric production capacity is asserted until provider, connection limits, message sizes, and free-tier account entitlement are evidenced.

## 8. Ordered closure checklist

1. Locate the exact public WSS hostname/route from non-secret deployment configuration. Definition of done: endpoint is unambiguously tied to the deployed Worker and origin; verification: read-only Cloudflare route/script metadata.
2. Probe public HTTPS/TLS and WSS Upgrade. Definition of done: valid certificate/hostname and HTTP 101 on the intended WSS route; verification: external handshake evidence, not an ordinary HTTPS GET.
3. Verify production ticket issuance. Definition of done: Firebase-verified principal receives a short-lived, subject-bound ticket; verification: production request and redacted response metadata.
4. Verify ticket rejection cases. Definition of done: expired, replayed, wrong-subject and foreign-Origin tickets are rejected; verification: automated negative tests against production-safe test identity.
5. Verify real bidirectional provider stream. Definition of done: server receives valid provider payload and authenticated client receives it over the same production WSS session; verification: redacted event metadata and sequence/cursor continuity.
6. Verify reconnect/replay. Definition of done: reconnect resumes from a valid cursor or explicitly requires a resnapshot without silent data loss; verification: controlled disconnect/reconnect test.
7. Verify Android integration. Definition of done: exact Android networking implementation establishes the same authenticated ticket/WSS flow; verification: Android runtime test. This may require the owner's phone if no remote Android runtime exists; do not claim it can be independently proven if the toolchain cannot access that device.

Plan B trigger: if no public WSS hostname/route can be identified from existing non-secret deployment configuration, stop production probing rather than guessing endpoints or changing DNS. Keep the service master switch OFF and classify the missing deployment binding as a release blocker.

## 9. Status ledger

| Item | Status |
|---|---|
| Exact-head CI run 47631406421 | GREEN |
| Backend tests and container smoke | GREEN |
| Container image scan/report/enforcement | GREEN |
| Cloudflare ingress contract/local runtime tests | GREEN |
| Batch210 Origin policy source | GREEN |
| Owner-confirmed HTTPS origin | GREEN — owner-confirmed, not independently probed |
| Public HTTPS/TLS endpoint | [PERLU VERIFIKASI] |
| Public WSS HTTP 101 | [PERLU VERIFIKASI] |
| Production Firebase ticket exchange | [PERLU VERIFIKASI] |
| Production real provider bidirectional stream | [PERLU VERIFIKASI] |
| Production reconnect/replay | [PERLU VERIFIKASI] |
| Android runtime integration | [PERLU VERIFIKASI] |
| Cloudflare Free-vs-Paid account entitlement | [PERLU VERIFIKASI] |
| WebSocket Production 100% | LOCKED |
| Stage 1 40/40 | NOT YET ESTABLISHED |
| Gate 10 | LOCKED pending 40/40 + owner authorization |
| Scanner Pair implementation | DEFERRED |
| Final APK | Stage 6 only |

## 10. Evidence integrity

This batch performed a live readback of the existing workflow job and read back the active source files. It did not create a new test run or deployment. It corrects stale documentation only. No production WSS success, billing-free entitlement, Android runtime success, or final release is claimed.
