# DEZZTA CHART — Batch 217 Capacitor Android Origin Contract

Date: 2026-12-06 (WIB)
Branch: `work/batch202-fastapi-redis-server-time-lease`
PR: [#23](https://github.com/deszztagd377-pixel/dezzta-chart/pull/23)
Source/test commit: `ef917fa0165bb3edb818120d6215d1161bbb4eea`
CI:
- Push: [47635772432](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47635772432)
- Pull request: [47635776492](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47635776492)

Scope: identify the actual Origin emitted by the generated Android wrapper and add regression tests for the production allowlist contract. No production deployment, DNS change, Cloudflare account mutation, billing mutation, Vercel deployment, paid service, provider activation, APK publication, or Stage/Gate transition was performed.

## 1. Finding: generated Android wrapper has a concrete Origin

The Android workflow `.github/workflows/android-apk.yml` installs pinned Capacitor 7.4.3 and generates `capacitor.config.json` with only:
- `appId`
- `appName`
- `webDir`

It does not override `server.hostname` or `server.androidScheme`.

The pinned Capacitor 7.4.3 Android source defaults:
- hostname: `localhost`;
- androidScheme: `CAPACITOR_HTTPS_SCHEME`.

The Android HTTPS scheme constant is `https`. Therefore the generated Android WebView's local origin is **`https://localhost`**.

Primary source evidence:
- [Capacitor 7.4.3 CapConfig.java](https://github.com/ionic-team/capacitor/blob/7.4.3/android/capacitor/src/main/java/com/getcapacitor/CapConfig.java)
- [Capacitor Bridge.java scheme constants](https://github.com/ionic-team/capacitor/blob/7.4.3/android/capacitor/src/main/java/com/getcapacitor/Bridge.java)
- Repository wrapper generation: `.github/workflows/android-apk.yml`

## 2. Why this matters to ticket + WSS acceptance

`src/services/ohlcvWebSocketTicket.ts` sends:
- `Authorization: Bearer <Firebase ID token>`;
- `Content-Type: application/json`;
- a JSON ticket request body.

The browser/WebView fetch therefore requires CORS preflight when calling a different origin. The generated Android WebView sends Origin `https://localhost`.

The backend production policy is exact-match:
- a supplied Origin must be in `CORS_ALLOWED_ORIGINS`;
- the Android marker does not override a supplied disallowed Origin;
- the native marker only permits the separate no-Origin case;
- Firebase Bearer verification remains mandatory.

The WebSocket handshake also checks the same configured Origin allowlist in `backend/app/main.py`.

**Operational requirement:** the production backend configuration must explicitly include `https://localhost` in `CORS_ALLOWED_ORIGINS` for the generated Android WebView, alongside any actual browser app origin. Do not use wildcard origins. The repository's development `.env.example` value is not proof of production configuration. The production environment value was not read in this batch.

## 3. Implemented regression coverage

File changed:
- `backend/tests/test_websocket_origin_policy.py`

Two new tests:
1. `test_default_capacitor_android_webview_origin_requires_explicit_allowlist`: accepts `https://localhost` only when it is explicitly present in the production allowlist.
2. `test_default_capacitor_android_origin_is_not_bypassed_by_native_marker`: rejects `https://localhost` when absent from the allowlist, even if `X-Dezzta-Client: android` is supplied.

No authentication, Origin, ticket, or authorization rule was weakened. No production application code was changed in this batch.

## 4. Exact-head verification

Both workflow events checked out the exact source/test commit `ef917fa0165bb3edb818120d6215d1161bbb4eea`:

- Push run **47635772432**: terminal SUCCESS.
- Pull-request run **47635776492**: terminal SUCCESS.
- Each job completed **48/48 successful steps**.
- Backend suite: **1,613 passed, 1 skipped, 6 warnings**.
- Both new Capacitor Origin regression tests passed.
- Dedicated Redis TLS CA/hostname fixture step passed.
- Cloudflare ingress contract, local workerd, container smoke, dependency and secret-scan steps completed successfully.

The one skipped test is the duplicate broad-suite Redis TLS integration invocation without its isolated fixture variables; the dedicated TLS fixture step ran separately and passed. Six warnings are upstream `websockets` / Uvicorn deprecations; they remain disclosed maintenance work and were not suppressed.

CI is repository/fixture evidence. It does not prove a deployed public WSS endpoint, production CORS environment value, production Firebase identity, real provider events, or Android device runtime.

## 5. Live Cloudflare read-only inventory

A fresh read-only inventory during this batch returned:
- Worker scripts: `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`;
- Workers subdomain: `deszztagd377`;
- DNS zones: zero;
- no dedicated `dezzta-chart-production-ingress` script in the account inventory.

The runner relay and lifetime probe remain separate existing services; the latter is synthetic-only. Neither is evidence of the DEZZTA market-data production ingress. No Worker was deployed or modified.

## 6. Status ledger

| Item | Status | Evidence boundary |
|---|---|---|
| Server Master ON/OFF | GREEN | Existing source and lifecycle tests; not repeated |
| Seconds timeframe guard | GREEN | Existing source and tests; not repeated |
| Redis lease / bounded send | GREEN | Existing exact-head tests; not repeated |
| Origin policy source | GREEN | Exact allowlist policy and tests |
| Capacitor Android default Origin identified | GREEN | Pinned Capacitor 7.4.3 source + generated wrapper config |
| Android Origin allowlist regression tests | GREEN | Both new tests passed on exact source/test SHA |
| Production `CORS_ALLOWED_ORIGINS` contains `https://localhost` | [PERLU VERIFIKASI] | Production environment value not read |
| Production ticket request from installed APK | [PERLU VERIFIKASI] | No physical-device request |
| Public WSS HTTP 101 | [PERLU VERIFIKASI] | No dedicated ingress deployed |
| Real bidirectional provider event | [PERLU VERIFIKASI] | No production feed evidenced |
| Android reconnect/replay lifecycle | [PERLU VERIFIKASI] | No physical-device E2E |
| WebSocket Production 100% | LOCKED | Production acceptance evidence remains incomplete |
| Stage 1 / Gate 10 | UNCHANGED / LOCKED | No owner-side acceptance point awarded |
| Scanner Pair | DEFERRED | Not implemented |
| Final APK | STAGE 6 ONLY | No final APK built or released |

## 7. Next critical work

1. Reconcile the actual production CORS allowlist without exposing secrets. The required Android entry is `https://localhost`; browser origins must be exact HTTPS origins.
2. Identify the owner-confirmed HTTPS origin from non-secret deployment metadata and verify it independently.
3. Keep the dedicated Cloudflare ingress dormant until the origin is verified and the no-paid deployment gate is satisfied.
4. Prove the public ticket + WSS path, including 101, bidirectional traffic, replay/reconnect and real provider event IDs.
5. Prove Android WebView Origin and lifecycle on the target device; do not substitute the CI wrapper test for device evidence.

Plan B trigger: if the production origin or exact allowed Origin cannot be verified, keep the Server Master OFF and do not deploy or widen the allowlist.

## 8. Scope integrity

This batch adds two policy regression tests and records the exact Android WebView Origin contract. It does not reopen or repeat previously GREEN work, does not implement Scanner Pair, does not validate Gate 10, and does not authorize Stage 2–6 work.
