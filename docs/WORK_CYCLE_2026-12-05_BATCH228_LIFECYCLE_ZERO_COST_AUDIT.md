# Batch 228 — WebSocket lifecycle, ingress compatibility, and zero-cost production boundary

**Audit date:** 2026-12-05  
**Repository:** `deszztagd377-pixel/dezzta-chart`  
**Branch:** `work/batch144-fresh-trivy-container-gate`  
**Pre-audit HEAD:** `4dbb7197d29e01b6ef5743e3618de25ea805ba73`  
**PR:** [#19](https://github.com/deszztagd377-pixel/dezzta-chart/pull/19) — OPEN / DRAFT / UNMERGED  
**Scope:** read-only source inspection and evidence reconciliation. No production deployment, Cloudflare mutation, billing change, secret change, provider activation, Vercel deployment, APK release, or indicator/Scanner Pair implementation.

## Executive decision

The exact-head repository CI remains green, and the Worker manifest's compatibility date now proves that the source configuration opts into Cloudflare's post-2026-11-17 `Request.signal` behavior. That closes the earlier *configuration-date unknown*, not production acceptance.

WebSocket Production is **not accepted at 100%**. The current Worker has no production origin configured in its checked-in manifest and intentionally returns 503 when `PRODUCTION_ORIGIN_URL` is unavailable. No real public origin TLS/WSS handshake or licensed, permanently zero-cost market-data source has been evidenced. The provider SDK wrapper also explicitly labels its live SDK surface UNVERIFIED.

A source-level lifecycle race requires a deterministic regression test before the provider lifecycle can be accepted: cancellation of an asyncio task awaiting `asyncio.to_thread(source.start, ...)` does not terminate the worker thread. The subsequent stop path can therefore call `source.stop()` while `source.start()` is still executing. This is a specific unclosed edge case, not a claim that every normal connection is affected.

**Decision:** keep production ingress and provider activation fail-closed. Do not deploy to discover whether an origin exists. Do not enable a paid plan or select a temporary trial. Keep Stage 1 at 30/40 provisional and Gate 10 at 0/10 until external acceptance evidence exists.

## Lane 1 — scope, variables, and boundaries

### Current verified source facts

1. `cloudflare/production-ingress/wrangler.jsonc` declares:
   - Worker name: `dezzta-chart-production-ingress`
   - entrypoint: `worker.mjs`
   - `compatibility_date: 2026-12-01`
   - `workers_dev: true`
   - `preview_urls: false`
   - observability disabled
   - no checked-in `vars`, `secrets`, Durable Object binding, or custom route.
2. Cloudflare documents that compatibility dates on/after 2026-11-17 receive client disconnect events through `request.signal` by default. The Worker source explicitly forwards the signal into its origin fetch. Thus the source configuration is date-compatible; no deployed Worker behavior is inferred.
3. `worker.mjs` validates the production origin as HTTPS, rejects local/private/loop targets, restricts routes and query parameters, limits ticket bodies, filters upstream headers, rejects redirects, and applies a 10-second origin fetch deadline. It fails closed with 503 when the production origin is absent.
4. `backend/app/provider.py` runs the provider's blocking `start()` through `asyncio.to_thread()`. Cancellation of the awaiting coroutine does not stop an already-running OS thread.
5. `backend/app/databento_sources.py` labels the Databento SDK calls **UNVERIFIED** and says they have not been executed against the real SDK. The ZERO MONEY policy separately disables automatic provider construction/activation. No claim is made that this wrapper is production-validated.
6. `ProviderDemandCoordinator` serializes acquire/release under an asyncio lock and shares one adapter start across multiple leases. Existing tests cover 0↔1 lease transitions, duplicate owner acquisition, retained leases after stop errors, retry, and multiple subscribers.
7. The seconds preference is not a live feed entitlement: the verified-live seconds allowlist remains empty and the backend defaults seconds intervals OFF.

### Dependencies and invariants

- Android/web client → authenticated ticket issuance → Cloudflare Worker → HTTPS origin → authenticated WebSocket session → shared provider → ingestion/persistence → client replay/snapshot recovery.
- A valid connection requires every hop, not merely a successful Worker unit test.
- One upstream must remain active while at least one valid subscriber lease exists; it must stop only after the final lease is safely released.
- Turning seconds OFF in one panel must not stop an upstream still required by another panel.
- No provider may be enabled solely because a credential is present.
- A free tier is bounded, not unlimited. Exceeding limits may reject operations or interrupt availability; the project must not silently switch to paid.

## Lane 2 — independent architecture options

Risk score is a comparative engineering assessment (1 = lower, 25 = higher), not a measured probability.

| Option | Pros | Cons | Risk / 25 | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| A. Existing FastAPI + Redis origin behind Cloudflare Worker | Preserves current backend and tested lease/ACK work; Worker remains a thin ingress proxy | Requires a reachable always-on origin, TLS, secrets, Redis topology and owner-host operations; hosting may not be permanently free | 18 | High | Only if an independently verified permanent-$0 origin and Redis topology are available |
| B. Cloudflare Worker proxy + externally hosted origin | Clear separation; Worker can enforce ingress policy and disconnect cancellation | Worker is not the backend origin; an external host still exists and may have quotas/billing; cannot solve missing origin by itself | 17 | Medium-high | If origin hosting is proven free for the actual workload and operationally controllable |
| C. Durable Objects as the main WebSocket hub | Native edge coordination and hibernation support for eligible inbound client sockets; can reduce separate server needs | Current repository has no DO namespace/binding; outbound market-data socket changes hibernation economics; per-request/message/duration quotas still apply; migration is substantial | 20 | Very high | Only after a measured design proves all inbound/outbound behavior fits Free quotas and a legal free data feed exists |

**Winner:** Option A as the least disruptive *target architecture*, but it is not currently deployable or certified zero-cost. Until its missing origin and data-provider prerequisites are satisfied, the correct operational mode is fail-closed and non-production. Do not replace it with Option C merely to make the architecture look serverless.

## Lane 3 — quantitative quota and cost model

### Workers Free

Cloudflare's current published Workers Free account limits include 100,000 requests/day, 10 ms CPU per invocation, 128 MB memory, 50 subrequests per invocation, and 6 simultaneous outgoing connections per request. These are hard bounded resources, not a promise of unlimited free operation.

If each client session requires one ticket request and one Worker WebSocket-upgrade request, a conservative daily request model is:

`R = 2 × N × (1440 / T)`

where:
- `N` = concurrently active clients,
- `T` = reconnect interval in minutes,
- `R` = daily Worker request count.

| Reconnect interval | Connections/client/day | Worker requests/client/day | Theoretical clients at 100k/day |
|---:|---:|---:|---:|
| 1 minute | 1,440 | 2,880 | 34 |
| 5 minutes | 288 | 576 | 173 |
| 10 minutes | 144 | 288 | 347 |
| 18 minutes | 80 | 160 | 625 |
| 30 minutes | 48 | 96 | 1,041 |

These are ceilings under the stated two-request assumption, before health checks, normal API traffic, ticket retries, reconnect storms, deployment drains, or any other Worker requests. Production design must reserve headroom; do not target 100% of the free quota. For example, a 70% operating ceiling gives 70,000 requests/day and reduces each theoretical client count to 70% of the table. The model must be recalculated if the ticket and upgrade routes do not both pass through this Worker.

Established WebSocket messages are not ordinary new HTTP requests to the Worker, but connections still need reconnect/recovery. Cloudflare documents runtime update drains of up to 20 minutes, after which unfinished requests and open connections are terminated. The client must support reconnect, authenticated re-ticketing, replay/snapshot recovery, and idempotent resubscription.

### Durable Objects

Cloudflare documents a Free allocation of 100,000 requests/day and 13,000 GB-seconds/day for SQLite-backed Durable Objects. The pricing page states that compute duration applies while an object is active or idle in memory but unable to hibernate. Incoming WebSocket messages have a special 20:1 compute-request accounting ratio; this does not remove the separate duration constraint. Therefore a long-lived outbound market-data socket must not be assumed to hibernate or remain costless. No DO resource is currently bound in the ingress manifest.

### Zero-cost guardrails

- Never deploy a Worker or create a Durable Object namespace just to test CI.
- Never change account plan, usage model, payment method, billing setting, or secret as part of this batch.
- Keep observability disabled unless a separate quota/cost review approves it.
- Keep origin unset until the actual origin exists and its hosting cost is evidenced.
- Keep market-data provider construction disabled until license/terms, data scope, redistribution rights, and permanent-$0 availability are evidenced.
- No temporary trial, introductory credit, or auto-renewing offer qualifies as permanent zero-cost.

## Lane 4 — adversarial audit and premortem

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Fallback |
|---|---|---|---|---|---|
| Start/stop overlap | `to_thread(start)` continues after coroutine cancellation | source reports started after stop began; stop/start overlap in deterministic test | leaked socket, duplicate upstream, inconsistent state | Track the start operation; serialize stop after start completion; test blocked-start cancellation and repeated stop | Keep provider disabled; do not accept lifecycle until test passes |
| Missing or unstable origin | No owner-controlled origin, DNS/TLS or backend process | Worker returns 503; origin handshake times out; TLS mismatch | all live chart clients | Require origin health/TLS/WSS acceptance before route activation; fail closed | Static/demo data only; no public live claim |
| Data rights/cost not established | Public endpoint access is confused with redistribution rights or permanent free entitlement | terms silent, rate limit changes, commercial use excluded | legal exposure, data interruption, unplanned charge | Provider approval checklist and pinned official terms; no credential-based auto-enable | Keep live provider disabled |
| Reconnect storm exceeds quotas | Many clients reconnect on the same timer or after runtime drain | request rate spike, repeated ticket issuance, 429/5xx | free quota exhausted; users lose live service | jittered exponential backoff, single-flight ticket renewal, per-client cap, quota headroom | degrade to snapshots/sample mode; disable seconds |
| Cross-panel lease leak or premature stop | Incorrect subscriber identity/keying or cancellation in lease release | subscriber count disagrees with active panel count | one chart stops another or idle upstream remains active | owner/key identity tests, cancellation and takeover tests, periodic reconciliation | stop new live acquisitions; retain last known snapshot |

### Red-team corrections

- A green CI run is evidence for the code paths it actually executes; it is not evidence of public origin reachability, legal data rights, production TLS, owner authentication, or physical Android lifecycle.
- A `workers.dev` URL being available in a manifest does not mean the application Worker is deployed.
- A public market-data WebSocket being reachable without authentication does not prove that redistribution, commercial display, or permanent zero-cost use is permitted.
- A Worker Free plan does not make an external origin, Redis, database, or market-data feed free.
- A local persisted seconds toggle does not prove that a seconds feed is selectable or active.
- A passing synthetic Worker/workerd proof is not a real external WSS handshake.

## Lane 5 — execution sequence and definition of done

1. **Lifecycle regression proof.** Add a deterministic fake source whose `start()` blocks on a threading event. Cancel `stop_live()` while start is blocked. Assert that `stop()` never overlaps `start()`, the source is stopped after startup exits, repeated stop is idempotent, and no source can become live after release. Run the focused provider suite and the full backend suite.
2. **Lifecycle implementation.** Only after the regression test is locally reproducible, introduce an explicit tracked start-operation/serialized teardown mechanism with bounded shutdown semantics. Verify cancellation, startup exception, timeout, repeated start/stop, and process shutdown. Do not silently swallow a stuck worker thread.
3. **Demand-coordinator integration.** Test two panels sharing one key, one panel switching seconds OFF while the other still needs the stream, last-panel release, cancellation during acquire/release, failed stop retry, and stale lease cleanup. Assert exactly one upstream start and one final stop.
4. **Ingress contract.** Keep `compatibility_date` at or beyond 2026-11-17; test `request.signal` abort forwarding in the pinned workerd runtime and retain the existing 10-second timeout/late-response tests. This remains a contract test until a real deployed Worker and origin are accepted.
5. **Origin acceptance.** Require a real HTTPS origin, valid TLS chain/hostname, WSS 101 upgrade, authentication/origin enforcement, bounded ticket body, disconnect cancellation, reconnect, replay, and snapshot recovery. Do not deploy a placeholder origin.
6. **Provider approval.** Require official terms and data-rights evidence, rate-limit analysis, permanent-$0 proof, and a real SDK compatibility test. The existing Databento wrapper's own header says its SDK API surface is unverified; no live source is accepted by this audit.
7. **Quota/load acceptance.** Measure ticket + upgrade requests, reconnect distribution, peak concurrency, CPU per invocation, subrequests, and retry storms against a conservative operating budget below the documented Free limits.
8. **Stage gate.** Reconcile all 40 Stage 1 criteria against their exact evidence. Only after 40/40 is accepted may Gate 10 be validated. Stage 2–6 remain locked until their prior gates and owner authorization. APK release remains Stage 6 only.

### Exact acceptance for the lifecycle race

- A blocking-start test must demonstrate the problematic interleaving before the patch.
- The corrected implementation must pass that test repeatedly and pass all existing provider lifecycle tests.
- Full backend suite and exact-head CI must complete successfully.
- No code change receives completion credit based on a test that was not run.

## Lane 6 — current evidence and project governance

### Exact-head CI

- Run: [CI #3199](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47474269166)
- Commit: `4dbb7197d29e01b6ef5743e3618de25ea805ba73`
- Terminal result: SUCCESS.
- Job: `Test and Build`; 42 substantive steps plus 6 post/cleanup steps, all terminal SUCCESS.
- Backend suite: 1,563 passed, 1 skipped, 7 warnings.
- The run covers repository checks including ingress proxy contract, synthetic Worker/workerd, Durable Object synthetic checks, frontend tests/build, isolated FastAPI WebSocket POC, Redis TLS fixture, backend tests, container build/smoke, Trivy report enforcement and dependency audit.
- The single broad-suite skip is the isolated Redis TLS integration invocation without its fixture environment; a dedicated Redis TLS fixture step ran separately in the same CI job.
- This run does not include a real public origin or production market-data feed.

### Stage and deadline

- Stage 1: **30/40 = 75% provisional**; unchanged by this audit.
- Gate 10: **0/10 formally closed**; locked.
- Stage 2–6: locked.
- Scanner Pair: frozen until WebSocket Production acceptance and Stage 1 gate; no implementation in this batch.
- Indicators: no indicator development in this batch.
- Final APK: Stage 6 only.
- 19 calendar days remain from 2026-12-05 to 2026-12-24. Completing all six stages by the target is high risk and cannot be guaranteed from the current external prerequisites.
- PR #19 remains OPEN / DRAFT / UNMERGED. No merge is performed or authorized here.

## Official references

- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Request API and `Request.signal`: https://developers.cloudflare.com/workers/runtime-apis/request/
- Cloudflare compatibility flags and `enable_request_signal`: https://developers.cloudflare.com/workers/configuration/compatibility-flags/
- Cloudflare WebSocket runtime: https://developers.cloudflare.com/workers/runtime-apis/websockets/
- Cloudflare WebSocket proxy support: https://developers.cloudflare.com/network/websockets/
- Cloudflare runtime update drain behavior (12 October 2026): https://developers.cloudflare.com/changelog/post/2026-10-12-longer-runtime-update-grace-period/
- Cloudflare Durable Objects WebSocket guidance: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- Cloudflare Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/

**Final disposition:** CI is green at the recorded exact head; source-level compatibility date is verified; production origin, real data source, and provider lifecycle race acceptance remain open. Preserve fail-closed operation and ZERO COST. No deployment or paid activation.
