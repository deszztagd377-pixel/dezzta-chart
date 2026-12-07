# Batch 235 — Python Worker Runtime Capability Reconciliation and Dependency Gate

Date: 7 December 2026  
Branch: `work/batch182-websocket-server-master-switch`  
Parent checkpoint: Batch 234  
PR #20: OPEN / DRAFT; no merge in this batch  
Scope: update the Python Worker portability decision using current official Cloudflare documentation and the exact repository dependency set. No production deployment or account mutation.

## Executive decision

**Keep the isolated Python ASGI proof as the selected experiment, but do not treat it as a production backend port.** Current Cloudflare documentation now explicitly supports Python Workers, FastAPI/ASGI, and TCP sockets (including TLS configuration). This corrects the overly broad implication that a Python Worker cannot use TCP-based clients at all. It does not establish that this repository's exact Redis, Firebase Admin, provider, and cryptography dependency versions work with equivalent semantics.

The production FastAPI service remains the behavioral authority. No production WSS acceptance is awarded by this batch.

## 1. Scope and current repository facts

Inspected on `work/batch182-websocket-server-master-switch`:

- `backend/requirements.txt`: FastAPI, Uvicorn standard extras, Firebase Admin, Redis Python client, cryptography.
- `backend/requirements-dev.txt`: adds Databento SDK and test/HTTP packages.
- `cloudflare/python-asgi-proof/pyproject.toml`: bounded FastAPI dependency and pinned `workers-py==1.17.9`, `workers-runtime-sdk==1.9.6`.
- `cloudflare/python-asgi-proof/src/worker.py`: isolated WorkerEntrypoint with explicit WebSocket path allowlist before ASGI upgrade.
- `cloudflare/python-asgi-proof/test-local.mjs`: local workerd health, text/binary echo, close semantics, unknown-route HTTP 403 and disconnect recovery checks.

The proof fixture imports no production services, credentials, Firebase, Redis, provider SDK, or persistent database. Its passing tests prove the fixture contract only.

## 2. Updated official platform evidence

Official Cloudflare documentation reviewed 7 December 2026:

1. Python Workers are documented as a first-class platform experience, with `pywrangler` for local development and deployment. Python executes through Pyodide/WebAssembly in a V8 isolate.
2. FastAPI/ASGI is explicitly supported through Cloudflare's supplied ASGI adapter; Uvicorn is not required as the Worker server.
3. Python Worker TCP socket support is now documented. The Cloudflare Hyperdrive Python Worker example explicitly describes TCP socket support in Python Workers and lists tested PostgreSQL/MySQL drivers.
4. The underlying Workers TCP API supports `secureTransport: "on"` and StartTLS. Generic TCP support is not equivalent to certification of every Python database/client library.
5. `threading` and `multiprocessing` remain non-functional in the documented Python Worker standard library.
6. The Python Worker filesystem remains ephemeral and isolate-local; it is not a durable/shared store.
7. Pyodide supports pure-Python wheels and selected Emscripten/WASM wheels. A package name existing on PyPI does not prove that a particular dependency version and all transitive native extensions are compatible.

Official references:
- https://developers.cloudflare.com/workers/languages/python/
- https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
- https://developers.cloudflare.com/workers/languages/python/packages/
- https://developers.cloudflare.com/workers/languages/python/stdlib/
- https://developers.cloudflare.com/workers/languages/python/how-python-workers-work/
- https://developers.cloudflare.com/hyperdrive/examples/python-workers/
- https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/
- https://developers.cloudflare.com/workers/languages/python/ffi/
- https://pyodide.org/en/stable/

## 3. Corrected dependency compatibility matrix

| Dependency / runtime surface | Current evidence | Classification | Required proof before use |
|---|---|---|---|
| FastAPI / Starlette ASGI | Official Cloudflare ASGI adapter; isolated fixture passes local workerd | GREEN — isolated protocol only | Keep exact-head local test; production auth/state parity remains separate |
| Uvicorn standard extras | Cloudflare supplies its own ASGI runtime | NOT REQUIRED for Worker entrypoint | Exclude from Worker dependency set; retain for existing backend |
| Redis Python client | Python Worker TCP sockets are documented; Redis protocol/client interoperability is not documented as certified | YELLOW — plausible, unverified | Import, TLS, AUTH, PING, reconnect, timeout, pool, async client and concurrency tests against a controlled Redis fixture |
| Firebase Admin SDK | No exact package/runtime compatibility or revocation/disabled-user parity evidence in this audit | YELLOW — unverified/security blocker | Resolve complete transitive imports; verify signature, issuer, audience, expiry, revocation, disabled-user and entitlement behavior |
| cryptography `>=50,<51` | Pyodide ecosystem includes selected cryptography builds; exact requested version/wheel not proven here | YELLOW — version-specific | Resolve exact Emscripten wheel and run real cryptographic contract tests; no silent downgrade |
| SQLite / local files | Worker filesystem is ephemeral and not shared across isolates | RED for current persistence design | Replace only with a durable supported store and prove transaction, ordering, migration, restart and concurrency semantics |
| threading / multiprocessing | Official docs say import may work but the modules are non-functional | RED where production behavior depends on them | Redesign with async/event-driven runtime primitives; verify cancellation and shutdown |
| Databento/provider adapters | Provider SDK and live source behavior not tested in Pyodide; licensing/free terms are separate requirements | YELLOW — unverified and inactive | Exact package runtime test plus explicit data rights, feed scope, rate limits and permanent-zero-cost evidence |
| WebSocket ASGI adapter | Isolated text/binary, close and pre-upgrade denial contract passed in exact-head CI | GREEN — local fixture only | Still requires public endpoint, real identity, real feed and Android acceptance |

## 4. Five parallel engineering lanes

### Lane A — Runtime and dependency resolution
- Preserve the minimal proof fixture.
- Resolve each exact production package and transitive wheel against the Python Worker/Pyodide runtime.
- Do not add production dependencies to the fixture until each is independently justified.
- Definition of done: locked, reproducible dependency set; exact imports and behavior exercised in local workerd.

### Lane B — Identity and security parity
- Firebase Admin is not assumed portable.
- Preserve signature, issuer, audience, expiry, revocation, disabled-user, owner UID and entitlement checks.
- Never replace these with decode-only JWT parsing or a permissive fallback.
- Definition of done: positive and negative token tests, revocation tests, owner/non-owner authorization and no token leakage.

### Lane C — Shared state and concurrency
- TCP capability does not make isolate-local memory or filesystem durable.
- Redis client compatibility and Redis server reachability are separate questions.
- Prove Redis TLS/auth, atomic lease/fencing, ticket one-time use, ACK/replay ordering, multi-isolate consistency and restart behavior.
- Definition of done: deterministic concurrent/restart tests preserve existing backend semantics.

### Lane D — Cost, quota and operational safety
- No Worker deployment, resource creation, Paid activation, Vercel deployment, provider activation or billing mutation.
- Python Workers being supported does not mean unlimited execution or unlimited sockets.
- Any future runtime plan must include per-request CPU, connection lifetime, socket count, storage, request accounting, reconnect storms and account-wide headroom.
- Definition of done: conservative measured budget and read-only evidence that the selected account configuration remains within the permanent Free policy.

### Lane E — Production and mobile acceptance
- Keep WebSocket Server Master OFF by default and keep the seconds timeframe switch separate and OFF by default.
- Do not call a local echo test a real feed.
- Definition of done: public TLS/WSS, authenticated owner control, non-synthetic permitted data, provider stop acknowledgement, reconnect/replay, Android lifecycle and soak evidence.

## 5. Architecture options and selection

Scores are qualitative engineering risk estimates (1 = low, 25 = extreme), not measured failure probabilities.

| Option | Pros | Cons | Risk /25 | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| A. Python Worker + ASGI with narrow adapters | Cloudflare-native FastAPI/WebSocket runtime; current TCP capability makes Redis investigation technically plausible | Firebase Admin, exact Redis client, provider, durable state and background lifecycle still unproven | 13 | High | Selected only for isolated compatibility proof |
| B. Cloudflare JS ingress → existing FastAPI origin | Retains current Python backend behavior and tested service semantics | No qualified public origin currently established; always-on origin cost/availability is unresolved | 9 if origin proven; 21 today | Medium-high | Switch only after a permanent free, reachable, secure origin is independently proven |
| C. Full backend rewrite into Workers/DO | Unified edge platform and native bindings | Large semantic rewrite, state migration, quota exposure and broad regression surface | 22 | Very high | Reject for current deadline and zero-budget constraint |

**Winning strategy:** continue Option A as a local-only proof while retaining FastAPI as the behavioral reference. Do not deploy until the dependency, identity, state, provider, quota and account-cost gates are independently green.

**Plan B trigger:** switch to Option B only if an origin is proven public, stable, secure, licensed and permanently zero-cost, with no trial conversion or paid upgrade. If neither architecture meets the gates, keep production WebSocket OFF; do not weaken security or cost controls to force a release.

## 6. Red-team premortem

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Redis import works but commands fail | Runtime socket/TLS behavior differs from redis-py assumptions | TLS handshake, AUTH, pool or timeout failures | Shared guard, tickets, ACK/replay | Exact redis-py runtime test with TLS/auth and concurrency | Keep existing backend as authority; no Worker cutover |
| Firebase token accepted but revocation ignored | Incomplete custom verifier or unsupported Admin SDK path | Revoked/disabled user remains authorized | Owner controls and private feed | Full positive/negative identity contract | Keep current verifier outside Worker |
| State disappears after isolate eviction | Ephemeral filesystem or local memory used as authority | Missing cursor/revision after restart | Replay, fencing, ON/OFF convergence | Durable binding and cross-isolate tests | Production OFF until durable parity |
| Provider shutdown is not confirmed | Cancellation/thread semantics differ from current backend | Source handle survives OFF or restart races | Provider sessions and quota | Explicit lifecycle state machine and stop acknowledgement tests | Block restart; retain degraded state |
| Quota/cost assumptions wrong | Confusing platform support with free unlimited capacity | request/CPU/socket use rises or quota responses occur | Whole account's Worker workloads | No deployment before measured budget and billing proof | Keep all production routes inactive |

## 7. Ordered execution and strict Definition of Done

1. **Dependency lock and import matrix** — exact package versions, transitive wheel availability, import smoke and locked local runtime.  
2. **Redis protocol proof** — TLS, authentication, PING, atomic operations, lease fencing, reconnect, timeout and concurrent client behavior.  
3. **Firebase identity proof** — valid, invalid, expired, wrong issuer/audience, revoked, disabled, owner and non-owner tests.  
4. **Durable state proof** — restart, isolate separation, ticket one-time use, ACK/replay and ordering parity.  
5. **Provider runtime and rights** — package compatibility plus verified non-synthetic data and permanent no-cost/license terms.  
6. **Quota/security review** — account-level headroom, bounded connections, rate limits, reconnect jitter and no automatic paid fallback.  
7. **Public WSS and Android acceptance** — only after steps 1–6; deployment must be a separately justified, bounded production action.  
8. **Stage 1 closeout** — all 40 criteria evidenced; Gate 10 only after Stage 1 is 100%.

## 8. Batch 235 status

| Workstream | Status | Evidence boundary |
|---|---|---|
| Batch 234 checkpoint and PR #20 state reconciliation | GREEN | Current PR metadata and branch documents inspected |
| Current official Python Worker / ASGI capability reconciliation | GREEN | Official Cloudflare documentation reviewed |
| Python Worker TCP and TLS capability correction | GREEN | Official TCP socket and Hyperdrive Python Worker documentation |
| Existing isolated ASGI/WebSocket fixture | GREEN — retained | Prior exact-head local workerd contract evidence; not rerun |
| Redis client compatibility | YELLOW | TCP capability exists; exact redis-py integration untested |
| Firebase Admin parity | YELLOW | No exact runtime or security-contract proof |
| cryptography exact wheel | YELLOW | General Pyodide support is not proof for the pinned version |
| Durable shared state | YELLOW — BLOCKING | Existing local filesystem and in-memory state cannot be used as cross-isolate authority |
| Provider runtime and rights | YELLOW | No qualified active provider |
| Public production WSS | BLOCKED | No production endpoint acceptance |
| Account-wide ZERO COST | UNVERIFIED | Batch 234 billing-read permission gap and usage-model discrepancy remain open; no setting changed |
| WebSocket Server Master source/UI | GREEN — source/CI scope | Not live production behavior |
| Seconds timeframe switch | GREEN — source/CI scope | Remains separate and OFF by default |
| Stage 1 | YELLOW — 30/40 provisional | No new acceptance points awarded |
| Gate 10 | LOCKED — 0/10 | Not started |
| Stages 2–6 | LOCKED | No stage skipping |
| Scanner Pair | DEFERRED | After WebSocket Production reaches 100% |
| Final APK | LOCKED | Stage 6 only |

## 9. Change and cost boundary

This batch is a documentation/evidence update only. It creates no Cloudflare resource, performs no deployment, does not activate Workers Paid or any paid service, does not change billing, does not deploy to Vercel, does not activate a provider, does not modify production runtime code, and does not build or release an APK.

The existing CI workflow ignores documentation-only changes; therefore this batch does not claim a new CI run. Previously green runtime evidence is retained, not rerun.

**No claim of 100% WebSocket Production is made.**
