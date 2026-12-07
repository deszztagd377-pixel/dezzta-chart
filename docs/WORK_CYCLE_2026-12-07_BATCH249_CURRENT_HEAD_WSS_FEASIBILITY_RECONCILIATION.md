# Batch 249 — Current-Head WSS Feasibility Reconciliation

**Date:** 7 December 2026  
**PR:** #20 — OPEN / DRAFT / unmerged  
**Branch head observed before this documentation commit:** `7881d3ea2a67e3f9fe0c93fdf7ea571c966bfd3e`  
**PR #18 head:** `16c41817a2af3a2602560ba394bc82a987973d8d`  
**Merge base:** `a4f108a192ed01784fb6716c66f8889639ce70ba`

## 1. Scope and non-regression

This batch rechecks the latest PR metadata, the current branch's switch/origin source contracts, the Cloudflare account's live Worker/DO inventory, and exact-head CI lookup. It does not repeat the earlier lifecycle/auth implementation audit.

No source-code change, deployment, Worker/DO mutation, billing mutation, plan change, Vercel deployment, merge/rebase, provider activation, Scanner Pair implementation, or APK release was performed.

## 2. Current branch graph and CI evidence

- PR #18 remains OPEN and unmerged; head is `16c41817a2af3a2602560ba394bc82a987973d8d`.
- PR #20 remains OPEN, DRAFT and unmerged; head is `7881d3ea2a67e3f9fe0c93fdf7ea571c966bfd3e`.
- Comparing PR #18 head to PR #20 head returns **diverged**, with PR #20 head 225 commits ahead and 21 commits behind PR #18 head; merge base is `a4f108a192ed01784fb6716c66f8889639ce70ba`.
- Exact-head workflow lookup for PR #20 SHA `7881d3ea2a67e3f9fe0c93fdf7ea571c966bfd3e` returned no push workflow runs. No PR-event run was established either. Therefore no exact-head CI success is claimed for this SHA.
- The earlier Batch 247 CI result for SHA `45ba6101acbbbfad63801388a3ca2a08d8bf2424` must not be carried forward as evidence for the newer head.

## 3. Current-head source-contract verification

The current branch's fetched source blobs were read directly:

| Source | Blob SHA | Verified property |
|---|---|---|
| `backend/app/config.py` | `a5d92700d03bddacb9c4db87482d9eb7f7812b02` | Seconds switch defaults `False`; allowlist defaults empty; constructor rejects inconsistent flag/list, duplicates and unsupported values |
| `backend/tests/test_config.py` | `0eb39ea49acf7e7bbf1ed7ba31be0e55aed3b2eb` | Tests cover default OFF, explicit opt-in/allowlist, unsupported/duplicate/mismatched configuration |
| `backend/app/main.py` | `596deaa0e129a6df454f34084ed8e434a8de8ff4` | Production requires shared Redis-backed server control; startup default is OFF in production; server control watchdog polls at 10 seconds |
| `cloudflare/production-ingress/worker.mjs` | `82690cda43715d7c08176d1be72c3ff389af9383` | Missing/invalid HTTPS `PRODUCTION_ORIGIN_URL` returns 503; ingress does not invent or discover an origin |

The two switches remain separate:
1. WebSocket Server Master controls whether the gateway/provider lifecycle is enabled.
2. Second-timeframe permission controls whether explicitly allowlisted second intervals may be requested.

**Source-contract result: GREEN, limited to current fetched source and test assertions.** This is not public production WSS acceptance, nor a claim that the latest head's tests have run.

## 4. Direct Cloudflare account read-only inventory

Account scripts endpoint returned exactly:
- `dezzta-chart-runner-relay` — `usage_model=standard`
- `dezzta-chart-wss-lifetime-probe` — `usage_model=standard`

Durable Object namespace endpoint returned **0 namespaces**. The production ingress script `dezzta-chart-production-ingress` is absent from the complete returned script list.

The two `standard` metadata values are not proof of a paid invoice. They remain a plan/configuration discrepancy requiring later authorized billing reconciliation; this batch did not query billing history or mutate any account setting.

**Production ingress result: BLOCKED.** No deployed production ingress Worker and no reachable configured HTTPS origin were evidenced. The current Wrangler file `cloudflare/production-ingress/wrangler.jsonc` has `workers_dev=true`, `preview_urls=false`, and no route, custom domain, DO binding, or migration.

## 5. Architecture and options

| Option | Pros | Cons | Risk (1–25) | Difficulty | Fit |
|---|---|---|---:|---|---|
| A. Deploy ingress Worker now | Small code delta | No production origin; would return 503 or fail to serve the live backend | 24 | Low-medium | Reject until origin is proven |
| B. Port the full FastAPI backend to Python Workers | Could reduce separate host count | WebSocket/ASGI, Firebase, Redis connectivity, provider SDK and persistent lifecycle are not proven together | 22 | Very high | Only after full isolated compatibility proof |
| C. Cloudflare-native gateway/DO with separately proven provider and persistence | Native edge architecture; can use DO hibernation for eligible inbound client sockets | No namespace currently exists; outbound provider socket prevents DO hibernation; provider and quota remain unresolved | 16 | High | Preferred technical investigation, not deployable yet |
| D. Keep live gateway OFF and retain non-live app operation | No additional runtime usage; preserves strict no-cost boundary | Live market data is not delivered | 5 | Low | Selected operating mode until prerequisites are evidenced |

**Selected strategy:** D for current operations; C for architecture investigation. No paid tier or unverified origin/provider is introduced.

## 6. Cost and quota calculation boundaries

- Current Cloudflare inventory: 2 Worker scripts, 0 DO namespaces, 0 production-ingress scripts.
- Workers Free documented ceiling: 100,000 requests/day and 10 ms CPU per invocation. These are finite product limits, not a guarantee of unlimited free service.
- DO Free documented limits include 100,000 requests/day and 13,000 GB-s/day. With a hypothetical continuously active 128 MB DO, duration consumption is (0.128 \\times 86,400 = 11,059.2) GB-s/day, approximately 85.1% of the daily duration allocation before any other DO activity. This is illustrative only; no DEZZTA production load measurement exists.
- No valid concurrency capacity can be derived without measured event rate, fan-out, CPU, active connection duration, provider message rate, and storage operations.
- No deployment is justified while the origin and provider are absent. This avoids speculative quota consumption.

## 7. Red-team premortem

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Ingress returns unavailable | No HTTPS origin configured | Origin absent; 503 contract | All live clients | Require reachable origin and WSS 101 before deployment | Keep gateway OFF |
| Synthetic stream mistaken for live data | Probe echo confused with provider frames | No provider event provenance/sequence | False live-market display | Require provider schema, timestamps and sequence evidence | Reject production acceptance |
| Free quota overrun | Unmeasured fan-out/DO duration | Requests, CPU, GB-s rise | Account-wide resource exhaustion/cost exposure | Bounded load model and telemetry before release | Disable live path |
| OFF does not converge across replicas | Desired state mistaken for observed state | Stale revision/provider still connected | Unwanted provider usage and live sockets | Per-replica observed revision and upstream-close acknowledgement | Fail closed; keep consumer admission closed |
| Branch integration damages source | PR branches diverged | 225 ahead / 21 behind, mergeable=false | Stage 1 source regression | Integrate via reviewed merge-base plan and exact-head test | Freeze branch; cherry-pick only isolated reviewed commits |

## 8. Ordered execution and Definition of Done

1. **Reconcile branch integration.** DoD: one explicit integration parent and reviewed conflict map; no blind merge. Test: compare merge base and run source-diff review.
2. **Prove origin feasibility.** DoD: public HTTPS origin resolves, TLS validates and supports WSS upgrade. Test: external HTTP health plus WebSocket 101 and controlled close.
3. **Prove a genuinely free compatible provider.** DoD: provider terms, contract coverage, authentication, rate limits and reconnect semantics documented. Test: real provider frames parsed in isolated fixture; no paid trial or production activation.
4. **Prove runtime and persistence together.** DoD: auth, shared state, fan-out, replay, backpressure, restart and OFF convergence work in the chosen runtime. Test: malformed frames, zero/max load, slow consumer, disconnect, timeout, stale revision and store outage.
5. **Prove quota headroom.** DoD: measured worst-case usage remains within the current free limits with explicit safety margin. Test: bounded soak and arithmetic review; no speculative production deployment.
6. **Production acceptance.** DoD: public WSS 101, genuine provider frames, multi-replica shutdown convergence, identity/revocation, Android device E2E, reconnect/soak and quota telemetry. Until all pass, production remains OFF.
7. **Only after WebSocket reaches 100%:** validate Gate 10. Stages 2–6 remain locked until the user authorizes stage progression; APK release remains Stage 6.

**Plan B trigger:** if no origin + provider + persistence combination can be shown to fit verified free allocations without paid subscription or paid trial, keep live WSS disabled and preserve the non-live application. Do not upgrade or substitute unrelated market data.

## 9. References

- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Cloudflare DO WebSocket hibernation: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- Cloudflare DO lifecycle: https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/

## 10. Acceptance status

- Current-head source switch separation: **GREEN — source-contract only**.
- Latest exact-head CI: **NOT ESTABLISHED**.
- Branch integration: **BLOCKED — diverged PR graph**.
- Cloudflare production ingress/origin: **BLOCKED — not deployed / no origin evidenced**.
- Genuine live provider: **BLOCKED — no permanently-free compatible source evidenced**.
- Public WSS and production lifecycle E2E: **NOT ACCEPTED**.
- Gate 10: **LOCKED**.
- Stages 2–6: **LOCKED**.
- Scanner Pair: **DEFERRED; no implementation started**.
- APK release: **NOT STARTED; Stage 6 only**.
- Zero-cost guardrails: no deployment, paid activation, resource mutation, billing mutation, provider activation or APK release in this batch.
