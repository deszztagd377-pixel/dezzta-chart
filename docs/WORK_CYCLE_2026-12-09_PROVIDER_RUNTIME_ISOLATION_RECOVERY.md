# Work Cycle — Paid provider runtime isolation and exact-head recovery

Date: 9 December 2026  
Branch: `fix/zero-cost-default-provider-off`  
Verified HEAD: `d53b83fb87fc4343e2de968d4f56d6b143f0dc89`  
PR: [#54 — prevent implicit paid provider activation](https://github.com/deszztagd377-pixel/dezzta-chart/pull/54)

## Result

<badge>GREEN — repository-level provider isolation</badge>

The default backend no longer auto-wires Databento live or historical factories from environment credentials and enable flags. The optional Databento SDK has been removed from `backend/requirements.txt`. Adapter source remains in the repository for offline compatibility, but importing and constructing those adapter classes is tested not to import the optional SDK or open a network session. The adapters are not connected to the default application path.

Exact-head workflow [#48248958340](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48248958340) completed **SUCCESS** for HEAD `d53b83f...`. The sole job completed **52/52 steps**, with **0 non-success steps**. Backend pytest: **1,672 passed, 1 skipped, 14 warnings**. Frontend: **373 tests passed across 36 files**. Backend container smoke and dependency/secret enforcement completed.

## Recovery record

The earlier workflow [#48248025081](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48248025081) ran against the preceding commit `834ba897...` and failed during test collection: `backend/tests/test_databento_sdk_contract.py` imported the now-removed `databento` package. The backend test step therefore did not start. This was a test-contract mismatch, not evidence that a paid provider was activated.

The follow-up commit `d53b83f...` replaced that SDK-dependent test with offline import/construction checks that explicitly reject imports of `databento`. The exact-head run then completed successfully. This is a verified remediation, not a claim that every Databento-related source file has been deleted.

## Five parallel review lanes

### 1. Scope and dependency boundaries

- Runtime dependency manifest contains FastAPI, Uvicorn, Firebase Admin, Redis, and cryptography; no Databento SDK.
- Default `create_app(settings)` does not construct live or historical Databento factories from credentials/flags.
- The optional adapter source still contains lazy imports inside explicit `start`/`fetch` methods. Those methods are not wired by default.
- Configuration still contains legacy Databento fields and production rejection rules. They are retained as a fail-closed compatibility boundary, not an approved provider configuration.
- No real market-data provider is connected; no real feed is claimed.

### 2. Architecture and options

| Option | Benefit | Cost / limitation | Risk (1–25) | Difficulty |
|---|---|---|---:|---|
| A. Default provider disconnected; adapters inert | Prevents implicit paid-source activation; no provider dependency in backend image | No real market data until a source passes licensing and permanent-zero-cost review | 4 | Low |
| B. Delete all Databento adapter and normalization code now | Removes legacy provider surface | Broad migration across tests, schemas, normalizers and event lifecycle; risks deleting provider-neutral functionality | 13 | High |
| C. Replace with an unverified free feed immediately | Could appear to restore live frames quickly | Asset coverage, redistribution/display rights, rate limits and perpetual-free terms unproven | 21 | High |

**Selected: A.** It reduces accidental provider activation without pretending that a replacement source exists. Do not select C until official terms establish permanent zero cost and app display/redistribution rights for every required instrument.

### 3. Cost and quota review

- The backend runtime requirements no longer install the optional Databento SDK.
- No provider credentials were activated, no feed session was opened, and no provider account or billing setting was changed.
- Removing an SDK package reduces the chance of accidental integration; it does **not** prove account-wide $0 billing.
- Cloudflare Workers/DO and Vercel usage are not changed by this commit. No deployment was made, so this work consumed no project deployment quota.
- Account-wide billing remains **UNVERIFIED** by the project's explicit instruction not to inspect or mutate billing settings.

### 4. Adversarial review and five-mode premortem

| Failure mode | Root cause / early signal | Blast radius | Prevention | Fallback |
|---|---|---|---|---|
| Paid SDK re-enters runtime | SDK re-added to requirements; dependency diff | Backend image can import paid provider code | Keep dependency-manifest regression and dependency audit | Remove dependency and block release |
| Adapter gets auto-wired | Future factory wiring uses env flags | Unintended provider connection | Default-app regression test; explicit reviewed injection only | Keep provider master OFF |
| SDK import hidden in module import | Eager import in adapter module | App/test startup depends on optional SDK | Offline import test rejects SDK import | Keep lazy import and inert adapter |
| Free feed lacks redistribution rights | Marketing says free but terms restrict display | Legal/operational interruption | Require official terms covering end-user display and redistribution | Do not connect that feed |
| CI green mistaken for production WSS | Local contracts treated as live evidence | False production-readiness claim | Separate CI contract evidence from public WSS/provider/E2E acceptance | Keep Gate 10 locked |

Red-team limitation: this audit did not prove that every legacy Databento symbol has been removed; it confirms the package is absent from runtime requirements and the default app path is disconnected. A complete source deletion would be a separate, potentially breaking migration and is not necessary to enforce the immediate no-auto-activation boundary.

### 5. Execution and proof checklist

1. **Remove SDK from backend runtime requirements — GREEN.** Proof: exact manifest at HEAD has no Databento package.
2. **Disable implicit default provider wiring — GREEN.** Proof: regression test in `backend/tests/test_api.py` constructs app with test credentials/flags and verifies live/historical provider permissions remain false.
3. **Keep adapter imports offline — GREEN.** Proof: `backend/tests/test_databento_sdk_contract.py` rejects SDK imports during module import and object construction; clients remain unset.
4. **Backend test suite — GREEN.** Proof: 1,672 passed, 1 skipped, 14 warnings on exact HEAD.
5. **Frontend tests/build and secret scan — GREEN.** Proof: 373 tests passed across 36 files; source/bundle secret scans passed.
6. **Cloudflare local contract suite — GREEN, local-only.** Proof: ingress proxy, Worker/workerd, DO hibernation/isolation and isolated ASGI/WebSocket steps passed in CI.
7. **Backend image/dependency checks — GREEN, CI scope.** Proof: container build/smoke, dependency audit and secret enforcement passed.
8. **Public WSS endpoint/TLS/HTTP 101 — YELLOW / NOT VERIFIED.** Required: real external client reaches public origin over TLS and completes HTTP 101.
9. **Approved live provider frames and display rights — YELLOW / BLOCKED.** Required: real timestamped frames from a permanently free source with documented end-user display/redistribution rights.
10. **Provider-owner failover, Firebase revocation, Android lifecycle, multi-client soak and measured quota — YELLOW / NOT VERIFIED.** Requires production-like external E2E and measured resource use.

## Stage control

- Stage 1: **30/40 provisional (75%)** — unchanged; this provider-isolation batch does not earn a Stage 1 point.
- Gate 10: **0/10 LOCKED**.
- Stages 2–6: remain gated.
- Production WebSocket activation: deferred to Stage 6, as required.
- Server Master ON/OFF and seconds-timeframe ON/OFF remain separate controls; seconds timeframe stays fail-closed by default.
- No Workers Paid activation, paid service activation, provider activation, Vercel deployment, Cloudflare deployment, billing mutation, PR merge, or APK release occurred.
- Scanner Pair remains a later in-app educational feature; this work does not implement predictive signals or trading advice.

## Plan-B trigger

If no provider has verifiable perpetual-free terms and end-user display rights by the provider-selection cutoff, retain the safe disconnected state and ship the app without claiming live market data. Do not bypass the zero-cost boundary by silently substituting a paid or trial service.

Deadline target: 24 December 2026. There are 15 calendar days from 9 December to 24 December. This is a target, not a guarantee; the external production prerequisites above remain outstanding.
