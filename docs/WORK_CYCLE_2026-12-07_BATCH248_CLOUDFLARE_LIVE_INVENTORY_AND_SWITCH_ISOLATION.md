# Batch 248 — Cloudflare Live Resource Inventory and WebSocket Switch Isolation

**Date:** 7 December 2026  
**Branch:** `work/batch182-websocket-server-master-switch`  
**PR:** #20 — OPEN / DRAFT / unmerged  
**Source code audited:** `45ba6101acbbbfad63801388a3ca2a08d8bf2424`  
**Documentation parent:** `3b0260e75fb187b6a132c7a99ba918475a3adf84`

## 1. Scope and non-regression boundary

This batch performs a fresh, read-only Cloudflare resource inventory and a source audit of the two independent WebSocket switches. It does not repeat the Batch 247 owner-auth and lifecycle review.

No Worker deployment, resource creation/deletion, route change, plan change, billing mutation, provider activation, Vercel deployment, merge/rebase, Scanner Pair implementation, or APK release was performed.

## 2. Direct Cloudflare account inventory — 7 December 2026

The connected Cloudflare account inventory returned one account. The read-only Worker Scripts endpoint returned exactly two scripts:

| Worker | Deployed script metadata | Routes | Subdomain |
|---|---|---|---|
| `dezzta-chart-runner-relay` | Present; upload source; no deployment ID reported | None | Enabled; preview URLs disabled |
| `dezzta-chart-wss-lifetime-probe` | Present; upload source; no deployment ID reported | None | Disabled; preview URLs disabled |
| `dezzta-chart-production-ingress` | Not present in the complete returned script list | None | Not applicable |

The Durable Object namespace endpoint returned **0 namespaces**.

The WSS lifetime probe's subdomain is now directly confirmed disabled by Cloudflare's read-only settings endpoint. This is a resource-configuration finding, not proof that the Worker code was deleted or that no other internal invocation path exists.

The runner relay is not a production market-data ingress. Its bindings are `CRON_SECRET` and `GITHUB_TOKEN`; it has no route and is not a provider stream.

Both existing scripts return `usage_model: standard` from their metadata/settings and usage-model read endpoints. This field is not treated as proof of a paid subscription or invoice. It is, however, a material plan/configuration discrepancy because the owner's 5 December screenshot showed Workers Free as Active. Cloudflare's current pricing documentation says the Standard usage model is available to Workers Paid users. The screenshot is dated and the API field is current; the discrepancy remains unresolved. No billing endpoint was read and no account setting was changed.

## 3. Two-switch source audit

### WebSocket Server Master

- Production startup initializes the shared server control state with `default_enabled=false`.
- Production refuses to start without the Redis-backed shared control store.
- The server master is a global gateway control, not the per-client connection switch.
- The owner UI labels the returned state as **ON diminta / OFF diminta** and describes it as a requested state, not a proof that every replica/provider has converged.
- The process-local in-memory implementation is selected only when the production Redis-backed shared implementation is absent; production startup rejects that condition.

**Result: GREEN — source-contract scope.** The production default is OFF and the control is separate from second-based interval permission. This does not establish that a production gateway is deployed or that its shutdown has been observed across live replicas.

### Second-based timeframe permission

- `WEBSOCKET_LIVE_SECOND_TIMEFRAMES_ENABLED=false` by default.
- The second-timeframe allowlist is empty by default.
- Configuration rejects a mismatched enable/allowlist pair, duplicates and unsupported intervals.
- The server-side guard requires both the explicit switch and an exact supported allowlist entry.
- The existing tests cover default-off, explicit allowlist, environment opt-in and malformed/inconsistent settings.

**Result: GREEN — source/test scope.** It remains a distinct control and does not activate the market-data provider.

## 4. Five-lane engineering result

1. **Scope and dependencies:** The live ingress Worker is absent from the current account script inventory; the probe subdomain is disabled; no DO namespace exists. The application source still requires a real HTTPS origin for ingress forwarding.
2. **Research and architecture:** The existing FastAPI WebSocket implementation and the Cloudflare Worker ingress are separate runtimes. A Cloudflare Worker proxy cannot create a missing FastAPI origin. A DO-based edge design would require a namespace/binding and a separately validated upstream provider connection.
3. **Security and red team:** No live ingress endpoint exists in the returned script inventory. Do not treat the synthetic probe or runner relay as a production market-data path. Keep owner authentication and fail-closed origin validation in place.
4. **Cost and quota:** No new Cloudflare resources were created. The zero-namespace state currently avoids DO namespace usage, but it also means the proposed DO fan-out architecture is not deployed. Workers Free currently documents 100,000 requests/day and 10 ms CPU per invocation; DO Free has separate request and duration allocations. These limits are finite, not a permanent unlimited-free guarantee.
5. **Operations:** No public WSS handshake, live provider frame, cross-replica shutdown acknowledgement, real Firebase revocation test, or Android physical-device E2E was performed. These remain production acceptance requirements.

## 5. Options and decision

| Option | Pros | Cons | Risk (1–25) | Difficulty | Fit |
|---|---|---|---:|---|---|
| A. Deploy existing Worker ingress as-is | Small change surface | No reachable HTTPS origin; cannot deliver a live feed | 24 | Medium | Only after a real origin is available |
| B. Port the whole FastAPI runtime to Python Workers | Potentially fewer separately hosted components | WebSocket ASGI, Redis TCP, Firebase SDK and provider compatibility are not proven together | 22 | Very high | Only after a complete isolated runtime proof |
| C. Cloudflare-native Worker/DO edge with separately proven auth, provider and storage adapters | Native edge WebSocket server path; DO hibernation can reduce idle server-side connection duration | No DO namespace exists; outbound provider sockets prevent hibernation; quota and provider rights remain unproven | 16 | High | Preferred architecture investigation, not deployment authorization |
| D. Keep live gateway OFF and retain non-live app behavior | No new resource cost; preserves safety boundary | Does not deliver live production market data yet | 5 | Low | Selected until all live prerequisites are evidenced |

**Selected operating decision:** Option D now. Option C remains the preferred technical investigation path, but no deployment or activation is authorized by this audit.

## 6. Quantitative cost and quota boundaries

- Current observed DO namespace count: **0**; current live ingress Worker count: **0**.
- Current observed Worker script count: **2**; only the lifetime probe's subdomain is confirmed disabled. The runner relay subdomain remains enabled, but it is not a market-data endpoint.
- Workers Free request ceiling documented by Cloudflare: **100,000 requests/day**, with **10 ms CPU/invocation**.
- DO Free limits are separate: **100,000 requests/day** and **13,000 GB-s/day**. Hibernation can avoid duration charges only while a DO is eligible to hibernate. An active outbound WebSocket prevents hibernation.
- No load, event-rate, fan-out, CPU, request, or billable-usage measurements exist for a DEZZTA production stream. Therefore no safe concurrent-user capacity or permanent zero-cost guarantee is claimed.

The `standard` usage-model value on both scripts conflicts with the Workers Free-active screenshot from 5 December and Cloudflare's current pricing description. It is recorded as **UNRESOLVED — DO NOT CHANGE PLAN OR DEPLOY**. This batch deliberately does not inspect billing history or subscriptions, consistent with the deferred billing audit instruction.

## 7. Premortem — top five failure modes

| Failure mode | Root cause | Early warning | Prevention | Plan B |
|---|---|---|---|---|
| Gateway deployment has nowhere to forward | Missing production HTTPS origin | Origin config absent; ingress returns 503 | Require exact origin and live health check before deployment | Keep gateway OFF |
| Probe mistaken for real market data | Synthetic echo path confused with provider stream | Frames lack provider event identity/sequence | Explicitly label synthetic test-only; require provider schema and provenance | Reject live acceptance |
| Free quota exceeded | DO/provider socket lifecycle or fan-out exceeds measured headroom | Rising request/CPU/GB-s/connection counts | Model and measure before deployment; no always-on provider socket assumption | Disable live stream; retain non-live mode |
| Server OFF is not globally converged | Desired state is confused with replica/provider acknowledgement | UI says OFF while provider remains connected | Require per-replica observed revision and upstream-close evidence | Keep consumer entry closed; force fail-closed shutdown |
| Account plan discrepancy hides cost exposure | API usage model differs from dashboard Free evidence | `standard` remains on script metadata | Do not deploy or mutate plan; reconcile through authorized account UI later | No new Cloudflare usage |

## 8. Exact next execution sequence and Definition of Done

1. **Resolve ingress/origin feasibility without deployment.** DoD: a reachable HTTPS origin is identified and its runtime supports the required WebSocket handshake; otherwise retain Option D. Test: origin DNS/TLS and an isolated WSS handshake.
2. **Prove provider source and rights.** DoD: a genuine provider endpoint, permitted use, authentication, symbol coverage, reconnect semantics and quota are documented. Test: parse real provider frames in isolated CI without activating a production account.
3. **Prove the selected edge adapter.** DoD: auth, provider ingestion, bounded queues, backpressure, sequence/replay and storage are tested together. Test: malformed frame, disconnect, reconnect, slow consumer, queue overflow and restart cases.
4. **Prove cost headroom.** DoD: requests/day, CPU/invocation, DO requests, GB-s, active outbound connection duration and expected fan-out all fit the verified free allocation with safety margin. Test: bounded load/soak in an isolated environment; no live deployment for speculative tests.
5. **Prove production security and convergence.** DoD: Firebase owner identity/revocation, Redis/DO persistence, multi-replica OFF convergence and rollback are evidenced. Test: unauthorized owner, stale token, Redis outage, split state and forced shutdown.
6. **Only after 1–5:** controlled production deployment may be considered. DoD: public WSS 101, real provider frames, reconnect/recovery, Android device E2E, and quota telemetry are all verified while the two independent switches remain OFF by default.

**Plan B trigger:** if no origin/provider/auth/storage combination can be proven within the actual free quotas and without paid subscriptions, live WSS remains OFF. Do not upgrade, substitute a paid provider, or deploy an unverified endpoint.

## 9. Authoritative references

- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers pricing and usage models: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Cloudflare Durable Objects WebSocket hibernation: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- Cloudflare Durable Object lifecycle / hibernation conditions: https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/
- Cloudflare usage-based billing: https://developers.cloudflare.com/billing/understand/usage-based-billing/
- Cloudflare billing FAQ and spending-limit caveat: https://developers.cloudflare.com/billing/understand/faq/
