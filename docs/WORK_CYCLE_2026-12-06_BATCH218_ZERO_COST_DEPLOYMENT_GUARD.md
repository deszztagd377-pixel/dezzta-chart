# DEZZTA CHART — Batch 218 Zero-Cost Deployment Guard & Production Boundary Audit

Date: 2026-12-06 (UTC; deadline uses 24 Dec 2026)
Branch: `work/batch202-fastapi-redis-server-time-lease`
Config commit: `4e713842521ccff657ed98874c3455c79db6c106`
Active PR: [#23](https://github.com/deszztagd377-pixel/dezzta-chart/pull/23)
CI for config commit: [run #47636723174](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47636723174) — COMPLETED SUCCESS, 48/48 steps.
Scope: zero-cost deployment guard, read-only Cloudflare/Vercel account inventory, production architecture feasibility, and adversarial review. No production deployment, DNS mutation, Cloudflare resource creation, billing mutation, Workers Paid activation, Vercel deployment, or provider activation.

## 1. New completed change — prevent automatic Vercel deployment from the active work branch

The repository's root `vercel.json` previously disabled automatic Git deployment for several work branches but omitted the active WebSocket branch. Vercel's official Git configuration documentation states that unspecified branches default to enabled. A normal Git push could therefore create a Preview deployment and consume Hobby deployment/build/storage allowance.

Change committed:
- `git.deploymentEnabled["work/batch202-fastapi-redis-server-time-lease"] = false`
- Existing `main: true` and prior branch rules are unchanged.
- JSON was parsed after modification and the exact branch value was asserted to be boolean `false`.
- Commit: `4e713842521ccff657ed98874c3455c79db6c106`.

Read-only Vercel verification immediately after the commit:
- Team plan: Hobby.
- Two linked projects found: `dezzta-chart` (Vite) and `dezzta-chart-ws-poc` (FastAPI).
- No deployment records were returned for the active branch in either project at verification time.
- No Vercel deploy/create action was called.
- Both projects report SSO protection enabled; project metadata reports `live: false`.
- The `vercel.json` guard is present and valid at repository root. Vercel's project metadata response did not expose each project's effective root directory, so whether this file is loaded by each of the two linked projects remains [PERLU VERIFIKASI]. The zero deployment records returned for the active branch are a point-in-time observation, not proof of future suppression for a project whose root directory differs. Do not push further branch commits until the root-directory applicability is confirmed or project-level Git deployment suppression is independently verified.

Official Vercel reference: https://vercel.com/docs/project-configuration/git-configuration

## 1A. Exact-commit CI completion

The push workflow for `4e713842521ccff657ed98874c3455c79db6c106` completed with SUCCESS:
- Workflow steps: 48/48 completed successfully.
- Backend suite: 1,613 passed, 1 skipped, 6 upstream deprecation warnings (66.48 seconds).
- Skip reason: `tests/test_shared_guard_tls_integration.py` requires an isolated Redis TLS CI fixture that was not configured for that separate test. The dedicated Redis TLS CA/hostname fixture step in the same workflow passed.
- Frontend build, frontend bundle secret scan, FastAPI WebSocket POC, Redis TLS fixture, backend container build/smoke, dependency audits and repository secret scan completed successfully.
- `pip-audit`: no known vulnerabilities found.
- Trivy HIGH/CRITICAL scan: all listed Alpine and Python package targets reported 0 vulnerabilities. This scan was configured for HIGH/CRITICAL only; it does not prove absence of LOW/MEDIUM issues.
- Gitleaks outcome: success.

CI evidence is exact-commit repository evidence. It does not exercise a public WSS endpoint, live Firebase, live provider feed, production Redis, or a physical Android device. The synthetic WebSocket and synthetic benchmark outputs remain explicitly synthetic.

## 2. Cloudflare read-only account inventory

The Cloudflare API returned exactly two deployed Worker scripts:
- `dezzta-chart-runner-relay`
- `dezzta-chart-wss-lifetime-probe`

No dedicated `dezzta-chart-production-ingress` Worker was found. The Durable Objects namespace inventory returned an empty list. The existing repository config `cloudflare/wrangler.jsonc` names `dezzta-chart-synthetic-proof`, sets `workers_dev: false`, `preview_urls: false`, and labels its vars `PROOF_MODE: synthetic-only`. This config is not a deployed production ingress.

The existing `cloudflare/tunnel/compose.yaml` requires a Docker host, a local Tunnel token file, and a durable backend volume. This does not satisfy the one-Android-device/no-owner-PC constraint and is not a deployable path in the current environment.

No Cloudflare resource was created or modified.

## 3. Billing evidence reconciliation — unresolved by design, no account mutation

Three independent observations now exist:

1. User-provided dashboard screenshot (filename timestamp 2026-12-05 11:49): Workers Free is shown as Active and the payment-method panel says no payment method is on file.
2. Cloudflare API Worker inventory/settings: both deployed Workers report `usage_model: standard`.
3. Cloudflare Billing Read endpoints (subscriptions, billing profile, billing history, billing usage) return HTTP 403 because this connection lacks `billing:read`.

Cloudflare's current pricing documentation says Workers Paid accounts have access to the Standard usage model and lists a minimum USD 5/month account charge for Workers Paid. Therefore the screenshot and per-Worker usage-model metadata are in conflict. The metadata does **not** prove an invoice or an amount due, and the screenshot does **not** prove every product or subscription is free. Account-wide ZERO COST remains UNVERIFIED. This is a hard deployment stop, not permission to change billing settings.

No payment method, subscription, usage model, spending limit, or billing setting was changed.

References:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/

## 4. Quantitative free-tier boundary

Cloudflare's published Workers Free limits include:
- 100,000 Worker requests/day;
- 10 ms CPU per invocation;
- 128 MB isolate memory.

Durable Objects Free limits include:
- 100,000 requests/day;
- 13,000 GB-seconds/day;
- SQLite-backed storage only on Free;
- 5 GB total SQLite stored data;
- 5 million row reads/day and 100,000 row writes/day.

A continuously active 128 MB Durable Object has a conservative full-day duration envelope:
`0.125 GB × 86,400 seconds = 10,800 GB-s/day`.
That is `10,800 / 13,000 = 83.08%` of the published Free daily DO duration allowance for one continuously active instance, before any other DO activity. Two continuously active 128 MB instances would imply `21,600 GB-s/day`, exceeding that allowance. This is a planning upper-bound calculation, not a measured runtime profile. Hibernation can avoid idle duration charges for eligible inbound WebSocket sessions, but it is not a universal exemption for active work or outgoing provider WebSockets.

Cloudflare also documents that WebSocket connections pin a DO in memory unless the Hibernation API is used; outgoing WebSocket use cases do not support that hibernation mechanism. Consequently, an always-on provider feed plus per-series DO fan-out cannot be certified as permanently zero-cost from a free-tier label alone.

References:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- https://developers.cloudflare.com/durable-objects/examples/websocket-hibernation-server/

## 5. Architecture options and decision

Risk score: 1 = lowest risk, 25 = highest risk.

| Option | Pros | Cons | Risk | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| A. Native JS Worker + SQLite Durable Object + Hibernation API | Native Cloudflare WebSocket server; stateful coordination; can use account-provided workers.dev hostname | Needs careful port of Firebase ticket validation, provider adapter, persistence/replay and hibernation; active upstream feed still consumes finite DO budget; billing conflict unresolved | 16/25 | High | Only after billing/usage-model reconciliation, local workerd proof, quota model, and real provider protocol proof |
| B. Existing FastAPI + Cloudflare Tunnel | Preserves current backend and Python dependencies | Requires an owner-operated always-on host, Tunnel token, and DNS/domain prerequisites; incompatible with one-phone-only setup | 21/25 | High | Only if an independently available host and domain become available without cost |
| C. Port FastAPI to Python Workers | Cloudflare documents FastAPI through ASGI; avoids external Linux host | WebSocket-route compatibility and Firebase Admin, Redis TCP, SQLite and provider-library portability remain unproven | 22/25 | Very high | Only after dependency-by-dependency runtime proof with no paid bindings |

Winning investigation strategy: **Option A**, but only as a local/CI architecture proof. It is not approved for production deployment. It is the only option aligned with Cloudflare + no owner PC, while preserving a native WebSocket server path. If free-plan and account usage evidence cannot be reconciled, Plan B is to keep production ingress disabled and continue with local workerd contract tests; do not switch to a paid plan or silently substitute a paid provider.

## 6. Five-mode pre-mortem and hard controls

| Failure mode | Root cause | Early signal | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Unexpected Cloudflare charge | Worker Standard usage model or another billable product is active | Dashboard/API usage metadata disagree; billing read unavailable | Account billing | No deployment/resource creation; no paid-plan switch; reconcile all products before activation | Keep ingress disabled |
| Free quota exhausted | Always-on DO duration, high request rate, or per-series fan-out | Daily usage approaches 80% of any free allowance | Feed disconnects / requests rejected | Account-wide quota budget, bounded admission, seconds TF OFF by default, per-user and per-series caps | Degrade to non-live/static educational data only |
| Vercel build usage consumed by branch pushes | Active branch omitted from deployment disable rules | Preview deployment appears for work branch | Hobby build/storage allowance | Exact branch `deploymentEnabled:false`; verify deployment inventory after pushes | Stop pushes to linked branch and use docs-only local artifacts until guard is confirmed |
| Synthetic endpoint mistaken for production | Synthetic proof Worker shares WebSocket terminology with product | Endpoint returns synthetic series or lacks real provider IDs | False production acceptance | Separate synthetic namespace, explicit `PROOF_MODE`, require real provider event IDs | Keep production status locked |
| Provider or Android Origin integration mismatch | Production allowlist/config differs from generated Capacitor Origin; no physical device test | Ticket preflight fails or handshake rejects Origin | Android live feed unavailable | Exact Origin allowlist; Firebase bearer verification; device E2E before release | Keep Server Master OFF and defer feed activation to Stage 6 |

## 7. Five work lanes and status ledger

| Work lane | Completed evidence | Status |
|---|---|---|
| Scope / dependencies | Active branch and project roots identified; two Workers and zero DO namespaces enumerated | 🟢 inventory complete |
| Research / architecture | Three hosting options compared against Cloudflare docs, no-PC constraint and free-tier limits | 🟢 decision recorded |
| Security / red team | Synthetic vs production boundary, Origin, Firebase ticket and billing mismatch reviewed | 🟢 audit recorded |
| Cost / quota math | Workers and DO Free limits documented; 128 MB continuous-active DO bound calculated | 🟢 model recorded |
| Vercel deployment safety | Active branch explicitly disabled; JSON parse/assertion passed; deployment inventory showed 0 records on active branch | 🟢 guard implemented and read-only check passed |

Remaining production acceptance is intentionally not marked green:
- [PERLU VERIFIKASI] production CORS allowlist contains `https://localhost`;
- [PERLU VERIFIKASI] dedicated public WSS endpoint and HTTP 101;
- [PERLU VERIFIKASI] production Firebase identity/ticket bridge;
- [PERLU VERIFIKASI] real provider events in both directions;
- [PERLU VERIFIKASI] owner Redis TLS/ACL/persistence/replay under production configuration;
- [PERLU VERIFIKASI] physical Android lifecycle/reconnect/replay;
- [PERLU VERIFIKASI] measured load/soak and account quota headroom;
- [PERLU VERIFIKASI] billing and product-wide zero-cost state.

## 8. Definition of done and next execution sequence

1. **Vercel branch guard** — done when exact branch config is boolean false, valid JSON, and no deployment record appears after commit. Current config parse passed; Vercel inventory showed zero active-branch records.
2. **Cloudflare billing/usage reconciliation** — done only when account plan, each Worker usage model, subscriptions, billing history, usage and all billable products agree. Current API billing reads are 403; keep this open and do not deploy.
3. **Production ingress selection** — done only when one selected architecture has a verified public hostname, supported runtime, auth, persistence and rollback path without paid dependencies. Not done.
4. **WSS handshake** — done only with public DNS/TLS and HTTP 101 from the real endpoint; no synthetic fixture counts.
5. **Real provider data path** — done only when event IDs and timestamps prove genuine provider data, with bidirectional client flow, replay and reconnect.
6. **Android acceptance** — done only on the target physical Android device, including background/foreground, network handover, token renewal and reconnect.
7. **Quota/soak** — done only with measured request, CPU, DO GB-s, storage and provider usage against conservative free-tier budgets.
8. **Stage 1 closure** — done only after all 40 criteria and Gate 10 evidence are accepted. Stage 2–6 remain locked; Scanner Pair remains deferred; final APK remains Stage 6 only.

No production deployment is authorized by this report. The WebSocket Master remains OFF for production until all production acceptance criteria are evidenced.

