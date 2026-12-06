# DEZZTA CHART — Batch204 Cloudflare Read-Only Origin and Resource Audit

Date: 2026-12-06
Repository branch: `work/batch202-fastapi-redis-server-time-lease`
Related PR: [#23](https://github.com/deszztagd377-pixel/dezzta-chart/pull/23)
Latest accepted application/test SHA: `b89487c6f93897d9361e8f396f73baa55dad7b3b`
Latest exact-head CI: [run 47593615224](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47593615224)

## 1. Audit method and safety boundary

A read-only Cloudflare account inspection was performed through the connected Cloudflare account integration. Only GET operations were used. No secrets were read, printed, or changed. No billing endpoints were queried. No Worker, Tunnel, Zone, DNS record, route, domain, plan, or payment setting was created, modified, deleted, or deployed.

This audit is account-resource evidence at the time of inspection, not an account-wide billing certification.

## 2. Direct account findings

| Check | Observed result | Status |
|---|---|---|
| Cloudflare account connection | Authenticated account connection available | GREEN |
| Account inventory | One standard account returned | GREEN |
| Zone inventory | 0 zones returned | AMBER — no owned Cloudflare zone is available in this account context |
| Cloudflare Tunnel inventory | 0 tunnels returned | AMBER — no origin tunnel exists in this account context |
| Worker inventory | 2 scripts returned | GREEN — inventory enumerated |
| Worker custom domains | 0 Worker domains returned | AMBER — no custom hostname binding |
| Worker routes | No zone exists to host a zone Worker route | AMBER |
| Worker subdomain | `deszztagd377.workers.dev` returned | GREEN — account subdomain exists |
| Worker subdomain state | `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe` both report subdomain enabled; previews disabled | GREEN — settings read |
| Worker schedules | Both listed scripts return an empty schedules list | GREEN |
| Billing and payment state | Not queried, by project-owner instruction | DEFERRED |

### Existing Worker scripts

1. `dezzta-chart-runner-relay`
   - Usage model field: `standard`.
   - `workers.dev` subdomain enabled.
   - Secret binding names exist: `CRON_SECRET` and `GITHUB_TOKEN`. Secret values were not requested or exposed.
   - No Cron schedule was returned.
   - Source behavior: standby health endpoint; a protected POST `/trigger` dispatches the GitHub Actions `preflight.yml` workflow in the separate runner repository.
   - This is a CI relay, not the DEZZTA CHART market-data origin.

2. `dezzta-chart-wss-lifetime-probe`
   - Usage model field: `standard`.
   - `workers.dev` subdomain enabled.
   - No secret bindings and no Cron schedule.
   - Source serves a 270-second browser probe and a WebSocket `/probe` endpoint.
   - The worker explicitly labels its frames `synthetic-only`; it is a transport/lifetime probe, not a market-data feed or production gateway.

Important interpretation: Cloudflare's `usage_model: standard` field is not proof that the account is on a permanent Free plan, does not establish remaining quota, and does not establish that no billing can occur. The account's billing-read task remains deferred. Do not convert this field into a green zero-cost certification.

## 3. Production-origin conclusion

The connected Cloudflare account currently returns:

- No Cloudflare Zone.
- No Cloudflare Tunnel.
- No Worker custom domain.
- Only two Worker scripts, neither of which is the repository's production-ingress Worker.
- No evidence of a public origin hostname, origin health, or a production DNS/TLS route.

Therefore the existing account configuration does **not** currently establish a deployable Cloudflare-to-origin production path for the FastAPI/Redis WebSocket service.

The repository's ingress Worker source and isolated synthetic tests prove request-contract behavior only. They do not create an origin, a Tunnel, a DNS zone, a certificate, or a public HTTP 101 handshake. The 270-second probe script is also synthetic and must not be reported as the production market-data WSS endpoint.

No resource was provisioned to try to turn these findings green because that would mutate the owner's Cloudflare account and could introduce quota or billing exposure. The selected zero-cost strategy remains: keep production Server Master OFF until an already-existing, owner-controlled, no-cost origin and legally usable real provider feed are evidenced. Do not substitute Workers Paid, a paid trial, Vercel, or synthetic data.

## 4. Security red-team observations

### 4.1 Runner relay exposure

The runner relay's `workers.dev` subdomain is enabled. Its `/trigger` endpoint is protected by a bearer secret and checks the secret before dispatching the GitHub workflow. The deployed script does not expose secret values in its health response.

Residual risk: each unauthenticated request still reaches the Worker before authorization is rejected. No request-rate limiter is visible in the deployed script. A high-volume request flood could consume the Worker request allowance even without a successful trigger. This is an availability/quota-exhaustion surface, not evidence of a billing charge. Do not disable the relay automatically because that could interrupt the owner's runner workflow; treat rate limiting or a stricter access boundary as a separate controlled change.

### 4.2 WSS probe boundary

The probe returns synthetic pongs and has no provider credentials. It is suitable only for transport/lifetime testing. It must never be used as the source of live candles, volume, order-book depth, or footprint data.

### 4.3 Production ingress boundary

The repository ingress code rejects absent/invalid production origins and constrains paths, methods, query parameters, body size, and forwarded headers. These controls are useful but are not a substitute for verifying the deployed Worker configuration, origin network, TLS, authentication, and public WSS handshake.

## 5. Six-lane synthesis

### Lane 1 — scope and dependencies

A real production WSS route requires all of the following simultaneously:

1. A public DNS name or an explicitly accepted `workers.dev` endpoint.
2. A deployed ingress component with a verified production configuration.
3. A reachable origin or a deliberately selected native Worker backend.
4. Valid TLS and an external WebSocket upgrade/101 handshake.
5. Production Firebase identity and owner authorization.
6. A shared, TLS-protected Redis security store if FastAPI remains the origin.
7. A real, legally usable provider feed for the target instruments.
8. Reconnect, slow-client, lease-expiry, shutdown, and Android lifecycle evidence.
9. Measured usage with free-tier headroom and an owner-approved no-billing boundary.

A missing item prevents a production acceptance claim.

### Lane 2 — architecture options

| Option | Pros | Cons | Risk /25 | Difficulty | Fit |
|---|---|---|---:|---|---|
| Existing FastAPI + Redis + Cloudflare Worker + Tunnel | Retains tested backend and shared guard | Account currently has no Zone or Tunnel; no verified always-on origin host | 22 | High | Only if an existing free origin and domain are available |
| Native Worker + Durable Object | Removes separate Python host; existing repo has local runtime tests | No deployed ingress Worker, no production provider, free quotas/lifecycle still need proof | 16 | High | Feasibility prototype only |
| Phone-hosted FastAPI origin | No separate server subscription | Android background limits, NAT, changing networks, battery and process lifecycle undermine 24/7 public service | 24 | High | Rejected for production |
| Vercel-hosted origin | Familiar workflow | Owner's usage cap constraint; no proof of persistent WSS/origin economics | 22 | Medium | Rejected for this project |

Winning strategy: do not provision anything yet. Keep the tested FastAPI/Redis code as the reference and perform only no-resource feasibility work until a genuinely existing zero-cost origin and authorized feed are identified. This minimizes account mutation and preserves the owner's cost boundary.

### Lane 3 — quantitative cost and quota model

- The live account audit returned 0 Zones and 0 Tunnels; therefore there is no observed origin path to load-test.
- The two Workers have `usage_model: standard`; no quota or billing inference can be calculated from that field alone.
- The probe's 270-second browser test sends one ping every 10 seconds: nominally 27 ping frames, plus the initial ready frame and 27 pong frames, subject to browser timer behavior. It does not approximate market-data message volume.
- A continuously active 128 MiB Durable Object would consume approximately 10,800 GB-s/day before additional work, if that object size and lifecycle applied. This is a model, not observed usage.
- At a 15-second Redis lease refresh interval: 5,760 renewals/socket/day; 100 concurrent sockets imply 576,000 renewals/day. This is modelled load, not measured traffic.

No cost forecast is represented as zero until the exact product plan, quota, usage and provider licensing are verified.

### Lane 4 — top five premortem cases

| Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|
| No origin host or Tunnel | Empty Tunnel inventory; no origin hostname | Entire public WSS path unavailable | Require origin and DNS/TLS proof before enabling Server Master | Keep production stream OFF; no paid host |
| No usable free real-time feed | Provider credentials disabled in production; no verified entitlement | No authentic live market events | Confirm provider terms and instrument entitlement before adapter activation | No synthetic substitution; defer live market stream |
| Free request quota exhausted by abuse | Sudden request growth on public relay/probe | Relay or probe becomes unavailable | Add rate limiting/access restrictions before exposing control endpoints broadly | Disable only the affected public trigger after owner-approved impact review |
| Redis lease/ACL mismatch | TLS, ACL, TIME or EVAL renewal failures | WebSocket sessions close fail-closed | Validate exact production-compatible Redis version, TLS and least-privilege ACL | Server Master OFF; no in-memory production fallback |
| False production acceptance from synthetic tests | CI/probe passes but no public 101/provider event | Invalid readiness claim and unreliable app | Evidence matrix separates CI, synthetic, live origin, provider and Android proofs | Revert status to pending and block Gate 10 |

### Lane 5 — red-team corrections and unresolved gaps

- Corrected the interpretation of `usage_model: standard`: it is not a Free-plan or no-billing guarantee.
- Confirmed that the lifetime probe is explicitly synthetic-only.
- Confirmed that the runner relay is not a market-data origin.
- Confirmed that the account currently has no Zone or Tunnel in the connected account context.
- Kept billing-read deferred; no secret values accessed; no resource mutation.
- Remaining gaps are external origin, DNS/TLS/101, real provider entitlement, production Firebase owner identity, production Redis topology/quotas, and physical Android E2E.

### Lane 6 — ordered execution and proof checklist

| Order | Work | Definition of done | Evidence required | State |
|---:|---|---|---|---|
| 1 | Batch202/203 source hardening | Redis-time leases and bounded replay/live sends | Exact-head CI and source audit | GREEN |
| 2 | Cloudflare account inventory | Zone/Tunnel/Worker/domain inventory read-only | Account API GET results | GREEN — audit complete; origin resources absent |
| 3 | Production ingress configuration | Actual deployed ingress Worker and origin binding | Deployed script/settings + origin health | AMBER — no production ingress Worker in inventory |
| 4 | Public WSS | External DNS, TLS and HTTP 101; reconnect and soak | Independent public test, not local workerd | AMBER — not evidenced |
| 5 | Real market provider | Authorized live stream for target instruments | Provider terms, live message capture, lifecycle test | AMBER — not evidenced |
| 6 | Identity and Redis | Production Firebase owner UID + TLS Redis/ACL verified | Runtime integration and negative authorization tests | AMBER — not evidenced |
| 7 | Android E2E | Real APK connects, backgrounds, resumes, toggles Server Master and seconds timeframe independently | Physical-device run evidence | AMBER — not run |
| 8 | Gate 10 / Stage 1 close | All Stage 1 acceptance criteria directly evidenced | Completed 40/40 ledger and gate evidence | LOCKED |

### Exact Plan B trigger

If no already-existing zero-cost origin, DNS name and legally usable real feed can be proven without provisioning paid resources, stop the production-origin attempt. Keep Server Master OFF. Preserve the source-level implementation and do not declare the WebSocket Production 100% complete.

## 6. Stage and deadline

As of 2026-12-06, 18 calendar days remain until 2026-12-24.

- Stage 1: IN PROGRESS; prior ledger 30/40 remains provisional. Batch203/204 evidence does not automatically add points.
- Gate 10: LOCKED.
- Stages 2–6: NOT STARTED.
- Scanner Pair: DEFERRED until WebSocket Production reaches accepted 100%, then only in its authorized stage.
- Final APK: Stage 6 only.

The 24 December target is not a verified completion guarantee. The current account-resource evidence makes production WSS acceptance impossible to certify today without an existing owner-controlled origin/provider path. Do not fake a green status to match the deadline.

## 7. Evidence links

- Batch203 live-send lease hardening: [documentation](https://github.com/deszztagd377-pixel/dezzta-chart/blob/work/batch202-fastapi-redis-server-time-lease/docs/WORK_CYCLE_2026-12-06_BATCH203_LIVE_WEBSOCKET_SEND_LEASE.md)
- Exact-head CI: [run 47593615224](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47593615224)
- PR #23: [open draft PR](https://github.com/deszztagd377-pixel/dezzta-chart/pull/23)

