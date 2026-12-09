# Work Cycle — Production Market-Data Provider Zero-Cost Gap

**Date:** 9 December 2026  
**Branch:** `work/batch263-provider-stop-confirmation`  
**Inspected branch head:** `48e78fa1e8b1295da1268464e57a7c11002f017f`  
**Scope:** Stage 1 — WebSocket Production provider path, zero-cost boundary, Cloudflare deployment feasibility  
**Stage credit:** None. This is an acceptance-gap identification and execution design, not a completed production provider.

## Executive result

The current repository has a working provider-neutral `LiveSource` protocol at the `ProviderManager` boundary, but the actual application wiring is Databento-specific:

- `backend/app/main.py` imports `DatabentoLiveSource` and `DatabentoHistoricalSource`.
- When no injected test factory is supplied, the application creates those factories only when `config.provider_configured` is true.
- `backend/app/config.py` defines `provider_configured` as the presence of `DATABENTO_API_KEY`.
- Production settings explicitly reject a Databento key, live mode, or historical mode under the ZERO MONEY policy.
- The current production wiring contains no alternate real market-data source factory.

Therefore, under the current configuration, the production backend intentionally has no real market-data source to start. The WebSocket transport/control plane and the market-data provider plane are separate acceptance items. A successful WSS handshake cannot be counted as proof of live market data.

**Decision:** preserve the production Databento block. Do not remove the guard, add a paid provider, or label sample/demo data as live. The next code implementation must be a source adapter only after its official data-use terms, asset coverage, rate limits, and zero-cost conditions have been verified.

## Lane 1 — Scope, definitions and dependencies

### Control-plane components already present

- Cloudflare Worker ingress has a fixed HTTPS origin configuration, route/method/query allowlists, bounded control bodies, and WebSocket upgrade validation.
- WebSocket Server Master is a distinct owner-controlled global gateway switch.
- The second-timeframe preference is a separate UI control. The backend requires both an explicit enable flag and a non-empty allowlist; defaults remain OFF and empty.
- The provider owner claim and Redis lifecycle controls are separate from per-client WebSocket connection leases.
- Production activation remains OFF by default.

### Data-plane gap

A production live-data path requires all of the following, none of which may be inferred from a local fixture:

1. An approved source for the exact asset class and instruments.
2. Explicitly documented real-time data rights for the intended display/use model.
3. A production adapter that converts provider-native events into the existing normalized ingest contract.
4. Reconnect, heartbeat, snapshot/delta, sequence-gap and stale-data handling.
5. A reachable production origin and public TLS/WSS path.
6. Verified cost and quota boundaries for both provider and hosting.

The existing `LiveSource` protocol is a useful seam, but it is not itself a data source. The isolated FastAPI/ASGI proof and local workerd proxy fixture remain test-only.

### Zero/max boundary checks

- **Zero clients:** no provider session should start merely because the backend process starts; Server Master remains OFF by default.
- **Maximum configured clients:** the current repository cap is 10 global connections and 1 per account. This is a cap, not a production load-test result.
- **Malformed source event:** reject invalid schema, symbol, timestamp, sequence, or non-finite numeric values before ingestion.
- **Timeout:** fail closed on source connect/stop/owner-state uncertainty; never start a successor while prior stop is unconfirmed.
- **State race:** Server Master OFF must win over stale ON snapshots and provider-start requests.
- **Seconds timeframe:** default OFF with an empty backend allowlist. Do not equate this preference with Server Master.

## Lane 2 — Research, architecture and option comparison

### Verified external constraints

- Cloudflare Workers Free publishes a 100,000 requests/day allowance and a 10 ms CPU limit per invocation. WebSocket handshakes count as Worker requests; established WebSocket messages routed through a standard Worker do not each become a new Worker request. See the official [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) and [Workers limits](https://developers.cloudflare.com/workers/platform/limits/).
- SQLite-backed Durable Objects have a published Free allocation, but the repository's production ingress has no Durable Object binding and the proposed owner coordinator remains design-only. See [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) and [SQLite storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).
- CME Group's official Data Services Portal describes real-time, delayed and end-of-day data access in conjunction with licensing, reporting and billing workflows. This does not establish that the repository's current futures-oriented instrument roots can receive a free real-time feed. See [CME Data Services Portal — Getting Started](https://www.cmegroup.com/tools-information/webhelp/data-services-portal/Content/GettingStarted.html) and [Portal overview](https://www.cmegroup.com/tools-information/webhelp/data-services-portal/Content/Home.html).

### Architecture options

Risk scores are qualitative engineering assessments from 1 (lower) to 25 (higher), not measured probabilities.

| Option | Pros | Cons | Risk | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| A. Keep current Databento-only adapter blocked in production | Preserves ZERO COST guard; no new provider dependency; no surprise provider activation | No real production market-data frames; cannot satisfy live-feed acceptance | 8/25 | Low | Safe holding state while a lawful zero-cost source is not verified |
| B. Add a provider-neutral adapter for a source with documented free use rights | Preserves existing ingest pipeline; can support real frames without changing the transport contract | Source must match asset universe; public access does not automatically grant redistribution/display rights; source-specific reconnect and order-book semantics need implementation | 12/25 | Medium–High | Best path only after official terms confirm exact intended use and cost |
| C. Replatform the backend control/data plane onto Cloudflare Workers + SQLite Durable Objects | Removes dependency on a separately hosted FastAPI origin if all required functionality is ported; one globally named DO can serialize ownership | Major rewrite; Python dependency/storage parity is unproven; Worker CPU/request and DO limits constrain workload; still needs a permitted market-data source | 18/25 | Very High | Only if a public source and full Worker/DO compatibility tests are both proven |
| D. Use a paid managed backend or paid market-data service | Operationally simpler and broader data coverage | Violates the project's permanent ZERO COST constraint | 25/25 | Medium | Rejected |

**Selected strategy:** Option B, conditional on verified data rights and zero recurring cost. Keep Option A as the fail-closed state until B passes. Do not begin Option C as a deadline-driven rewrite; it has the highest integration surface and does not solve the missing data-source rights by itself. Option D is prohibited.

## Lane 3 — Quantitative quota and cost model

These are planning scenarios, not observed production usage.

### Cloudflare Worker request scenarios

For 10 clients reconnecting at a fixed interval:

| Reconnect interval | Handshakes/day | With 5,760 owner-heartbeat requests/day routed through Worker |
|---:|---:|---:|
| 60 s | 14,400 | 20,160 |
| 15 s | 57,600 | 63,360 |
| 10 s | 86,400 | 92,160 |
| 5 s | 172,800 | 178,560 |

The 15-second owner-heartbeat figure comes from the current source helper's 15-second cap: 86,400 ÷ 15 = 5,760 revalidations/day. This is a future DO/Worker budget model only; the production coordinator is not currently integrated with a DO.

At the 10-second scenario, 92.16% of a 100,000-request/day Worker Free allowance is modelled before health checks, owner API calls, retries, other routes, or unrelated Workers in the account. That leaves only 7,840 requests/day of theoretical headroom. At 5 seconds, the model exceeds the published allowance.

**Operational guard:** exponential reconnect backoff with jitter; no per-tick Worker/DO calls; seconds timeframe OFF by default; bounded retry budgets; fail closed on quota exhaustion. Never auto-upgrade or activate Workers Paid.

### Durable Object model

If each 15-second provider-owner heartbeat becomes one DO request, the model is 5,760 requests/day, or 5.76% of the published 100,000 DO requests/day Free allocation before acquire/release/status/retry traffic. This is not deployed usage and does not prove account plan eligibility.

### Zero-cost boundary

- No deployment or account resource mutation was performed during this audit.
- Workers Paid remains prohibited.
- No paid provider is authorized.
- Account-wide billing remains UNVERIFIED; source inspection cannot prove an account-level $0 balance.
- A Free allowance is a finite quota, not a promise of uninterrupted service. The design must stop/fail closed when the free limit is reached rather than silently creating paid usage.

## Lane 4 — Adversarial review and five-mode premortem

| Failure mode | Root cause | Early warning signal | Blast radius | Hard prevention | Fallback |
|---|---|---|---|---|---|
| WSS connects but sends no real market data | Transport is mistaken for provider integration; no production source factory | No provider-native event IDs/timestamps; provider state stays disconnected | Chart falsely appears live or remains empty | Separate transport acceptance from data-plane acceptance; source-native event proof required | Keep UI explicitly DEMO and Server Master OFF |
| Source is public but its terms do not permit the intended app display | Public endpoint is mistaken for an unrestricted redistribution license | Terms contain personal-use, redistribution, end-user or fee restrictions | Legal/contractual exposure and forced shutdown | Written terms review for the exact app audience and display mode before adapter activation | Reject source; retain no-live-feed state |
| Source does not match the current instrument universe | Existing futures-oriented roots are assumed to be covered by a different asset-class feed | Symbol mapping gaps, no official instrument definitions, mismatched trading hours | Incorrect charts, scanner metrics and order-book labels | Require instrument-by-instrument coverage and canonical symbology tests | Limit the adapter to explicitly supported instruments; never fabricate mappings |
| Free quota is exhausted by reconnect churn or excessive seconds streams | No shared budget across handshake, heartbeat, API and retry traffic | Daily request estimate approaches 70–80% before normal overhead | New connections or coordinator operations are rejected | Central quota budget, reconnect backoff, seconds timeframe OFF, no per-tick control-plane calls | Disable new sessions and keep the provider OFF until quota reset |
| Backend origin or provider stop cannot be confirmed | No verified public origin; process/Redis/DO uncertainty | No external TLS/101 evidence; stop ACK timeout; stale owner record | No availability or unsafe overlapping provider sessions | Public endpoint and stop-confirmation tests before acceptance; persistent owner state; no TTL takeover | Keep Server Master OFF; require independent stop confirmation before owner recovery |

### Red-team findings

1. A passing local workerd handshake is not a public WSS handshake.
2. A public feed endpoint is not proof of permission to redistribute data to app users.
3. A zero-price API call is not proof of zero hosting, egress, quota, licensing or legal cost.
4. A synthetic order book cannot support production liquidity/footprint claims.
5. A Cloudflare Free quota model cannot be treated as measured account headroom.
6. The current production Databento guard must not be weakened to make the app show a connected state.
7. The SettingsPanel seconds preference is a user preference only; the backend switch and allowlist remain authoritative.
8. A provider heartbeat must not be sent once per market tick; it is an ownership control-plane operation.

No code change is authorized by this audit because no replacement source has yet passed the required asset coverage and data-rights checks. Guessing a source would create a false production implementation.

## Lane 5 — Ordered execution and Definition of Done

| Step | Execution | Definition of Done | Verification |
|---:|---|---|---|
| 1 | Freeze the exact instrument/asset universe and provider rights requirement | Every supported instrument maps to an official source and documented permitted use | Official terms and instrument catalogue reviewed; no inferred permissions |
| 2 | Implement the provider-neutral adapter behind the existing `LiveSource` boundary | No provider-specific code leaks into the WebSocket transport; no credentials in APK/client bundle | Adapter contract tests, malformed-event tests, source disconnect/reconnect tests |
| 3 | Validate normalized event integrity | Every accepted event has a valid source timestamp, symbol identity, sequence/order semantics and finite values | Replay fixture, sequence-gap test, duplicate/out-of-order test, stale-feed test |
| 4 | Complete provider-owner coordination | One owner only; no automatic takeover after uncertain shutdown; all state transitions token/generation checked | Concurrent acquire, wrong-token release, stop-unconfirmed, restart and failover tests |
| 5 | Complete Cloudflare public ingress path | Public hostname, valid TLS, external HTTP 101, bidirectional frames, close propagation and bounded reconnect are proven | External probe from outside Cloudflare account; record exact endpoint and test timestamps |
| 6 | Measure quota under 1, 2 and 10 clients | Observed usage remains below a conservative daily budget with at least 30% headroom | Measured request/DO counts plus reconnect and heartbeat totals |
| 7 | Run Android lifecycle acceptance | Background/foreground, network switch, process recreation, logout and Server Master OFF all preserve safe state | Device test record; no claim based only on desktop browser |
| 8 | Reconcile Stage 1 and Gate 10 | Every gate criterion has an owner, evidence artifact and exact acceptance result | Stage checklist and Gate 10 evidence review; no CI-only credit |

### Exact Plan B trigger

Switch from Option B to the fail-closed holding state (Option A) if **any** of the following is true before implementation begins:

- official provider terms do not explicitly permit the intended display/use model;
- any mandatory fee, paid tier, trial conversion, or paid quota is required;
- the source does not cover the approved instrument universe;
- order-book depth, trades, timestamps or sequence semantics are insufficient for the app's stated metrics;
- projected Worker/DO usage leaves less than 30% daily headroom;
- provider shutdown or ownership cannot be proven.

Plan B means: keep live provider and production WebSocket OFF, retain the explicit DEMO label, and do not mark Production WSS or Gate 10 accepted. It does not mean silently substituting synthetic data for a real feed.

## Current acceptance state

- WebSocket Server Master and second-timeframe controls: **GREEN — distinct controls; preserve existing implementation**.
- Backend second-timeframe defaults and allowlist: **GREEN — OFF/empty by default**.
- Cloudflare ingress local contract and local workerd tests: **GREEN — local fixture scope only**.
- Real production market-data source: **YELLOW — no approved zero-cost source wired**.
- Public origin, TLS and external HTTP 101: **YELLOW — not accepted**.
- Provider-owner failover fencing: **YELLOW — design candidate, not integrated**.
- Android lifecycle E2E and multi-client soak: **YELLOW — not accepted**.
- Account-wide $0 proof: **UNVERIFIED**.

Stage 1 remains **30/40 provisional (75%)**; Gate 10 remains **0/10 LOCKED**. This audit awards no stage point. Production WSS remains OFF; second-based timeframes remain OFF; no APK release is authorized before Stage 6.

**Deadline target:** 24 December 2026. Fifteen calendar days remain as of 9 December. This is a target, not a guaranteed result.
