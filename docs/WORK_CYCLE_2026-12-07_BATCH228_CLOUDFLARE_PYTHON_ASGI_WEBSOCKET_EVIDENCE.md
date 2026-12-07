# Batch 228 — Cloudflare Python ASGI WebSocket Runtime Evidence

Date: 7 December 2026  
Branch: `work/batch182-websocket-server-master-switch`  
Base HEAD before this documentation commit: `d8f54dbba36b2154a2b1ebbdde15fc7853d43f98`  
Scope: Stage 1 WebSocket Production architecture research and upstream source verification. No deployment, Cloudflare account write, billing mutation, provider activation, Vercel action, APK build, or indicator/Scanner Pair work.

## 1. Decision-changing finding

Batch 227 established that the existing external FastAPI origin path is blocked: the connected Cloudflare account has no production-ingress Worker, Zone, Tunnel, or qualified public backend origin.

A new source-level investigation confirms that the Cloudflare Python Workers runtime SDK itself contains a native ASGI WebSocket adapter, not merely HTTP ASGI support:

- The adapter creates a `WebSocketPair`, accepts the server socket, translates client messages into ASGI `websocket.receive` and `websocket.disconnect`, maps ASGI sends and closes back to the Worker socket, and returns HTTP 101.
- `workers.asgi.entrypoint(app)` dispatches requests with `Upgrade: websocket` to that WebSocket adapter.
- The upstream SDK includes a FastAPI integration test that constructs the generated entrypoint, verifies status 101, sends a message and receives an echo.
- The upstream SDK also contains a dedicated workerd ASGI runtime test suite.

**Status earned in this batch:** GREEN — upstream runtime capability and test evidence identified and pinned. This is not a DEZZTA CHART runtime test, not a deployed endpoint, and not production acceptance.

## 2. Immutable upstream evidence

Repository: https://github.com/cloudflare/workers-py  
Inspected upstream commit: `e1dd7f2a4918f300fbfcca123e2ef061af73f038` (3 December 2026).

| Evidence | Immutable source | Finding |
|---|---|---|
| ASGI adapter | https://github.com/cloudflare/workers-py/blob/e1dd7f2a4918f300fbfcca123e2ef061af73f038/packages/runtime-sdk/src/workers/asgi.py | Implements WebSocketPair, ASGI connect/receive/disconnect/send/close, 101 response and Upgrade dispatch |
| FastAPI WebSocket integration test | https://github.com/cloudflare/workers-py/blob/e1dd7f2a4918f300fbfcca123e2ef061af73f038/packages/runtime-sdk/tests/web-frameworks-test/fastapi-tests/src/test_websocket.py | Asserts 101 handshake and text echo through generated entrypoint |
| workerd ASGI test fixture | https://github.com/cloudflare/workers-py/tree/e1dd7f2a4918f300fbfcca123e2ef061af73f038/packages/runtime-sdk/tests/workerd-test/asgi | Dedicated runtime-level ASGI tests |
| FastAPI test blob | Blob `aee6b0af93bbf69d4df7cb0510fb4077f464b749` | Read directly through GitHub connector |
| ASGI adapter blob | Blob `079e1e3337eaf9e2950f00fa06854476938f412e` | Read directly through GitHub connector |

Official Cloudflare documentation:
- FastAPI on Python Workers: https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
- Python Workers ASGI framework support: https://developers.cloudflare.com/changelog/post/2026-09-02-python-workers-web-framework-support/
- Python Workers packages and Pyodide compatibility: https://developers.cloudflare.com/workers/languages/python/packages/
- Python Workers runtime model: https://developers.cloudflare.com/workers/languages/python/how-python-workers-work/
- Workers WebSocket runtime semantics: https://developers.cloudflare.com/workers/runtime-apis/websockets/
- Workers platform limits: https://developers.cloudflare.com/workers/platform/limits/

## 3. Architecture consequence

The external-origin design is no longer the only technically plausible Cloudflare route. A Python Worker can host the ASGI entrypoint directly on the Cloudflare-provided `workers.dev` hostname, subject to Free-plan eligibility and account usage-model verification.

However, the upstream adapter proof does not establish that the existing DEZZTA backend can be ported unchanged. Python Workers execute under Pyodide/WebAssembly. The official compatibility notes identify restrictions including unavailable `threading` and `multiprocessing`; packages must be pure Python, PyEmscripten wheels, or included in Pyodide. The existing backend has external dependencies and runtime assumptions (Redis TCP, Firebase Admin/revocation, local SQLite/filesystem, provider SDKs, background workers and process lifecycle) that require a dependency-by-dependency audit.

Therefore:
- Do not point the existing backend wholesale at Python Workers.
- Do not assume Redis TCP clients, Firebase Admin SDK, SQLite file persistence, native provider packages, background threads, or multi-process workers will work unchanged.
- Do not weaken Firebase revocation, entitlement, owner authorization, durable ACK/replay, or provider licensing requirements to make a port appear successful.
- Keep the existing FastAPI backend as the behavior/reference implementation until an adapter replacement has equivalent tests.
- Keep production provider activation OFF and do not deploy to discover whether the design works.

## 4. Options and selection

| Option | Pros | Cons | Risk /25 | Difficulty | Decision |
|---|---|---|---:|---|---|
| A. Python Worker + official ASGI adapter; port only compatible API/WebSocket boundary | Removes mandatory external always-on origin; native Cloudflare WebSocket handling; upstream FastAPI echo test exists | Requires dependency and state-port audit; Firebase/Redis/provider compatibility unresolved | 11 | High | **Selected for isolated proof only** |
| B. Existing Cloudflare JS ingress → external FastAPI origin | Preserves existing backend and tested service logic | No qualified origin host exists; would remain blocked | 8 conditional / 20 current | High | Retain as fallback only if a compliant host is found |
| C. Move all backend logic and state into Worker/DO in one step | Single platform | Highest rewrite, quota and data-integrity risk; DO is not a free unlimited Redis substitute | 19 | Very high | Rejected |

Risk scores are qualitative engineering estimates, not measured probabilities. Option A wins only for the next isolated technical proof; it is not approved as the final production architecture yet.

## 5. Red-team findings and mitigations

| Failure mode | Root cause | Early warning | Blast radius | Prevention | Fallback |
|---|---|---|---|---|---|
| ASGI handshake works but application dependencies do not | Pyodide package/runtime mismatch | Import failure, unsupported socket/thread/filesystem API | WSS endpoint cannot serve production logic | Import/dependency matrix and real workerd tests before porting | Keep FastAPI origin design blocked; no deploy |
| WebSocket connects but lifecycle leaks | Disconnect or cancellation not propagated | Tasks remain active after client close | CPU/memory and stale sessions | Test disconnect, exception, cancellation, close code and task completion | Close session fail-closed and disable live mode |
| Firebase verification semantics weaken | Unsupported SDK or revocation flow | Expired/revoked/disabled identity accepted | Unauthorized data access | Preserve issuer/audience/expiry/revocation/entitlement test matrix | Reject session; no insecure fallback |
| Redis TCP assumption is retained | Pyodide Worker is not a conventional server host | Unsupported socket client or network error | State/lease/replay path unavailable | Replace with reviewed bindings/adapters only after quota proof | Keep existing backend reference; do not activate provider |
| Free quota or account billing is misclassified | `standard` usage metadata remains unresolved | Usage-model mismatch, quota errors | Unexpected charge or service suspension | Read-only plan/usage evidence; no deployment until verified | Do not deploy; maintain OFF |

## 6. Next execution sequence and Definition of Done

1. **Create an isolated DEZZTA Python Worker proof** separate from production ingress. No credentials, no external market data, no durable writes, no deployment.
   - DoD: minimal FastAPI health route and WebSocket echo route under `workers.asgi.entrypoint`.
   - Verification: pinned pywrangler/workers SDK, local workerd runtime, handshake 101, text and binary frames, disconnect, close, malformed upgrade, timeout and task cleanup.

2. **Add repeatable CI proof** without invoking Cloudflare deployment APIs.
   - DoD: workflow installs pinned open-source tooling, runs the local runtime fixture, stores test output and fails on missing assertions.
   - Verification: exact commit CI plus a negative control proving the tests detect a broken handshake/echo.

3. **Run backend portability inventory in parallel**.
   - DoD: every production import/dependency classified as compatible, replaceable, or incompatible with evidence.
   - Verification: no unresolved dependency is silently marked compatible.

4. **Identity/state adapter design**.
   - DoD: Firebase revocation/entitlement and Redis lease/ACK/replay contracts mapped without semantic weakening.
   - Verification: invalid, expired, revoked, disabled and unentitled identity cases denied; persistence/replay/concurrency tests pass.

5. **Quota and billing gate**.
   - DoD: account usage model reconciled; exact request, CPU, subrequest, storage and state-write budgets include headroom.
   - Verification: no paid activation, card, auto-upgrade, overage, or resource creation. If account-wide zero-cost cannot be proven, deployment remains prohibited.

6. **Production acceptance**.
   - DoD: only after the above, obtain explicit approval for a single minimal deployment; prove public WSS, real authorized identity, real licensed provider, Android lifecycle, reconnect/soak and provider OFF convergence.
   - Verification: independent runtime evidence, not CI alone.

## 7. Status reconciliation

| Item | Status |
|---|---|
| Batch 227 live Cloudflare inventory and source/runtime reconciliation | GREEN — retained, not repeated |
| Cloudflare Python ASGI WebSocket adapter source audit | GREEN — upstream implementation verified |
| Upstream FastAPI WSS 101 + echo test | GREEN — upstream test source verified |
| DEZZTA isolated Python Worker runtime proof | YELLOW — not yet implemented/run |
| Existing backend dependency portability | YELLOW — audit open |
| Firebase revocation/entitlement on Worker | YELLOW — not proven |
| Redis lease/ACK/replay replacement | YELLOW — not designed/validated |
| Public production WSS | BLOCKED |
| Licensed permanent-zero-cost live market data | BLOCKED / not established |
| Production provider and all-replica OFF convergence | YELLOW |
| Android lifecycle E2E | YELLOW |
| Account-wide ZERO COST certification | UNVERIFIED |
| Stage 1 | 30/40 provisional; no point awarded by this batch |
| Gate 10 | 0/10, locked |
| Stages 2–6 | Locked |
| Scanner Pair | Deferred until WebSocket Production acceptance |
| Final APK | Stage 6 only |

## 8. ZERO COST and release boundary

No Cloudflare API write, deployment, Worker/DO/Zone/Tunnel/custom-domain creation, Workers Paid activation, billing change, Vercel deployment, provider activation, Scanner Pair implementation, or APK build/release occurred. This batch does not certify account-wide zero cost. The `standard` usage-model metadata remains unresolved.

No CI run is expected from this documentation-only batch because the repository workflow explicitly ignores `docs/**` and Markdown paths. The upstream SDK test is evidence of upstream capability, not a DEZZTA CI result.

Deadline: 24 December 2026; 17 calendar days remain by date difference from 7 December. The target is high risk and cannot be guaranteed while the identity, state, provider-rights, billing and Android acceptance gates remain open.
