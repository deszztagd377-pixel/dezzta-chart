# Batch 234 — Live Cloudflare, Python ASGI Runtime, Billing Signal, and WebSocket Production Reconciliation

Date: 7 December 2026, 12:38 WIB  
Project: DEZZTA CHART  
Working branch: `work/batch182-websocket-server-master-switch`  
PR #20: OPEN / DRAFT; do not merge as part of this batch  
Observed branch HEAD: `7cc8d37b10b1aee8881250703fa1ecf1ae7a4384`  
Exact-HEAD workflow: [#47756588418](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47756588418) — terminal SUCCESS, Test and Build job, **53/53 steps successful**  
Deadline: 24 December 2026 — **17 calendar days** from this report date.

## 1. Executive result

This batch adds new evidence without repeating prior green work:

1. Re-read the current Cloudflare account inventory through read-only API calls.
2. Inspected the deployed source of both existing Worker scripts.
3. Reconciled the Cloudflare Free screenshot against live Worker usage-model metadata and current billing API permissions.
4. Inspected the current PR #20 branch source and the isolated Python ASGI/WebSocket proof.
5. Inspected the exact-head CI job steps and decoded job log, including the raw local workerd handshake-denial result.
6. Audited the production backend's declared Python dependencies against the narrower Python Worker proof.

**New green evidence:** the current Cloudflare inventory is fully enumerated; the isolated Python Worker ASGI/WebSocket contract passes locally; the latest observed branch head has a terminal 53/53 CI pass. None of these is represented as public production WSS acceptance.

No source/runtime code, Cloudflare resource, billing setting, deployment, provider activation, Vercel deployment, or APK was changed in this batch.

## 2. Live Cloudflare account inventory

Read-only API inventory returned:

| Resource | Observed result | Status |
|---|---|---|
| Worker scripts | `dezzta-chart-runner-relay`, `dezzta-chart-wss-lifetime-probe` only | GREEN — inventory complete |
| `dezzta-chart-production-ingress` | Absent | YELLOW — not deployed |
| Durable Object namespaces | 0 | YELLOW — none provisioned |
| Cloudflare Tunnels | 0 | YELLOW — none provisioned |
| DNS Zones | 0 | YELLOW — none available in connected account |
| Worker custom domains | 0 | YELLOW — none configured |
| Worker routes | Both existing scripts report `routes: null` | YELLOW |
| Workers account setting | `default_usage_model: standard` | BILLING REVIEW REQUIRED |
| Existing Worker usage model | Both report `usage_model: standard` | BILLING REVIEW REQUIRED |

### Deployed Worker source inspection

- `dezzta-chart-runner-relay` is a GitHub Actions preflight dispatcher. Its source is not a market-data WebSocket server.
- `dezzta-chart-wss-lifetime-probe` explicitly identifies itself as `synthetic-only`, sends synthetic ping/pong frames, and does not connect to FastAPI, Firebase, Redis, or a market-data provider.
- Neither Worker is the missing production ingress.
- The probe's 270-second lifetime behavior must not be promoted to a production feed claim.

The production ingress source exists in the repository, but its live script is absent. Its manifest has no configured production origin or deployed production route. The Worker source returns `production_origin_unavailable` (503) when the origin is absent or invalid.

## 3. Billing and ZERO COST reconciliation

The supplied 5 December screenshot visibly shows:

- Workers Free: Active.
- No payment method on file.
- Workers Paid appears as an upgrade offer, not as proof of activation.

The current Cloudflare API read also reports `standard` as the account default usage model and for both existing Workers. Cloudflare's pricing documentation says the Standard usage model is available to Workers Paid users; the Workers Paid plan has a minimum USD 5/month account charge. This conflicts with the screenshot's Free-plan signal and **must not be silently treated as harmless or as proof of a bill**.

Billing endpoints for subscriptions, usage, history, and spend policies returned HTTP 403 because this connection lacks the `billing:read` permission. No billing write permission was requested or used.

**Result:** account-wide ZERO COST is NOT CERTIFIED. The screenshot is useful evidence but cannot override the live `standard` metadata; the metadata is a risk signal but is not an invoice. No plan, payment method, usage model, spending policy, or billing setting was changed.

Official references:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/

## 4. Exact-head CI and runtime-log inspection

Workflow [#47756588418](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47756588418) was retrieved for the observed PR #20 HEAD. Its only job, `Test and Build`, completed successfully. The job-step API returned **53 total steps, 53 completed successfully, zero non-success steps**.

The decoded job log contains these explicit local workerd results:

- PASS: local workerd HTTP health route.
- PASS: WebSocket text echo.
- PASS: WebSocket binary echo.
- PASS: server close code and reason.
- PASS: unknown WebSocket route denied before handshake (HTTP 403).
- PASS: runtime remains healthy after client disconnect.

The HTTP 403 assertion is important: the Worker checks the path before calling the pinned ASGI WebSocket adapter, because the adapter accepts its WebSocketPair before dispatching the ASGI app. This prevents an unknown route from completing an unintended WebSocket upgrade.

The same CI job also completed the production-ingress contract suite, frontend tests/build and secret scans, backend tests, Redis TLS fixture, container smoke checks, dependency audits, Gitleaks and image scan/report steps.

**Acceptance boundary:** all of this is repository and isolated local-runtime evidence. It does not prove public DNS, deployed WSS, live Firebase identity/revocation, live provider records, production Redis/DO durability, Android lifecycle, or measured production quota headroom.

## 5. Python Worker portability audit

Production backend requirements currently include:

- FastAPI
- Uvicorn
- Firebase Admin SDK
- Redis Python client
- cryptography

The isolated Python Worker proof intentionally includes only FastAPI plus the Cloudflare runtime SDK. It does not import production services, secrets, Firebase, Redis, provider adapters, or databases.

Cloudflare documents that Python Workers execute through Pyodide/WebAssembly and support pure Python, PyEmscripten wheels, and packages included in Pyodide. Cloudflare's Python standard-library documentation states that `threading` and `multiprocessing` can be imported but are not functional, and the Python Worker filesystem is ephemeral and not shared between isolates.

Consequences for DEZZTA CHART:

1. The current FastAPI app cannot be assumed to be a drop-in Python Worker deployment.
2. Existing file-backed SQLite stores cannot be treated as persistent/shared storage on the Python Worker filesystem.
3. Redis TCP behavior, Firebase Admin SDK dependencies, cryptography wheels, and provider SDK compatibility need package-by-package runtime proof.
4. Background worker/thread/process assumptions must be replaced with supported event-driven mechanisms.
5. Firebase owner identity, token expiry/revocation, entitlements, Redis leases, ACK/replay/fencing, and provider-stop semantics must retain equivalent security and durability. A simplified substitute is not accepted.

**Architecture decision:** retain the existing FastAPI implementation as the behavioral reference. Continue the Python Worker route as an isolated portability and parity investigation because the official ASGI adapter supports WebSocket handling. Do not deploy the proof fixture or port the entire backend blindly.

Official references:
- https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
- https://developers.cloudflare.com/workers/languages/python/packages/
- https://developers.cloudflare.com/workers/languages/python/stdlib/
- https://developers.cloudflare.com/workers/languages/python/how-python-workers-work/

## 6. Architecture options and selected next path

| Option | Advantages | Main blockers | Risk / 25 | Decision |
|---|---|---|---:|---|
| Cloudflare ingress Worker → existing FastAPI origin | Preserves existing backend and tested auth/state behavior | No qualifying public origin, Zone, Tunnel, or deployed ingress; previously identified Vercel POC is SSO-protected | 8 | Conditional only; do not deploy |
| Cloudflare Python Worker + ASGI | Native Cloudflare WebSocket/ASGI route; avoids needing an external always-on FastAPI host | Production dependencies, persistent storage, identity and provider parity unproven | 15 | Selected for isolated portability proof, not production |
| JavaScript Worker + Durable Object edge | Native WebSocket coordination and hibernation API | Requires significant auth/state/provider adaptation; outbound provider WebSockets do not hibernate; finite account-wide quotas | 18 | Retain as fallback architecture investigation |

The previously identified candidate `https://dezzta-chart-ws-poc.vercel.app` remains a Vercel FastAPI POC with SSO protection in the earlier access audit. It is not accepted as a public production origin. The frontend URL is not a backend origin. No Vercel deployment was performed.

## 7. Cost and quota stress model

Cloudflare's published Free limits include 100,000 Workers requests/day and 10 ms CPU per invocation. Durable Objects on Workers Free use SQLite storage and include 100,000 requests/day and 13,000 GB-s/day; exceeding a Free limit causes further operations of that type to fail rather than silently establishing extra Free capacity.

For a planning example of 64 clients each sending one incoming WebSocket message per interval:

| Interval | Incoming messages/day | DO request equivalents/day at 20:1 |
|---:|---:|---:|
| 1 second | 5,529,600 | 276,480 |
| 10 seconds | 552,960 | 27,648 |
| 30 seconds | 184,320 | 9,216 |
| 60 seconds | 92,160 | 4,608 |

Formula: `64 × 86,400 ÷ interval_seconds ÷ 20`. This is a stress model, not observed project traffic. It excludes handshakes, alarms, RPCs, other account workloads and actual provider fan-out. It supports keeping second-based subscriptions OFF until real account-wide usage and message patterns are measured.

A continuously active 128 MB Durable Object that cannot hibernate consumes approximately `0.125 GB × 86,400 s = 10,800 GB-s/day`, or 83.1% of the 13,000 GB-s/day Free allowance. Two such continuously active objects would exceed that allowance before other activity. Inbound client WebSockets can use the Hibernation API; outbound provider WebSockets do not hibernate. Therefore a permanently open provider socket inside a Durable Object cannot be advertised as permanently zero-cost.

References:
- https://developers.cloudflare.com/durable-objects/platform/pricing/
- https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- https://developers.cloudflare.com/workers/runtime-apis/websockets/

## 8. Five principal failure modes and hard controls

| Failure mode | Early signal | Blast radius | Prevention | Plan B |
|---|---|---|---|---|
| Paid usage model or billing exposure | `standard` metadata conflicts with Free screenshot; Billing Read denied | Account billing and every Worker | No deploy/activation; obtain read-only billing evidence before any production resource | Keep current Workers inactive for product traffic; do not upgrade |
| Python Worker dependency incompatibility | Import/build failure, unsupported wheel, missing socket/thread behavior | Entire direct-ASGI port | Prove each production dependency and storage adapter in isolated CI | Keep FastAPI as reference; do not claim drop-in portability |
| No persistent shared state | Per-isolate memory/filesystem diverge or disappear | Auth, leases, ACK/replay, owner switch | Require supported durable shared storage and cross-isolate tests | Keep production WSS OFF |
| Provider stream is not permanently free/licensed | No written perpetual-free terms or no live valid payload | Market-data availability and potential cost/licensing exposure | Verify exact product, feed rights, redistribution terms, rate limits and cost before connection | Do not activate provider; keep live mode disabled |
| Quota exhaustion or reconnect storm | Rising request equivalents, 1027/429, repeated reconnects | New connections, updates and account-wide Worker operations | Seconds OFF, jittered backoff, bounded retries, per-client admission and measured headroom | Shed optional streams and fail closed; never auto-upgrade |

## 9. Ordered execution and Definition of Done

1. **Billing evidence:** resolve the `standard` versus Free-plan discrepancy with read-only billing/subscription/usage evidence. DoD: plan, usage model and spend controls are mutually consistent and no paid subscription is active. Current: YELLOW / permission-limited.
2. **Python dependency matrix:** test each production dependency and every filesystem/network/background-worker assumption in the isolated Python Worker runtime. DoD: every required dependency has a recorded compatible version and runtime test; unsupported pieces have an explicit replacement design. Current: YELLOW / partial audit only.
3. **State and identity parity:** prove Firebase token verification/revocation/entitlement and owner identity, durable shared state, lease/ACK/replay/fencing and restart behavior. DoD: exact parity tests pass against the selected Cloudflare storage/auth adapters. Current: YELLOW.
4. **Provider qualification:** identify a genuinely live, permitted, perpetual-zero-cost source matching the application's market contract. DoD: valid non-synthetic records, rights, rate limits and no-conversion billing terms verified. Databento remains disabled under ZERO MONEY policy. Current: YELLOW.
5. **Public WSS acceptance:** only after steps 1–4 and a bounded quota budget; deploy only the chosen production architecture. DoD: public TLS, HTTP 101, authenticated subscribe, real data event, reconnect/replay, owner OFF/ON and provider stop acknowledgement. Current: BLOCKED / not deployed.
6. **Android acceptance:** debug/preview package only; test foreground/background, process restart, network handover, stale-data clearing and cleanup. DoD: repeatable device evidence. Current: YELLOW.
7. **Stage 1 closeout:** reconcile all 40 criteria to evidence. DoD: 40/40 accepted; then Gate 10 is reviewed separately. Current: 30/40 provisional.
8. **Gate 10 and Stages 2–6:** Gate 10 must reach 10/10 before Stage 2; later stages remain in order. Scanner Pair stays deferred until WebSocket Production is 100%; final APK remains Stage 6 only.

## 10. Current project status

| Workstream | Status | Evidence boundary |
|---|---|---|
| Cloudflare live inventory | GREEN | Read-only account API, exact resource counts |
| Existing Worker source classification | GREEN | Both deployed scripts read; probe confirmed synthetic-only |
| Isolated Python ASGI/WebSocket runtime | GREEN | Local workerd text/binary echo, close, HTTP 403 pre-upgrade, disconnect recovery |
| PR #20 exact-head CI | GREEN | Run 47756588418, 53/53 steps |
| WebSocket Server Master ON/OFF source | GREEN — source/CI scope | Distinct from seconds timeframe and per-client lifecycle |
| Public production WSS | YELLOW | No production ingress/origin deployment |
| Billing and account-wide ZERO COST | YELLOW | Free screenshot conflicts with `standard` metadata; Billing Read 403 |
| Python Worker production dependency parity | YELLOW | FastAPI proof only; production dependency set not ported |
| Firebase/Redis production parity | YELLOW | No live target-environment acceptance |
| Live provider and licensing | YELLOW | No approved live non-synthetic source |
| Android lifecycle E2E | YELLOW | No target-device acceptance in this batch |
| Production soak/quota headroom | YELLOW | No deployed workload measurement |
| Stage 1 | YELLOW | 30/40 provisional; ten criteria open |
| Gate 10 | LOCKED | 0/10 |
| Stages 2–6 | LOCKED | Not authorized |
| Scanner Pair | DEFERRED | After WebSocket Production 100% only |
| Final APK | LOCKED | Stage 6 only |

## 11. Change and cost boundary

This batch created no Cloudflare resources, deployed no Worker, changed no usage model, changed no billing settings, activated no provider, deployed nothing to Vercel, merged no PR, changed no `main` code, and produced no APK. The documentation file is added to the existing PR #20 working branch only.

The branch's `vercel.json` explicitly disables Vercel deployments for `work/batch182-websocket-server-master-switch`. The CI workflow ignores `docs/**` and Markdown files on push; therefore this documentation-only commit is not represented as a new code CI run. The prior exact-head source/test CI remains the cited proof for the unchanged runtime tree.

**No claim of 100% WebSocket Production is made.** The next highest-value engineering work is dependency portability and auth/state/provider parity, while preserving the no-deployment and no-paid-activation guardrails.
