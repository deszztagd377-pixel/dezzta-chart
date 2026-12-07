# Work Cycle — 2026-12-05 — Batch 183
## Databento production dependency isolation and WebSocket evidence reconciliation

**Branch:** `work/batch182-websocket-server-master-switch`  
**Commit under validation:** `3fa8aeed2d25e0466fdf29f18465bd21cd7ba7ef`  
**CI run:** [47533133987](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47533133987)  
**PR:** [#20](https://github.com/deszztagd377-pixel/dezzta-chart/pull/20)  
**Checkpoint date:** 2026-12-05

## Verified changes

- `backend/requirements.txt` no longer installs the Databento SDK in the production backend dependency set.
- `backend/requirements-dev.txt` retains Databento for offline SDK contract tests only.
- `backend/Dockerfile` installs `requirements.txt`, not `requirements-dev.txt`; the production image therefore does not install the Databento SDK through this dependency path.
- The adapter modules remain in source and use lazy imports. Their real-provider behaviour is explicitly marked unverified in source comments. No provider session, API key, or billable market-data request was used.
- Runtime flags remain governed by the ZERO COST policy; this change does not enable Databento or select it as a production source.

## Exact CI evidence

Run `47533133987` completed with conclusion **success** on the exact commit above. Its sole job, `Test and Build`, completed all listed execution and cleanup steps successfully.

Important step-level evidence:
- Cloudflare production WebSocket ingress proxy contract tests: passed.
- Isolated synthetic Cloudflare Worker proof: passed.
- Pinned local `workerd` synthetic proof: passed.
- Durable Object hibernation, alarms, and per-series isolation tests: passed.
- Isolated FastAPI WebSocket POC: passed.
- Backend test suite: **1,591 passed, 1 skipped, 6 warnings** (57.57 seconds).
- Frontend unit tests and frontend build: passed.
- Backend dependency audit, backend image build, container smoke test, and HIGH/CRITICAL Trivy gate: passed.
- Gitleaks scan across reachable Git refs/history: passed.
- The single skip in the broad backend-suite invocation is expected because that later pytest process does not inherit the TLS fixture variables from the earlier dedicated CI step. The dedicated step generated an ephemeral CA/server certificate, started a TLS-only Redis instance with ACL, exported the three required fixture variables, and ran `tests/test_shared_guard_tls_integration.py` separately; its log shows **1 passed**. That dedicated test exercised trusted CA + hostname validation, wrong-host rejection, untrusted-CA rejection, plaintext downgrade rejection, ACL-backed guard operations, and ACK lease operations. The same step then restarted Redis and verified AOF persistence plus TLS/ACL recovery.

The CI run's Trivy action was configured for severities HIGH and CRITICAL with `exit-code: 1`; the JSON vulnerability report was uploaded as artifact `container-vulnerability-reports` (artifact ID `15938044046`). A successful gate means no finding in the configured blocking scope caused the step to fail. It does **not** establish that the image has zero LOW/MEDIUM findings or no vulnerabilities of any kind.

## What this evidence proves — and does not prove

**Proves:** the exact source revision passed its configured CI pipeline, including synthetic protocol tests, isolated FastAPI tests, dependency auditing, container smoke tests, and configured security gates.

**Does not prove:** a publicly reachable production WSS endpoint; a live production origin; public DNS/TLS; a real upstream market-data session; production Firebase owner identity/revocation; production reconnect behaviour through the deployed Cloudflare edge; real-device Android E2E; or permanently free market-data coverage for every pair.

Synthetic fixtures are test instrumentation, not the production WebSocket transport. The production transport source exists, but activation remains reserved for Stage 6 as instructed.

## Zero-cost guardrails

- No Workers Paid activation.
- No paid provider activation; Databento remains disabled and is not selected as production market data.
- No Vercel deployment.
- No Cloudflare resource creation, production deployment, billing mutation, or payment-method change.
- Do not infer a zero-cost guarantee from a successful CI run or from Workers Free status alone. Every product's applicable limits and billing terms must be checked before any production resource is enabled.

## Stage and gate disposition

| Workstream | Status | Evidence boundary |
|---|---|---|
| Production dependency separation for Databento | GREEN | Exact source and Dockerfile inspected; exact-head CI passed |
| Backend regression suite | GREEN | 1,591 passed; 1 skipped; 6 warnings |
| Synthetic Cloudflare ingress protocol tests | GREEN | CI tests passed; isolated/synthetic only |
| Backend container and Redis guard smoke test | GREEN | CI smoke test passed |
| Gitleaks and configured dependency/security gates | GREEN | CI steps passed; severity/scope limits apply |
| Public production origin, DNS, and TLS | AMBER | No production origin/route evidence |
| Public WSS through deployed Cloudflare edge | AMBER | No public production endpoint tested |
| Real market-data provider session | AMBER | No verified permanently free source/session |
| Firebase production owner auth/revocation E2E | AMBER | No live production identity test |
| Android device E2E | AMBER | No real-device E2E evidence |
| Gate 10 | LOCKED | Must not open until all Stage 1 acceptance evidence is complete |
| Stage 2–6 | NOT STARTED | Stage boundary preserved |
| Scanner Pair / indicators | DEFERRED | No implementation before Stage 1 completion |
| Final APK | DEFERRED | Stage 6 only |

## Next execution order

1. Reconcile the exact skipped pytest case and determine whether it is an environment-only fixture or an acceptance-critical gap.
2. Audit the actual origin and deployment prerequisites without creating resources or changing billing.
3. Verify production Worker route/configuration, ticket issuance, auth propagation, close/reconnect semantics, and origin failure behaviour against a real deployable origin. Until a no-cost origin exists, keep this as an explicit acceptance blocker.
4. Verify the separate Server Master switch and Seconds Timeframe switch across API, UI, provider lifecycle, and quota policy; do not merge their semantics.
5. Only after every Stage 1 criterion has direct evidence, run Gate 10 validation. No automatic transition is implied by CI success.

**Acceptance rule:** never mark production WSS 100% from CI-only or synthetic evidence.
