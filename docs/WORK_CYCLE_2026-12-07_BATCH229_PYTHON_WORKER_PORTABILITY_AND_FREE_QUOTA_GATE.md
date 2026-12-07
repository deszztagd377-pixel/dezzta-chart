# Batch 229 — Python Worker Portability and Free-Quota Gate

Date: 7 December 2026  
Branch: `work/batch182-websocket-server-master-switch`  
Scope: parallel evidence audit following Batch 228. This batch does not repeat the already-green Cloudflare ASGI adapter source audit or upstream FastAPI echo-test inspection.

## Executive decision

**Do not port `backend/app/main.py` wholesale into a Python Worker.** Keep the current FastAPI backend as the behavioral reference. Continue with a deliberately isolated Python Worker runtime proof, then migrate only a narrow, stateless WebSocket edge after its runtime behavior and identity/state contracts have passed independent tests.

This is a technical direction, not production acceptance. No live endpoint, licensed market feed, account-wide zero-cost state, or production identity/state replacement has been established.

## 1. Repository evidence inspected

At branch HEAD `13f244b3251f465664b37fe33a4d1ebfe39b4e21`:

- `backend/requirements.txt` declares FastAPI, Uvicorn standard extras, Firebase Admin, Redis, and cryptography.
- `backend/requirements-dev.txt` additionally declares Databento SDK and HTTP/test dependencies. Databento is not in the production requirements file, but the backend imports its source adapters in `backend/app/main.py`; import-time behavior and optional-dependency boundaries must be tested, not assumed.
- `backend/app/main.py` composes the live service from SQLite-backed metrics, coverage, instrument registry, alerts, incidents, entitlements and OHLCV stores; Firebase identity verification; Redis shared guard, Redis ACK lease and replay worker; provider manager and Databento source adapters; background event-loop dispatch and process-oriented alert delivery.
- The repository's existing `cloudflare/proof/` suite is a JavaScript Worker/Durable Object synthetic proof. It is not a Python ASGI runtime test and must not be relabeled as one.
- Existing `poc/vercel_ws/` is a separate FastAPI/Vercel proof. It is not evidence of Cloudflare Python Worker compatibility. No Vercel deployment is authorized.

The file-level inspection is evidence of composition and declared dependencies, not a complete transitive-import audit.

## 2. Compatibility and dependency matrix

| Surface | Observed DEZZTA dependency/assumption | Python Worker evidence | Decision |
|---|---|---|---|
| HTTP + WebSocket protocol | FastAPI ASGI in `backend/app/main.py` | Cloudflare documents FastAPI/ASGI support and `workers.asgi.entrypoint(app)` | **Compatible in principle**; isolated runtime test still required |
| Uvicorn | `uvicorn[standard]` in backend requirements | Python Worker supplies its own ASGI adapter/runtime; Uvicorn is not the server entrypoint in the documented pattern | **Do not carry Uvicorn into Worker requirements** without a demonstrated need |
| Firebase Admin | `firebase-admin` declared; `FirebaseIdentityVerifier` used | No verified PyEmscripten/Worker compatibility or semantic parity for token verification and revocation in this audit | **Unproven / security blocker** |
| Redis | `redis` declared; shared guard, ACK lease, replay and worker paths imported | Python Worker is not a conventional TCP server; no verified compatible Redis socket path or durable-state equivalence established | **Unproven / architecture blocker** |
| SQLite and local files | Multiple SQLite stores instantiated by main service | Worker filesystem is ephemeral and isolate-local; cannot be treated as durable or shared | **Incompatible as a persistence design**; must use a proven durable binding/adapter and migration tests |
| Threading / multiprocessing | Background and process-oriented components are present in service composition | Cloudflare documents these modules as non-functional under Pyodide/WebAssembly | **Incompatible where required**; redesign lifecycle with async/runtime primitives |
| Databento/provider SDK | Databento adapters imported by main; SDK in dev requirements | Package wheel/runtime compatibility, network behavior, provider licensing and data rights not established | **Unproven / provider blocker** |
| Cryptography | `cryptography` declared | Python Worker accepts pure-Python/PyEmscripten wheels or packages bundled in Pyodide; no specific wheel validation performed here | **Unproven**; do not assume native wheel availability |
| In-memory OHLCV pipeline | `OhlcvPipeline`, stream hub, ticket store and server control | Per-isolate memory is not shared/durable across isolates | **Possible only as bounded ephemeral edge state**; not a replacement for shared ordering/replay/lease state |

### Non-negotiable security invariants

A port is rejected if it changes any of these semantics: token signature/issuer/audience/expiry checks; revocation and disabled-user rejection; owner and entitlement authorization; ticket purpose/TTL/one-time semantics; lease fencing and loss detection; durable ACK, replay ordering and resnapshot behavior; provider stop acknowledgement and all-replica OFF convergence. No permissive fallback is acceptable.

## 3. Architecture options

Scores are qualitative engineering risk estimates (1 = low, 25 = extreme), not measured probabilities.

| Option | Pros | Cons | Risk /25 | Difficulty | Fit |
|---|---|---|---:|---|---|
| A. Isolated Python Worker + official ASGI adapter; narrow stateless edge only | Direct Cloudflare runtime; no external always-on origin required for the edge; can test locally without deployment | Pyodide package constraints; identity and durable state still need secure adapters | 11 | High | Best next experiment, not yet production |
| B. Cloudflare JS ingress proxy to existing FastAPI origin | Preserves backend semantics and current Python libraries | Requires qualified continuously reachable origin; Batch 227 found none in the connected account | 20 current / 8 conditional | High | Fallback only if a compliant zero-cost origin is actually verified |
| C. Rewrite all backend services into Workers/DO in one pass | Single platform and fewer external moving parts | Broad rewrite; state migration and quota risk; Durable Objects are not an unlimited free Redis substitute | 22 | Very high | Reject |

**Winner:** Option A for isolated proof only. Switch to Option B only if a public origin can be proven continuously available, secure, licensed and permanently zero-cost without relying on a trial or a paid upgrade. If neither condition is met, keep production OFF rather than ship a false production claim.

## 4. Free-tier quota and cost gate

Cloudflare's current official limits page (last updated 25 November 2026) lists Workers Free at 100,000 requests/day, 10 ms CPU time per invocation, 128 MB memory, 50 subrequests per request, 6 simultaneous outgoing connections per request, 64 environment variables per Worker and 5 KB total variable size. The page states that exceeding a Free limit causes the relevant operations to fail; it does not promise unlimited service.

Useful arithmetic:
- Daily request ceiling: 100,000 / 24 = 4,166.67 requests/hour on a uniform average. This average is not a safe burst budget.
- Uniform per-second average: 100,000 / 86,400 = 1.157 requests/second. This is a mathematical average only, not a recommended target or concurrency guarantee.
- A 2× safety reserve would cap planned traffic at 50,000 requests/day (about 0.579 requests/second averaged over a day). A 3× reserve would cap it at about 33,333 requests/day (0.386 requests/second). Actual design must use measured request counts, burst distribution and runtime CPU.
- The 10 ms CPU limit is per invocation, not a promise that a WebSocket connection can perform unlimited CPU work. The edge must avoid expensive per-message work and be measured under the actual runtime.
- WebSocket message/event accounting and sustained-connection behavior must be verified against the exact current platform semantics before a capacity claim is made. Do not infer concurrent socket capacity from the HTTP request/day quota.

**Zero-cost policy:** no deploy, resource creation, paid plan, trial, overage, auto-upgrade, or billing mutation in this batch. Free-plan quota evidence alone does not certify account-wide billing. Existing `usage_model: standard` metadata discrepancy remains open; do not resolve it by changing account settings. If plan/billing state cannot be proven read-only, no deployment is allowed.

Official references:
- Limits: https://developers.cloudflare.com/workers/platform/limits/
- Pricing and Free usage notes: https://developers.cloudflare.com/workers/platform/pricing/
- Python packages: https://developers.cloudflare.com/workers/languages/python/packages/
- Python standard library / Pyodide constraints: https://developers.cloudflare.com/workers/languages/python/stdlib/
- FastAPI: https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
- Python Worker runtime: https://developers.cloudflare.com/workers/languages/python/how-python-workers-work/

## 5. Red-team premortem — five highest risks

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Runtime boots but real app imports fail | Unsupported package/native wheel or import-time side effect | pywrangler bundle/import failure; missing module | WSS service unavailable | Keep proof app isolated; inventory transitive imports and test exact pinned wheels locally | Retain current FastAPI reference; production OFF |
| WebSocket handshake passes but lifecycle leaks | disconnect/cancellation not propagated or task ownership unclear | tasks survive client close; CPU grows after disconnect | Worker resource exhaustion and stale subscriptions | Workerd tests for disconnect, close codes, cancellation, timeout and task completion | Fail closed; reject new live sessions |
| Auth is weakened during migration | Firebase Admin/revocation path replaced by incomplete JWT-only check | revoked/disabled/expired identity accepted | Unauthorized market-data access | Contract tests for issuer, audience, signature, expiry, revocation, disabled user and entitlement | No Worker auth cutover; keep existing verifier |
| ACK/replay consistency is lost | Redis lease/ordering semantics replaced with isolate-local memory | duplicate/gapped cursor, lease not fenced | Data loss, duplicate bars, stale clients | Explicit state adapter contract; concurrency, restart, replay and lease-loss tests | Keep current backend as authority; disable live delivery |
| Free quota or billing assumption is wrong | Treating Free limits as unlimited or trusting `standard` metadata as Free | quota failures, account usage mismatch | Service suspension or unexpected charge risk | No deployment until read-only account-wide plan/billing proof and conservative measured budget | No deploy; keep provider OFF |

## 6. Execution blueprint and strict DoD

1. **Isolated Python Worker fixture**  
   DoD: separate minimal FastAPI app with health route and WebSocket echo route using the official ASGI entrypoint; no credentials, market data, durable writes or production imports.  
   Proof: pinned dependencies; local `pywrangler dev`/workerd; HTTP health; WSS 101; text and binary echo; malformed upgrade rejection; client disconnect; close code; timeout; cancellation/task cleanup.

2. **Negative controls and repeatability**  
   DoD: tests fail if the handshake or echo contract is deliberately broken.  
   Proof: local test output plus exact-head CI. CI must not deploy or call Cloudflare account write APIs.

3. **Full import/dependency inventory**  
   DoD: recursively classify every backend import and transitive package as compatible, replaceable or incompatible, with evidence and version pins.  
   Proof: import smoke test in Pyodide runtime; package bundle output; no unknown marked compatible.

4. **Identity adapter**  
   DoD: preserve Firebase token and revocation semantics.  
   Proof: signed valid token accepted; wrong issuer/audience, invalid signature, expired, revoked, disabled and unentitled principals denied. No secret or token copied into logs.

5. **State adapter**  
   DoD: preserve leases, fencing, durable ACK, replay cursor, resnapshot and provider OFF convergence.  
   Proof: restart, concurrent consumers, lease expiry/loss, duplicate ACK, out-of-order event, replay boundary and stale replica tests.

6. **Quota and account cost proof**  
   DoD: measured request/day, CPU/event, memory, subrequest and storage budget with at least 2× headroom; account-wide no-paid/no-overage state verified read-only.  
   Proof: no trial conversion, no paid activation, no card/overage setting, no resource creation. If any element is unverified, deployment remains prohibited.

7. **Production acceptance**  
   DoD: only after steps 1–6, one explicitly approved minimal deployment, public WSS, real identity, real licensed source, provider OFF convergence, Android lifecycle, reconnect/soak and recovery evidence.  
   Proof: independent endpoint/runtime evidence, not CI alone.

## 7. Batch 229 status

| Workstream | Status | Evidence boundary |
|---|---|---|
| Batch 227 live Cloudflare inventory | 🟢 Retained | Already verified; not repeated |
| Batch 228 official ASGI adapter/source audit | 🟢 Retained | Upstream source only |
| Batch 229 backend direct-dependency and main composition inventory | 🟢 | Repository files and declared dependencies read at pinned branch |
| Cloudflare Free published quota arithmetic | 🟢 | Official published limits; not account entitlement |
| Architecture selection for next proof | 🟢 | Option A selected for isolated experiment only |
| Python Worker local DEZZTA runtime proof | 🟡 | Not yet run |
| Transitive dependency/Pyodide import matrix | 🟡 | Direct inventory only; recursive audit outstanding |
| Firebase revocation/entitlement parity | 🟡 | Not proven |
| Redis lease/ACK/replay replacement | 🟡 | Not designed or tested |
| SQLite/filesystem durable-state replacement | 🟡 | Incompatible as-is; replacement unproven |
| Provider SDK and licensed live data | 🟡 | Package and rights not proven |
| Public production WSS | 🔴 BLOCKED | No qualified deployed origin/runtime acceptance |
| Account-wide ZERO COST certification | 🟡 UNVERIFIED | Usage-model mismatch unresolved; no billing mutation |
| Production provider / all-replica OFF convergence | 🟡 | Not production-tested |
| Android lifecycle E2E | 🟡 | Not yet proven |
| Stage 1 | 30/40 provisional | No new acceptance point awarded |
| Gate 10 | 0/10 locked | Not validated |
| Stages 2–6 | Locked | No stage skipping |
| Scanner Pair | Deferred | No implementation in this batch |
| Final APK | Stage 6 only | No APK built/released |

## 8. Scope and safety record

No application source code was changed. No CI was started because this batch is a documentation/evidence checkpoint and the existing workflow ignores `docs/**` and Markdown-only changes. No deployment, Cloudflare resource creation, Workers Paid activation, billing mutation, Vercel deployment, provider activation, Scanner Pair work or APK build/release occurred.

Deadline: 24 December 2026. From 7 December to 24 December is 17 calendar days by date difference. This remains a target, not a guarantee; the critical path is runtime proof → identity/state parity → licensed source → account cost proof → public endpoint and Android E2E. The deadline cannot justify weakening any gate.
