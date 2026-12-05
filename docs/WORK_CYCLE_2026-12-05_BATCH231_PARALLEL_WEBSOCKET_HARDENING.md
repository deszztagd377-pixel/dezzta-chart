# DEZZTA CHART — Batch 231
## Parallel WebSocket hardening, lifecycle race correction, and deadline execution
Date: 2026-12-05
Branch: work/batch144-fresh-trivy-container-gate
PR: #19 (OPEN / DRAFT / UNMERGED)
Deadline: 2026-12-24 — 19 calendar days remain

## 1. Scope and governance

This batch runs six distinct work lanes in one cycle. It does not reopen completed work, does not develop indicators, does not implement Scanner Pair, does not unlock Stage 2, and does not release an APK. Scanner Pair foundation remains frozen at the previously certified 50% from Batch 218.

No Cloudflare/Vercel deployment, custom domain, Tunnel, Durable Object namespace, paid plan, usage-model write, billing read/write, secret mutation, provider activation, or APK build was performed.

## 2. Lane 1 — Scope and source dependency reconciliation

Re-read Batch 219 and current source before changing code.

Verified and retained (not reimplemented):
- `ProviderManagerDemandAdapter` and `ProviderDemandCoordinator` are already wired in `backend/app/main.py`.
- The live provider demand key is shared across timeframe consumers; timeframe is not part of the upstream key.
- First authorized owner starts the live source; additional owners share it; the last owner release stops it.
- Provider auto-start remains disabled by the ZERO MONEY policy; production Databento credentials/live flags are rejected.
- Second-based timeframe policy is already fail-closed by default and requires both explicit enable plus an explicit allowlist. Existing tests cover OFF, ON, unsupported interval, duplicate and inconsistent configuration.
- The client seconds preference does not create a provider feed by itself. The verified live-second timeframe selector remains unavailable until a real provider path is accepted.

Important distinction: the two new route-level WebSocket tests use injected fake sources in isolated tests. They verify lease and lifecycle semantics only; they are not proof of an exchange feed or public production WSS.

## 3. Lane 2 — Architecture and platform research

### Current production topology
The existing ingress Worker is a hardened proxy and requires a real `PRODUCTION_ORIGIN_URL`. No owner-controlled production origin is configured. Do not replace it with an echo fixture, localhost, a workers.dev hostname, or an invented URL.

### Cloudflare Python Workers reassessment
Official FastAPI documentation confirms the `workers.asgi.entrypoint(app)` integration and demonstrates HTTP routes. The page contains no WebSocket example or WebSocket reference. This does not prove ASGI WebSockets are impossible, but it means a real handshake test is mandatory before selection:
https://developers.cloudflare.com/workers/languages/python/packages/fastapi/

The current backend is not a drop-in Python Workers candidate:
- Python Workers run on Pyodide/WebAssembly.
- Cloudflare documents `threading` and `multiprocessing` as importable but non-functional.
- Python Workers' local filesystem is ephemeral and isolated; it is not persistent storage.
- The current backend uses threading in the provider callback path and SQLite/filesystem-backed stores. These semantics cannot be assumed to survive unchanged.
Official references:
https://developers.cloudflare.com/workers/languages/python/stdlib/
https://developers.cloudflare.com/workers/languages/python/how-python-workers-work/

Hyperdrive supports selected TCP database drivers, but requires a database and a Hyperdrive binding. It is not a free replacement for the project's existing Redis security guard, SQLite stores, Firebase Admin identity verifier, or Databento provider:
https://developers.cloudflare.com/hyperdrive/examples/python-workers/

### Native Worker / Durable Object alternative
Cloudflare natively supports inbound Worker WebSockets. Durable Objects provide coordination for multiple WebSocket clients. However, DO outbound connections prevent ordinary idle hibernation and can incur duration; a provider feed cannot be assumed free simply because client WebSockets hibernate:
https://developers.cloudflare.com/workers/runtime-apis/websockets/
https://developers.cloudflare.com/durable-objects/best-practices/websockets/
https://developers.cloudflare.com/changelog/post/2026-06-19-outbound-connections-keep-dos-alive/

### Architecture decision
Do not select a full FastAPI-to-Python-Workers migration as the production path. The current backend depends on runtime semantics that Pyodide does not provide equivalently. Keep the existing FastAPI transport implementation dormant until a genuine $0 origin and legal provider are available. A narrow native JavaScript Worker + DO design remains a separate feasibility candidate, not a production implementation; it requires a port of authentication, persistence, and market-data contracts and its own quota proof.

## 4. Lane 3 — Causality and lifecycle premortem

### New source issue found
In `ProviderManager._supervise()`, the live SDK's synchronous `source.start()` runs in `asyncio.to_thread()`. Cancelling the coroutine awaiting `to_thread` does not stop its worker thread. The shutdown path could therefore call `source.stop()` while the original `source.start()` thread was still executing.

Consequences:
- A slow connection handshake could overlap start and stop on the same source instance.
- A stop-before-start-completes ordering could leave source state ambiguous.
- The existing short cancellation test did not deterministically hold the start thread open, so it did not prove this ordering.

### Correction applied
The supervisor now creates a named task for the thread operation, awaits it through `asyncio.shield()`, and when cancellation arrives, waits for the start thread to settle before propagating cancellation into the cleanup path. This follows the LiveSource contract that `start()` is non-blocking after connecting.

### Regression proof added
A deterministic test blocks the source-start thread, initiates cancellation, verifies shutdown remains pending, releases the start thread, and asserts `stop()` is called only after start has completed.

The test is not yet accepted until the exact-head CI run completes successfully.

## 5. Lane 4 — Cost and quota mathematics

Cloudflare Workers Free published ceilings:
- 100,000 requests/day
- 10 ms CPU per invocation
- 128 MB memory
- 50 subrequests per invocation
Official current limits:
https://developers.cloudflare.com/workers/platform/limits/

If each client reconnect requires one ticket request and one WebSocket upgrade, a conservative request-count model is:

`R = N × (1440 / T) × 2`

N = concurrent clients; T = reconnect interval in minutes.

| Clients | Reconnect interval | Estimated requests/day |
|---:|---:|---:|
| 10 | 10 min | 2,880 |
| 10 | 1 min | 28,800 |
| 34 | 1 min | 97,920 |
| 35 | 1 min | 100,800 |

The last two examples show why an unrestricted reconnect policy is not acceptable. These are theoretical counts under the stated two-request assumption, not a safe capacity guarantee. They exclude health checks, other API requests, CPU, data storage, DO duration, bandwidth, account-wide traffic and provider limits. No deployment or load test against the owner's account is justified while the zero-cost account discrepancy remains unresolved.

## 6. Lane 5 — Red-team and stress tests added

### New code changes
1. `backend/app/provider.py`: serialize cancellation with completion of the blocking provider start thread.
2. `backend/tests/test_provider.py`: deterministic cancellation-during-start regression test.
3. `backend/tests/test_api.py`: two authenticated WebSocket clients on 1s and 5s timeframes share one fake upstream; closing the first client must retain the upstream; closing the final client must stop it exactly once.

### Existing guardrails rechecked
- Seconds timeframes default OFF and require an explicit allowlist.
- Unapproved second intervals are rejected before ticket issuance.
- Shared source identity excludes timeframe, so a 1s/5s consumer pair should retain one upstream lease.
- Origin proxy validates fixed origin, allowed routes/methods/query keys, request body cap, redirects, and a 10-second upstream deadline.
- CI policy blocks deployment from work branches and disallows billable Cloudflare bindings in the production ingress configuration.

### Five-mode premortem
| Failure mode | Early warning | Prevention | Fallback |
|---|---|---|---|
| Start/stop thread race | Stop called before start thread settles | Shield and join start task; deterministic test | Keep provider disabled until adapter lifecycle is accepted |
| First timeframe closes the shared source | Active lease count drops to zero while another panel remains | Two-client 1s/5s integration test | Fail closed and disable live second intervals |
| Fake origin is mistaken for production | 101 works only against fixture | Require DNS/TLS ownership and a real origin handshake | Keep public WSS unaccepted |
| Free quota exhausted by reconnect churn | Request burn approaches daily ceiling | Exponential backoff, jitter, conservative concurrency budget | Disable live route; no paid fallback |
| No legal permanent-$0 market feed | No official terms covering instruments and redistribution | Provider legal/cost gate | Offline/sample mode; no synthetic data presented as live |

## 7. Lane 6 — Execution sequence and exact definitions of done

1. **Lifecycle cancellation race** — Done only when exact-head CI runs the new deterministic regression test and the full backend suite.
2. **Multi-timeframe shared lease** — Done only when exact-head CI passes the two-client route integration test and proves start count = 1, first release leaves one lease and zero stop calls, final release leaves zero leases and exactly one stop call.
3. **Seconds toggle contract** — Done only when server OFF rejects seconds intervals, ON allows only allowlisted intervals, and the multi-client test proves closing one seconds consumer does not interrupt another timeframe.
4. **Origin proof** — Done only with owner-controlled DNS/TLS, a reachable real origin, a bidirectional WSS handshake, auth, message exchange, close and reconnect. A local fixture is insufficient.
5. **Provider/legal proof** — Done only with official source terms for the required real-time instruments, zero recurring cost, and permitted intended display/redistribution.
6. **Cost gate** — Done only after all Cloudflare products, limits, usage model and account evidence reconcile without paid activation or billable fallback.
7. **Production acceptance** — Declare WebSocket Production 100% only after items 1–6 pass. CI alone cannot close items 4–6.

### Plan B trigger
- If the Python ASGI adapter fails the real WebSocket scope/handshake proof, do not port the whole FastAPI backend to Python Workers.
- If the required backend semantics cannot be preserved under Pyodide, reject that migration rather than weakening auth, persistence, or lifecycle guarantees.
- Evaluate native JavaScript Worker + DO only as a narrow transport/state port with its own explicit Free quota and provider-cost gate.
- If no legally usable permanent-$0 feed and no verified origin exist, keep live data disabled; do not fabricate a production connection.

## 8. CI provenance and current exact-head status

- Batch 230 documentation commit `7c7ce0fa7114ea44ae5675192c9e5970504413b0`: workflow run #3201, run ID `47476378470`, terminal SUCCESS, Test and Build job 48/48 steps completed. This verifies that documentation-only commit's workflow.
- Source hardening commits:
  - `2a76411664befc6f149e599e3adc6c0f6784cf27` — provider cancellation sequencing.
  - `7d09f59e56a9fe48628735b23680a60ef050106e` — lifecycle race test.
  - `63ad7a171cc8bff225fc97b02f40990e0357b79d` — two-timeframe WebSocket integration test.
- Exact source-head workflow run #3204, run ID `47476867622`: IN PROGRESS at this documentation capture. Latest inspected job had 15/45 steps completed and was running the pinned local workerd runtime test. No pass/fail claim is made for the new tests until the run is terminal and its job steps are inspected.
- The branch's CI concurrency policy does not cancel an active run; only pending runs on the same ref may be superseded.

## 9. Stage status and deadline

- Provider demand wiring: 🟢 existing implementation retained and re-audited.
- Server-side seconds OFF/allowlist policy: 🟢 source and existing tests verified.
- Provider start/stop cancellation correction: 🟢 source patch committed; 🟡 exact-head CI pending.
- Two-timeframe shared upstream integration: 🟢 test added; 🟡 exact-head CI pending.
- Cloudflare ingress source contract: 🟢 existing source/CI coverage.
- Public owner-controlled origin: 🔒 absent/unverified.
- Legal permanent-$0 live provider: 🔒 not accepted.
- Account-wide zero-cost certification: 🔒 unresolved; no billing read performed in this batch.
- WebSocket Production 100%: 🔒 not accepted.
- Stage 1: 30/40 provisional; no stage points added by this batch until its formal acceptance criteria are reviewed.
- Gate 10: 0/10, locked.
- Stage 2–5: locked by stage governance.
- Stage 6 / APK: not started; final APK remains Stage 6 only.
- Scanner Pair foundation: 50% frozen; no new Scanner Pair work.
- Indicators: no indicator development.

Calendar: 19 days remain from 5 December through the 24 December deadline. Completing all six stages and final APK within this window remains high risk. The project will not trade acceptance integrity or the permanent-$0 constraint for a cosmetic green status.

## 10. Change and cost record

- Source files changed: provider lifecycle and two regression test files.
- CI workflow changed: no.
- Cloudflare resource/config changed: no.
- Vercel deployment: none.
- Paid plan/trial: none.
- Billing read/write: none.
- Provider credentials/source activation: none.
- APK build/release: none.
