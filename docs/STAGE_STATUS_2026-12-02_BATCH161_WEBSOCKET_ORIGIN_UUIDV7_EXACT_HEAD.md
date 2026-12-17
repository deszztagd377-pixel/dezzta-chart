# Batch 161 — WebSocket Origin, UUIDv7 and exact-HEAD production-boundary reconciliation

**Date:** 2 December 2026  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**Exact source HEAD tested:** `ff7f518b1cb7bd7be917f796c1808ae21b7d322b`  
**PR:** [#18 — OPEN, unmerged](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18)  
**Exact-head workflow:** [Automated Tests #46886372676](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46886372676)  
**Deadline:** 24 December 2026 — 22 calendar days remain by date difference.

## Executive result

Two source-level WebSocket correctness/security gaps were addressed on the active work branch, and the resulting exact HEAD completed the complete repository workflow successfully.

1. Backend WebSocket Origin behavior now has explicit regression coverage for rejection of a non-allowlisted Origin and acceptance of an exact allowlisted Origin.
2. The browser OHLCV WebSocket client now accepts canonical RFC 9562 UUID versions 1–8, matching the backend/ticket contract. A UUIDv7 acceptance and unsupported-version rejection test was added.

**Exact-head CI: SUCCESS — 45/45 workflow steps.** This verifies the repository code and isolated test fixtures. It does not establish a deployed public WSS endpoint, owner-host runtime, live provider connectivity, or physical Android acceptance.

## 1. Commits in this batch

- `5f9d3581c0e376d51b202513a7f4a0faefbc7810` — backend tests for exact Origin allowlist acceptance and untrusted Origin rejection.
- `d6c6150924ca93dcab27d4dadf51d5702dda3b67` — frontend OHLCV WebSocket canonical UUID validation widened from versions 1–5 to RFC 9562 versions 1–8.
- `ff7f518b1cb7bd7be917f796c1808ae21b7d322b` — frontend UUIDv7 regression coverage and unsupported UUID-version rejection.

The branch HEAD was read back from GitHub and matched the exact SHA tested by run #46886372676.

## 2. Five distinct engineering review lanes

| Lane | Scope and evidence | Status |
|---|---|---|
| A — Browser transport identity | `src/services/ohlcvWebSocketClient.ts` accepts canonical UUID v1–8; new UUIDv7 and unsupported-version regression test. Exact-head frontend suite passed. | 🟢 Source + exact-head CI verified |
| B — Backend Origin policy | `backend/app/main.py` compares a supplied Origin against exact `cors_allowed_origins` before accepting the socket. New tests cover untrusted Origin close code 4403 and exact allowlisted Origin. Missing Origin remains permitted for possible native-client compatibility; it has not been tightened without Android evidence. | 🟢 Source + exact-head CI verified |
| C — Cloudflare ingress contract | Existing strict route/method/query allowlists, duplicate-query rejection, credential-like query-key rejection, HTTPS upstream validation, Upgrade checks and header allowlist remain covered by Node/workerd fixtures. | 🟢 Local contract/runtime fixtures verified; 🟢🟡 public deployment pending |
| D — CI, dependencies and container | Backend/frontend tests, isolated Redis TLS fixture, dependency audit, backend container build/smoke, configured HIGH/CRITICAL Trivy scan and report upload all completed. | 🟢 Exact-head CI verified |
| E — Owner environment, billing and Android operations | No public production WSS, owner Firebase E2E, owner Redis persistence/replay acceptance, physical Android lifecycle, or account-wide billing reconciliation was created or proven by repository CI. | 🟢🟡 external acceptance pending |

These lanes are distinct review domains. No CI result is promoted into owner-environment acceptance.

## 3. Exact-head CI evidence

Run [#46886372676](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46886372676):
- Source SHA: `ff7f518b1cb7bd7be917f796c1808ae21b7d322b`.
- Workflow: terminal **SUCCESS**.
- Job: `Test and Build`, **45/45 steps completed successfully**.
- Frontend: **35 test files, 355 tests passed**.
- Backend: **1,539 passed, 1 skipped, 6 warnings in 54.65 seconds**.
- Dedicated Redis TLS CA/hostname/ACL fixture: **1 passed** in its isolated workflow step. The one aggregate-suite skip is therefore separately exercised by the dedicated fixture; the fixture remains CI-only, not owner-host proof.
- Pinned local workerd Durable Object suite: **27 tests passed**.
- FastAPI WebSocket POC, Cloudflare ingress contract, isolated synthetic Worker proof, local workerd Worker tests and Durable Object isolation/hibernation tests completed successfully.
- Frontend build and source/bundle credential scans completed successfully.
- Backend dependency audit: **No known vulnerabilities found**.
- Trivy backend image scan: **0 HIGH/CRITICAL findings** across the scanned Alpine 3.24.4 OS and Python package targets. This is the configured severity scope, not a claim that every possible vulnerability or risk is absent.
- Backend container build and shared Redis/persistent-volume smoke completed successfully.
- Synthetic WebSocket ACK, SQLite outbox and metrics collector benchmark artifacts were uploaded. They are fixture measurements, not production capacity or latency guarantees.
- Container vulnerability report artifact: [run artifact #15606991918](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46886372676/artifacts/15606991918).

The previous run #46886085832 also completed successfully on the earlier SHA `5f9d3581c0e376d51b202513a7f4a0faefbc7810`; it is not used as a substitute for the exact-head run above.

## 4. Origin policy interpretation

The backend checks a supplied Origin before accepting the WebSocket. A supplied Origin outside the exact configured allowlist is closed with code 4403. The accepted-origin regression test exercises the configured local test origin.

The implementation intentionally allows a missing Origin header at present. Browsers normally send Origin for WebSocket handshakes, while native clients may omit it. A blanket missing-Origin rejection could break the Android/native transport without proving a security improvement for the intended client. The correct next proof is an actual Android WebView handshake with the release build and a trusted public HTTPS/WSS origin. No claim is made that the Android behavior has already been tested.

## 5. WebSocket production acceptance boundary

The exact-head CI validates repository code and synthetic/local fixtures. Production acceptance is still incomplete because there is no evidenced:
1. Owner-controlled reachable backend origin and public HTTPS/WSS hostname.
2. Live Cloudflare application ingress connected to that origin.
3. Real Firebase project token signature, issuer/audience, expiry/revocation and entitlement E2E.
4. Owner Redis TLS/ACL, shared ticket/lease, restart and durable receipt/replay continuity.
5. Real provider/source runtime accepted for the intended deployment and its documented no-cost quota/terms.
6. Physical Android WebView handshake, background/foreground, process recreation and network handover.
7. End-to-end event-to-screen latency measurement, soak, quota, retention, alert, backup and restore acceptance.

The Worker tests do not deploy the Worker. The FastAPI POC and workerd fixtures remain local/synthetic evidence. No synthetic candle or benchmark is represented as a real provider feed.

## 6. Stage and feature controls

- Stage 1: **30/40 provisional (75%)**, unchanged. Owner-evidence criteria still open: **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39**.
- Gate 10: **0/10 formally validated; locked**.
- Stages 2–6: remain gated. Stage 2 is not authorized until Stage 1 reaches 40/40 and the owner explicitly approves the transition.
- WebSocket production acceptance: **not 100%**.
- Second-based timeframe permission remains default OFF with an empty verified live-second allowlist. It is a fail-closed UI permission guard, not a provider-side quota switch.
- Indicator implementation and Scanner Pair remain deferred.
- Final APK release remains Stage 6 only; no final APK was produced.

## 7. ZERO COST and change-control record

- No Vercel deployment.
- No Cloudflare application Worker deployment, DNS change, Tunnel creation, Durable Object namespace creation, plan change or paid resource creation.
- No paid provider, hosting, domain, monitoring or subscription enabled.
- No PR merge, rebase, retarget or force-push; PR #18 remains OPEN and unmerged.
- App repository `main` remains untouched.
- No production secrets were added to source.
- The cancelled 10-minute automation remains cancelled; no interval automation was recreated.
- The Cloudflare Workers Free screenshot previously recorded in Batch 159 remains evidence of the plan selector at screenshot time only. The API `usage_model: standard` mismatch and account-wide billing/add-on/invoice status remain unresolved. No billing setting was changed.

## 8. Schedule and next order

There are 22 calendar days from 2 December to 24 December 2026. The all-six-stage/APK target is a schedule objective, not a verified delivery guarantee. Repository work can proceed in parallel across independent code/test/security/documentation lanes, but external acceptance still depends on owner-controlled infrastructure, identity, billing evidence and physical Android testing.

Next execution order:
1. Preserve this exact-head CI evidence and continue read-only reconciliation of the ten open Stage 1 owner-evidence criteria.
2. Do not create billable infrastructure while Cloudflare usage-model/account billing evidence is unresolved.
3. Complete WebSocket production acceptance only when an actually reachable owner-controlled runtime and trusted origin exist.
4. Re-score Stage 1 only against the formal acceptance matrix; then seek explicit authorization for Gate 10.
5. Keep Stage 2–6, indicators, Scanner Pair and final APK within their ordered stage gates.

## 9. References

- [RFC 9562 — UUIDs](https://www.rfc-editor.org/rfc/rfc9562.html)
- [Cloudflare Workers WebSocket API](https://developers.cloudflare.com/workers/runtime-apis/websockets/)
- [Cloudflare Durable Objects WebSocket best practices](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)
- [Cloudflare Workers pricing and Free limits](https://developers.cloudflare.com/workers/platform/pricing/)
- [Firebase Admin ID-token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens)
