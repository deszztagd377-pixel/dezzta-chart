# DEZZTA CHART — Stage Status Batch 148: Cloudflare runtime and production WebSocket audit

**Cut-off:** 1 December 2026  
**Delivery target:** 24 December 2026 — 23 calendar days remaining  
**Repository:** `deszztagd377-pixel/dezzta-chart`  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**PR:** [#18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18) — OPEN, unmerged  
**Audited PR head:** `fb42cdbb1e6c38e04fe02a21dbc8fd9d5d416baf`  
**Latest verified CI run:** [#46644385635](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46644385635) — SUCCESS, terminal; Test and Build job completed all 45 reported steps.

---

## 1. Executive decision

Cloudflare can host DEZZTA components. Cloudflare officially supports FastAPI through its Python Workers ASGI adapter. That fact alone does **not** establish that the existing DEZZTA FastAPI backend can be moved unchanged to Python Workers.

The current backend dependency/runtime contract includes `uvicorn[standard]`, `databento`, `firebase-admin`, `redis`, and `cryptography>=50,<51`. The backend source also calls `asyncio.to_thread`. Python Workers execute on Pyodide/WebAssembly; Cloudflare documents that `threading` is not functional there, and that Python packages must be pure Python, PyEmscripten-compatible, or included in Pyodide. Therefore, an unchanged full-backend deployment to Python Workers is not accepted by this audit.

Cloudflare Containers can run a conventional containerized FastAPI service, but the official Containers pricing page lists no Free-plan container allocation; included container resources are part of Workers Paid. That does not meet the project's strict ZERO COST constraint. No paid plan is authorized.

**Decision:** retain Cloudflare as the intended platform; do not deploy the current ingress proxy until a compatible, reachable backend origin exists. Do not replace security controls or claim production WSS acceptance based on local synthetic tests.

## 2. Five independent engineering workstreams

| Workstream | Evidence checked | Status | Acceptance boundary |
|---|---|---|---|
| A. GitHub CI and source integrity | Exact PR head, latest workflow job and step outcomes, current backend dependency manifest | 🟢 | CI is green for the recorded commit; CI does not prove public service operation |
| B. Cloudflare account and resource inventory | Live API inventory of Worker scripts, Durable Object namespaces, Tunnels, zones, account Workers subdomain | 🟢 | Inventory is confirmed; no production DO namespace, Tunnel, or DNS zone exists |
| C. Cloudflare ingress implementation | Existing ingress source, route/method allowlist, HTTPS origin validation, credential-query rejection, Wrangler manifest | 🟢 | Source and manifest tests are green; production ingress has not been deployed |
| D. FastAPI runtime compatibility | Existing requirements and backend source checked against current Cloudflare Python Workers runtime documentation | 🟢🟡 | FastAPI ASGI is supported; complete DEZZTA dependency/runtime compatibility is not established |
| E. WebSocket production acceptance | Local workerd synthetic-origin handshake/frame tests, DO simulation tests, deployed synthetic lifetime probe inventory, missing origin and production bindings | 🟢🟡 | Synthetic transport evidence is green; public authenticated production WSS and physical Android acceptance remain open |

The five workstreams are separate dimensions and are not averaged into a false production-completion percentage.

## 3. Cloudflare account facts — live inventory

Read-only Cloudflare API inventory on 1 December 2026 returned:

- Worker scripts: **2**
  - `dezzta-chart-runner-relay`
  - `dezzta-chart-wss-lifetime-probe`
- Durable Object namespaces: **0**
- Named Cloudflare Tunnels: **0**
- DNS zones: **0**
- Account Workers subdomain: `deszztagd377`
- The two existing scripts have their Workers subdomain enabled and preview URLs disabled.
- The lifetime probe has two deployed versions; the runner relay has four deployment records.
- The production ingress Worker `dezzta-chart-production-ingress` is **not** among the deployed scripts.

No Cloudflare resources were created, deleted, or deployed during this audit.

## 4. Source-level compatibility findings

### 4.1 Confirmed supported

Cloudflare's FastAPI guide documents the `workers.asgi.entrypoint(app)` integration. Python Workers support selected Python packages and PyEmscripten wheels.

Official references:
- https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
- https://developers.cloudflare.com/workers/languages/python/packages/
- https://developers.cloudflare.com/changelog/post/2026-09-02-python-workers-web-framework-support/

### 4.2 Runtime constraints that matter to this backend

Cloudflare documents that Python Workers execute using Pyodide/WebAssembly. The standard-library documentation specifically states that `threading` and `multiprocessing` are not functional, and that the filesystem is ephemeral and isolate-local.

The inspected DEZZTA backend source uses `asyncio.to_thread` for identity verification and access checks. The current dependency manifest includes:

```text
fastapi>=0.115,<1
uvicorn[standard]>=0.30,<1
databento>=0.88,<1
firebase-admin>=6.5,<8
redis>=5.2,<7
cryptography>=50,<51
```

This creates concrete compatibility work:
1. Remove or redesign thread-dependent paths before a Python Workers port can be considered.
2. Verify each exact pinned dependency and transitive dependency against the Cloudflare Pyodide/PyEmscripten runtime. Do not infer support merely because FastAPI itself is supported.
3. Preserve Firebase token verification, revocation checking, and entitlement checks. No bypass is allowed.
4. Replace assumptions about local persistent filesystem state with supported durable Cloudflare bindings only after a data-integrity migration plan and tests exist.
5. Verify Redis connectivity and protocol behavior against the actual Cloudflare runtime. A standard Python Redis client working on CPython is not proof of compatibility in Workers.

Official runtime references:
- https://developers.cloudflare.com/workers/languages/python/
- https://developers.cloudflare.com/workers/languages/python/stdlib/
- https://developers.cloudflare.com/workers/languages/python/packages/
- https://pyodide.org/en/stable/usage/packages-in-pyodide.html

### 4.3 Container route and zero-cost constraint

The existing backend Dockerfile is a conventional Linux container image running Uvicorn. Cloudflare Containers are the closest execution model for that unchanged image. The official Containers pricing documentation shows no Free-plan allocation for container compute; the included container allowance is associated with Workers Paid.

Therefore, Cloudflare Containers are not selected under the current ZERO COST rule.

Official reference:
- https://developers.cloudflare.com/containers/platform/pricing/

## 5. WebSocket evidence separation

### Green — verified source/local test evidence

- FastAPI exposes `/ws/market-data` and `/v1/auth/websocket-ticket`.
- The source contains Firebase identity checks, entitlement checks, ticket consumption, replay/sequence handling, heartbeat, reconnect support, and optional durable ACK logic.
- Cloudflare ingress source exposes only the health, ticket, and market-data WebSocket routes.
- The ingress validates HTTPS origin configuration, rejects credentials in query strings, restricts methods and paths, and fails closed when the origin is unavailable.
- Local pinned workerd tests exercise a Worker handshake and bidirectional frames through a synthetic service-bound origin.
- The CI suite exercises the synthetic Durable Object hibernation, alarms, and per-series isolation paths.
- The existing synthetic lifetime probe was deployed to Cloudflare and previously recorded a 270.167-second synthetic session with 28 pongs and normal close. This is a synthetic transport measurement, not market-data production acceptance.

### Green-near-yellow — public production acceptance still open

- No reachable, owner-controlled FastAPI production origin has been verified.
- The secret `PRODUCTION_ORIGIN_URL` is not configured for the production ingress Worker.
- The production ingress Worker is not deployed.
- No production Durable Object namespace exists in the account inventory.
- Firebase real-token, revocation, and entitlement E2E through a deployed public ingress has not been executed.
- Production Redis TLS/ACL/persistence/recovery has not been accepted in the target runtime.
- Physical Android WSS lifecycle, mobile-network handover, reconnect, replay, and close-handshake acceptance has not been performed.
- Provider access and live data activation remain deferred to Stage 6 by project design.

Keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false` until target-environment receipt, lease, reconnect, and recovery acceptance is complete. Never route live traffic to the synthetic probe.

## 6. Latest CI result — purpose-level interpretation

Run: [#46644385635](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46644385635)

- Job: `Test and Build`
- Terminal state: **SUCCESS**
- Reported job steps: **45/45 completed successfully**
- Relevant purpose-specific checks:
  - Cloudflare ingress proxy contract
  - isolated synthetic Worker proof
  - production Tunnel Compose contract
  - pinned local workerd runtime
  - Durable Object hibernation/alarms/isolation simulation
  - frontend tests, secret scanning, and build
  - FastAPI WebSocket POC
  - Redis TLS CA/hostname fixture
  - backend tests
  - SQLite outbox and metrics benchmarks
  - backend container build and shared-Redis/persistent-volume smoke test
  - dependency and container image audits

Interpretation: these checks establish repository and local-runtime evidence for the exact documented CI run. They do not establish a public Cloudflare-to-FastAPI WSS connection, production Firebase authentication, or physical-device acceptance.

## 7. Stage and gate accounting

| Area | Status | Evidence |
|---|---|---|
| Repository CI for run #46644385635 | 🟢 | Terminal SUCCESS, 45/45 reported steps |
| Local Cloudflare ingress runtime | 🟢 | Contract and synthetic workerd handshake/frame tests |
| Cloudflare account inventory | 🟢 | Live API inventory completed |
| Python Workers FastAPI framework support | 🟢 | Official ASGI integration documented |
| Full existing FastAPI backend on Python Workers | 🟢🟡 | Runtime and dependency compatibility not established |
| Public production WSS | 🟢🟡 | No verified origin, no production ingress deployment, no public E2E |
| Stage 1 | 🟢🟡 | 30/40 provisional (75%); this audit adds no Stage 1 acceptance points |
| Gate 10 | 🔵 Locked | 0/10 validated; remain locked until Stage 1 reaches 40/40 and owner authorization |
| Stages 2–6 | 🔵 Locked | No stage skipping or indicator development |
| Final APK | 🔵 Stage 6 only | No final release |

Stage 1 open criteria remain: **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39**.

## 8. Immediate engineering sequence

1. Build a dependency compatibility matrix for the exact DEZZTA backend lock set against the current Pyodide/PyEmscripten runtime. Include transitive dependencies, not just direct package names.
2. Run a minimal Cloudflare Python Worker ASGI proof with only the subset that is actually compatible. This must be isolated from production and must not receive real Firebase credentials or provider secrets.
3. In parallel, map every backend feature to Cloudflare runtime capabilities: HTTP, WebSocket, async outbound HTTP, durable storage, and provider integration.
4. Preserve the existing FastAPI backend and security semantics until the compatibility proof passes. Do not force a premature rewrite.
5. If a zero-cost Cloudflare-native implementation is feasible, design the migration as a separate branch and prove it with local CI before any deployment.
6. Only after an owner-controlled public origin and the production secret are verified should the ingress Worker be deployed. Then run public WSS authentication, subscription, replay, reconnect, close, load/soak, and Android acceptance.
7. Reconcile Stage 1 criteria independently. Gate 10 remains locked until 40/40 Stage 1 acceptance and explicit owner authorization.

## 9. Governance and cost controls

- PR #18 remains OPEN and unmerged.
- App repository `main` remains untouched.
- No Vercel deployment was initiated.
- No Cloudflare production Worker deployment or resource creation was performed.
- No paid plan, paid Container, paid database, or external host was selected.
- The cancelled 10-minute interval automation remains cancelled.
- No indicator implementation or Scanner Pair implementation was started.
- Final APK release remains reserved for Stage 6.
- ZERO COST remains a hard constraint; free quotas are finite and must be measured before activation.

**Batch 148 result:** Cloudflare is confirmed as a viable platform for DEZZTA components, but the existing FastAPI backend cannot yet be declared directly portable as-is to Python Workers. The next proof must be dependency- and behavior-level, not a framework-only hello-world test.
