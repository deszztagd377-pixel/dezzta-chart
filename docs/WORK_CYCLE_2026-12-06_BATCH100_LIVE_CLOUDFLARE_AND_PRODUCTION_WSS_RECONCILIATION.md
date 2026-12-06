# DEZZTA CHART — Batch 100: Live Cloudflare Inventory & Production WebSocket Reconciliation

**Audit date:** 6 December 2026 (Asia/Jakarta)  
**Target:** 24 December 2026 — 18 calendar days remain  
**Active branch:** `phase-2/market-data-foundation`  
**Branch HEAD verified:** `106082a92b1876125ccdf24065b751c000f1de8a`  
**Policy:** ZERO COST. No paid-plan activation, no resource mutation, no deployment, no Vercel deployment, no scheduled automation, no main-branch modification.  
**Scope:** read-only repository, exact-head CI, live Cloudflare Worker inventory/code/deployment/schedule reads, production-path review. This batch changes documentation only.

## 1. Executive result

- The active branch HEAD is `106082a92b1876125ccdf24065b751c000f1de8a`, created 28 November 2026. Its message is `chore: remove unauthorized scheduled workflow triggers`.
- Four required workflows are terminal SUCCESS on that exact HEAD: Automated Tests, CodeQL, Full Git History Secret Audit, and OCI ARM64 readiness.
- Automated Tests run #46124857834 completed all 71 workflow steps successfully. Evidence in the job log includes 38/38 synthetic Worker Node tests, 27/27 Durable Object workerd tests, 339/339 frontend tests, and 1,437 backend tests passed, 1 skipped, 6 warnings. The dedicated Redis TLS fixture, container build/smoke test, dependency audits, source/bundle secret scans and synthetic SQLite benchmarks also completed.
- These tests prove repository code paths and isolated fixtures. They do not prove public production WSS, a live market-data provider, the actual Firebase project, Android device lifecycle, or production deployment topology.
- Live Cloudflare inventory returned two Worker scripts: `dezzta-chart-wss-lifetime-probe` and `dezzta-chart-runner-relay`. No resources were created or changed.
- The WSS lifetime probe is a real deployed Cloudflare WebSocket endpoint, but its own code explicitly labels itself synthetic-only and only implements ping/pong. It is not a market-data feed, not the production FastAPI gateway, and not the repository's synthetic Durable Object proof.
- The runner relay source is in standby mode. Both Worker schedule endpoints returned empty schedule arrays. Its protected `/trigger` handler can dispatch a GitHub Preflight workflow if valid secrets are configured; the relay is not a market-data server.
- The application UI has no independent WebSocket Server ON/OFF control. The chart automatically acquires a WebSocket supervisor when a canonical contract is selected, the user is authenticated, and the page is online/visible. The settings panel currently exposes only grid visibility and authentication.
- The repository's synthetic Durable Object proof has ACK/lease/receipt implementation and tests. The production FastAPI WebSocket ACK/receipt path remains incomplete; production capability advertisement is intentionally not enabled.
- Stage 1 remains 30/40 = 75% provisional. Gate 10 remains 0/10 formally closed. No Stage 2 transition is authorized.

## 2. Exact evidence

### 2.1 Branch and CI

Branch HEAD: `106082a92b1876125ccdf24065b751c000f1de8a`.

Exact-head workflow runs:
- Automated Tests: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46124857834
- CodeQL: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46124857838
- Full Git History Secret Audit: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46124857857
- OCI ARM64 Readiness: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46124857822

Automated Tests job: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46124857834/job/140917110280

Purpose-specific results from its logs:
- Synthetic Worker Node suite: 38 passed, 0 failed.
- Pinned workerd / Durable Object runtime suite: 27 passed, 0 failed.
- Frontend Vitest: 35 files, 339 tests passed.
- Backend pytest: 1,437 passed, 1 skipped, 6 warnings.
- Dedicated Redis TLS CA/hostname fixture: passed.
- Backend container build, persistent-volume smoke test and container scan: passed.
- Frontend production build and pre-/post-bundle secret scans: passed.
- Workflow job: 71/71 listed steps completed successfully.

CI is GREEN for the tested source and synthetic protocol scope. Production WSS acceptance is not green by implication.

### 2.2 Live Cloudflare inventory (read-only)

The connected account's Worker Scripts API returned:
1. `dezzta-chart-wss-lifetime-probe`
   - Two versions and two deployments; latest deployment 30 November 2026.
   - Worker subdomain enabled; previews disabled.
   - Schedule endpoint: empty.
   - Source serves a 270-second browser probe, a health endpoint, and a WebSocket ping/pong endpoint. All payloads are marked `synthetic-only`.
   - No market-data provider, Firebase identity, OHLCV series, order book, or production Durable Object market-data pipeline is implemented in this probe.
2. `dezzta-chart-runner-relay`
   - Four versions and four deployments; latest deployment 26 November 2026.
   - Schedule endpoint: empty.
   - Health endpoint reports `standby`.
   - Protected `/trigger` can dispatch the separate runner repository's Preflight workflow when required secrets exist. No recurring schedule was found.

Both script-list records exposed `usage_model: standard`. **Do not treat that field alone as proof that the account has a paid subscription or that a charge has occurred.** Cloudflare documentation distinguishes Free vs Paid plan from usage-model metadata; Wrangler's legacy `usage_model` configuration field no longer has an effect after Standard Pricing rollout. Account subscription/invoice state was not inspected in this batch and is deliberately not represented as verified. No billing setting was changed.

Official references:
- Workers pricing and Free/Paid distinction: https://developers.cloudflare.com/workers/platform/pricing/
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Deprecated Wrangler `usage_model` configuration field: https://developers.cloudflare.com/workers/wrangler/deprecations/
- Workers spending limits: https://developers.cloudflare.com/workers/platform/spend-management/

### 2.3 Source and runtime boundary

Frontend:
- `src/App.tsx` has no WebSocket server toggle and no seconds-timeframe enable/disable setting.
- `src/components/CandlestickChart.tsx` acquires the shared series supervisor after chart readiness, canonical instrument validation, Firebase authentication, and visible/online lifecycle checks.
- `src/services/ohlcvSeriesSupervisorRegistry.ts` shares one supervisor per canonical series and reference-counts panel owners.
- `src/services/ohlcvStreamSupervisor.ts` handles ticket acquisition, reconnect, token renewal, cursor recovery and state publication.
- `src/components/SettingsPanel.tsx` currently controls grid visibility only; it does not expose either requested independent data control.

Backend:
- FastAPI has production identity, ticket, Origin, entitlement and stream lifecycle controls as documented by the prior source audit.
- The current production handler does not advertise `consumerAckProtocolVersion: 1`, does not accept/validate production `market_data.ack`, and does not commit a durable consumer receipt.
- The client gates ACK emission on the server's capability advertisement, so production ACK remains disabled. This is fail-closed behavior, not completed ACK integration.
- The authoritative SQLite outbox has a bounded global retention policy. Production ACK must map per-subscription delivered sequence/digest to the persisted global cursor and make retention pruning aware of durable consumer receipts/leases before ACK-based compaction can be enabled.
- Databento wrappers are explicitly documented as not executed against the real SDK; Databento is trial-credit/paid-live and is not an eligible recurring zero-cost baseline.
- The stock FastAPI container entrypoint does not automatically compose the separate source-publisher and gateway-replica runtime factories. The deployment topology and verified public WSS endpoint are therefore still open acceptance work.

Cloudflare proof:
- `cloudflare/wrangler.jsonc` names `dezzta-chart-synthetic-proof`, sets `PROOF_MODE=synthetic-only`, disables `workers_dev` and preview URLs, and defaults Origin allowlist to localhost.
- The Worker proof includes Origin checks, hashed one-time proof tickets, synthetic snapshots and Durable Object lifecycle. Origin validation is defense-in-depth, not authentication; Firebase identity/ticket authorization is still required.
- The repository proof Worker is not the same as the deployed lifetime probe and neither is a live market-data production service.

## 3. Five engineering lanes and six required work types

### Lane 1 — Scope, variables and edge boundaries
- Transport server switch: independent from timeframe policy; OFF must stop/release all active series leases and prevent new supervisor acquisition.
- Seconds-timeframe switch: independent from transport switch; OFF must prevent selection/request of second-based intervals while leaving ordinary timeframes and the server switch unaffected.
- Canonical series identity, Firebase identity, ticket TTL, Origin, entitlement, WebSocket owner lease, sequence, generation, digest, global outbox cursor, durable receipt, provider state and client lifecycle are distinct variables.
- Required boundary cases: zero active series, maximum active series, invalid canonical identity, expired/replayed ticket, invalid/missing Origin, stale Firebase identity, duplicate ACK, ACK ahead of delivered cursor, wrong generation/digest, cursor regression, reconnect/resnapshot, hidden/offline app, simultaneous ON/OFF and series selection changes.

### Lane 2 — Architecture options

| Option | Pros | Cons | Risk 1–25 | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| A. Keep FastAPI + Redis/SQLite as production data plane; Cloudflare Workers/DO as edge WSS coordinator after port/bridge contract | Preserves most existing backend logic; explicit source/gateway split; existing Cloudflare proof informs DO protocol | Requires real origin host/tunnel or a compatible Worker gateway; two runtimes increase operations | 15 | High | A genuinely always-on, zero-cost owner-operated origin exists and its security/capacity is proven |
| B. Port production identity/ticket/entitlement/stream/receipt stack to Workers + SQLite Durable Objects | Native Cloudflare WSS/DO path; fewer external moving parts; hibernation can reduce idle duration | Significant port; Firebase verification, provider access, quotas, data licensing and DB semantics need full revalidation | 18 | Very high | Every required feature fits Workers Free quotas and no paid product/host is needed |
| C. Deploy FastAPI to a free external host and tunnel through Cloudflare | Minimal Python changes | Free hosts may sleep, suspend or impose trial/usage limits; availability and persistent storage are not guaranteed; hidden cost/host lifecycle risk | 22 | Medium-high | Only if official permanent free terms, always-on behavior, persistent storage and no billing exposure are verified |

**Winning strategy:** do not deploy any route yet. First close the production protocol and toggle contracts in source/tests; then choose Route A only if a genuinely existing always-on origin is proven at zero recurring cost. Otherwise, evaluate Route B as a separate migration with strict Free-quota simulation. Route C is rejected as the default because free-host lifecycle/persistence is not a dependable production assumption.

### Lane 3 — Premortem (top five failure modes)

| Failure mode | Root cause | Early signal | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Idle/background socket churn | App lifecycle, timer suspension, reconnect races | Reconnect loops, duplicate series leases | Excess requests, stale charts, quota exhaustion | One owner per series, bounded backoff, visibility/offline pause, idempotent release | Keep stream OFF; restore from validated snapshot on demand |
| ACK causes premature retention | Per-series ACK sequence confused with global outbox cursor | Retention floor advances beyond a live consumer | Permanent replay gaps for clients | Durable generation+global cursor+digest receipt; transactionally lease-aware pruning | Disable ACK/compaction; resnapshot from authoritative snapshot |
| Wrong Origin or ticket policy | Frontend host mismatch or ticket replay/expiry | 403/4401, failed handshake | No live data or unauthorized access | Exact allowlist, one-time short-lived ticket, Firebase verification, entitlement recheck | Fail closed; show unavailable state, no synthetic substitution |
| Provider/host not sustainable at $0 | Trial credit, paid entitlement, sleeping host or unsupported runtime | provider disconnected, quota exhaustion, host suspension | Entire production data path unavailable | Approved recurring-free source + lawful rights + always-on host + quota budget | Label source unavailable; no paid fallback |
| Seconds timeframe overwhelms quota | Second-series subscription left always-on or multiplied across pairs | High active-series count and reconnect/request rate | Daily quota depletion | Separate seconds toggle default OFF; server switch default OFF; cap active series; no automatic all-pair seconds subscriptions | Force seconds OFF and retain minute+ timeframes |

### Lane 4 — Red-team corrections

- A 270-second probe only proves a single synthetic connection can remain open for that test duration. It does not prove market-data freshness, provider continuity, Android background behavior, replay, auth or production scale.
- Passing synthetic ACK tests cannot close production FastAPI ACK/receipt integration.
- `usage_model=standard` is not sufficient evidence of a paid subscription or an invoice; account plan/billing requires a separate read of account-level subscription/invoice state.
- An empty Cron schedule is evidence that no Worker schedule is configured on the two inspected scripts; it does not prove an external scheduler/account cannot exist.
- A successful Vercel deployment status does not prove WebSocket hosting support. No deployment is authorized for testing.
- A public endpoint returning 101 is not enough: it must prove TLS, auth, provider connection, real market data, snapshot/replay, reconnect, Android lifecycle, and controlled quota behavior.
- Do not claim the project is “anti-attack” in an absolute sense. Use explicit rate limits, authentication, authorization, schema limits, abuse controls, observability and incident recovery.

### Lane 5 — Ordered execution and definition of done

1. **Independent transport and timeframe controls**
   - Done: WebSocket Server OFF stops all series leases and blocks new connections; ON starts only when the server endpoint is approved. Seconds OFF rejects/omits second intervals without disabling other intervals. Defaults are OFF for both.
   - Verify: unit tests for all four toggle combinations, persistence/reload, simultaneous toggle/selection race, background/offline, maximum series and cleanup. No network call when transport OFF.

2. **Production ACK/receipt contract**
   - Done: server capability advertisement, connection-bound owner identity, generation, delivered sequence, digest, idempotent ACK, monotonicity and stable rejection codes implemented on FastAPI and client.
   - Verify: ACK-before-delivery, ACK-ahead, duplicate ACK, wrong generation, wrong digest, regression, stale session, revoked Firebase identity, reconnect, resnapshot, concurrent ACK/compaction and rollback.

3. **Global-cursor retention safety**
   - Done: receipt maps the exact delivered event to persisted global outbox cursor; compaction cannot pass any active required consumer's durable receipt/lease; slow consumers have bounded resnapshot policy.
   - Verify: multi-consumer, interleaved series, global cursor gaps, expired lease, DO/process restart, SQLite rollback, outbox at zero/max and concurrent publish/ACK/compact.

4. **Production runtime composition**
   - Done: source-publisher and gateway-replica roles are explicitly configured and mutually exclusive; signed snapshot install, owner key custody, Redis TLS/ACL, lease and restart recovery are wired.
   - Verify: source-to-gateway integration, invalid signature, wrong source ID, key rotation, Redis restart, persistent-volume restart, lease takeover and no destructive retention permission.

5. **Cloudflare/host deployment decision**
   - Done: one route selected with actual free-plan account evidence, provider rights, always-on host evidence, quota budgets, DNS/TLS/WSS and rollback.
   - Verify: exact production endpoint test and account-level zero-cost readback. No Workers Paid, no paid containers, no trial-only provider, no Vercel test deployment.

6. **Gate 10 evidence and Stage 1 closure**
   - Done: all remaining acceptance criteria 8, 20, 25, 30, 31, 34, 35, 36, 38, 39 have owner-host/production evidence and are independently reviewed; Stage 1 is 40/40 formally accepted.
   - Verify: evidence checklist, artifact hashes, exact-head CI and owner-controlled recovery/device drills. Only after acceptance and explicit approval may Stage 2 start.

## 4. Cost and quota guardrails

- Workers Free currently documents 100,000 requests/day and 10 ms CPU per invocation. Durable Objects have separate quotas and accounting; do not treat the Workers request allowance as the entire DO budget.
- Cloudflare Free over-limit behavior is generally rejection/failure of further operations for the limited product rather than an automatic upgrade to Paid; this is still an availability risk.
- A Worker WebSocket connection establishment counts as a request; individual WebSocket messages routed through a Worker do not count as additional requests under the current Workers pricing documentation. Durable Object request/duration/SQL usage has its own billing model.
- No quantitative production budget is accepted yet because provider pair count, active concurrent series, heartbeat cadence, DO RPC rate, SQL writes, snapshot/replay frequency and target concurrency are not yet measured from production.
- Seconds timeframe must remain opt-in and OFF by default. Do not subscribe all pairs at 1-second intervals.
- No deployment or live traffic load test is justified before a budget can be calculated from a bounded concurrency model.

## 5. Current status roll-up

| Area | Status | Evidence / exit condition |
|---|---|---|
| Branch exact-head CI | GREEN | Four required workflows SUCCESS on 106082a |
| Frontend test/build | GREEN | 339 tests + production build on exact HEAD |
| Backend tests | GREEN | 1,437 passed, 1 skipped, 6 warnings |
| Synthetic Worker Node tests | GREEN | 38/38 |
| Synthetic Durable Object runtime | GREEN | 27/27 |
| Cloudflare inventory | GREEN | Two scripts read; no Cron schedules; no resource mutation |
| WSS lifetime probe | GREEN — probe only | Deployed synthetic ping/pong; not production market data |
| Runner relay | GREEN — standby only | Health reports standby; schedule empty |
| Frontend WebSocket lifecycle foundation | GREEN — source/test scope | Supervisor, ticket, reconnect, series ownership and lifecycle exist |
| WebSocket Server ON/OFF UI | YELLOW | Not implemented in App/SettingsPanel |
| Seconds timeframe ON/OFF | YELLOW | Not implemented as an independent preference |
| Production FastAPI ACK/receipt | YELLOW | Capability advertisement and durable receipt handler absent |
| Global-cursor retention protection | YELLOW | Must bind production receipts/leases to global outbox retention |
| Production source/gateway composition | YELLOW | Runtime factories are opt-in; default container entrypoint does not compose both roles |
| Public production WSS + live provider | YELLOW | No verified deployed production endpoint or live zero-cost feed |
| Android foreground/background/network E2E | YELLOW | No owner-device evidence yet |
| Account-level billing state | YELLOW / not audited in this batch | No billing/subscription mutation; `usage_model` field alone is insufficient |
| Stage 1 | YELLOW | 30/40 = 75% provisional |
| Gate 10 | YELLOW | 0/10 formally closed |
| Stage 2–6 | GATED / NOT STARTED | No stage advancement; final APK remains Stage 6 only |

## 6. Change log and safety

- Documentation file only; no application source, package, CI workflow, Cloudflare Worker, Durable Object namespace, route, secret, DNS record, Vercel project or billing setting changed.
- No deployment, manual load test, scheduled automation or resource creation performed.
- No alert feature added.
- Scanner remains deferred until WebSocket Production is complete; any later scanner remains educational and must explain data provenance and limitations.
- The 10-minute recurring automation remains cancelled.
- Do not rerun already-passing exact-head CI unless source/test code changes or a required evidence gap demands a new run.

**Batch 100 result:** the checkpoint is reconciled against current branch CI and live Cloudflare resources. The production WebSocket is not accepted as 100%; the next source implementation priority is the independent OFF-by-default controls, followed by production ACK/receipt and retention safety.
