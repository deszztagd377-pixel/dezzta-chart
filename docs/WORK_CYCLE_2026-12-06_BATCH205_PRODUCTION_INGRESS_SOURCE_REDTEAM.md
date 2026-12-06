# DEZZTA CHART — Batch205 Production Ingress Source and Red-Team Audit

Date: 2026-12-06
Branch: `work/batch202-fastapi-redis-server-time-lease`
PR: [#23](https://github.com/deszztagd377-pixel/dezzta-chart/pull/23)
Scope: Stage 1 WebSocket Production; source/config audit only; no deployment or account mutation.

## 1. Executive result

The repository's Cloudflare production-ingress Worker is a real proxy implementation in source, not a synthetic echo Worker. It is nevertheless **not a deployed production ingress**. Its current Wrangler configuration has `workers_dev: true`, `preview_urls: false`, and no declared origin variable or secret binding. The Worker reads `env.PRODUCTION_ORIGIN_URL`; when that binding is absent or invalid, every route returns `503 production_origin_unavailable` before forwarding.

The live Cloudflare account audit recorded zero Zones, zero Tunnels, zero custom Worker domains, and only two deployed scripts; neither deployed script is this production-ingress Worker. Therefore no live origin path, DNS/TLS route, or public HTTP 101 handshake is established.

The FastAPI source path also cannot provide real exchange data under the current zero-money policy: production config explicitly rejects Databento credentials and live/historical activation. The application can implement authenticated WebSocket transport, but no legally usable zero-cost real-time feed for the target instruments is evidenced. A successful handshake alone would not satisfy market-data production acceptance.

**Decision:** preserve the tested FastAPI/Redis source and the ingress Worker source; do not deploy, purchase, enable a paid service, or mark WebSocket Production complete. Keep Server Master OFF until a genuinely available no-cost origin and permitted feed are proven.

## 2. Lane 1 — scope, variables, dependencies, boundaries

The real path requires all of these simultaneously:

1. Android/Web client configured with the exact HTTPS API base URL.
2. Public Cloudflare ingress endpoint and deployed Worker.
3. Valid, secret-held `PRODUCTION_ORIGIN_URL` pointing to a reachable HTTPS origin.
4. Origin hosting FastAPI with production configuration.
5. TLS Redis with ACL credentials and shared WebSocket server-control/lease state.
6. Firebase project identity and owner UID configured server-side.
7. A legally usable real-time market-data source for the requested instruments.
8. External DNS/TLS and WebSocket HTTP 101 evidence.
9. Reconnect, lease expiry, slow-client, shutdown, and Android lifecycle evidence.
10. Usage/quota headroom evidence for every involved product.

Important source observations:

- `cloudflare/production-ingress/worker.mjs` allowlists routes and methods, restricts query parameters, rejects credential-bearing query keys, bounds POST bodies to 16 KiB, strips non-allowlisted headers, blocks obvious private/local/Workers.dev origin hostnames, prevents ingress loops, and passes through the upstream response.
- `cloudflare/production-ingress/wrangler.jsonc` does not define `PRODUCTION_ORIGIN_URL`, a secret binding, a custom domain, or a route. A production deployment would require owner-controlled runtime configuration not present in the repository.
- `cloudflare/production-ingress/worker.node-test.mjs` includes isolated contract tests for route/method allowlists, owner bearer forwarding, query rejection, WebSocket upgrade pass-through, origin validation, and bounded 502 behavior. These tests are not external network or deployed-origin tests.
- `backend/app/config.py` requires Redis TLS/ACL and Firebase project ID in production, and rejects Databento key/live/historical enablement under the zero-money policy.
- `backend/app/main.py` requires the Redis-backed shared WebSocket server-control store in production; no in-memory fallback is accepted there.
- Android APK workflow packages the frontend in a temporary Capacitor wrapper. It does not package or supervise FastAPI, Redis, or a persistent origin service.

Boundary checks:
- Zero active public production ingress resources: observed account inventory has no ingress Worker deployment.
- Max configured POST body: 16,384 bytes; larger body is rejected with 413.
- Duplicate allowed query key: rejected.
- Unlisted path/method: rejected.
- Missing/invalid origin: rejected before network forwarding with 503.
- Origin network timeout/reachability: not externally verified.
- Simultaneous state transitions and production Redis behavior: source/CI covered in part, production runtime not evidenced.
- Second-based timeframes remain default OFF and require both the explicit enable switch and a non-empty supported allowlist.

## 3. Lane 2 — architecture options and comparison

Risk score is 1–25; higher is worse.

| Option | Pros | Cons | Risk | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| FastAPI + Redis + Cloudflare Worker proxy + named Tunnel | Preserves current tested backend, auth and shared lease model | Requires a domain/zone, Tunnel and always-on owner-controlled origin host; account audit shows none | 22/25 | High | Only if all origin resources already exist at no cost |
| Native Cloudflare Worker + Durable Objects | No separate Python host; uses the existing workers.dev subdomain path | Requires porting auth/data semantics, persistent storage, lifecycle, provider integration and quota model; still no real feed | 16/25 | Very high | Feasibility prototype only, after local proof and quota review |
| Android phone as public FastAPI origin | No separate host subscription | Background suspension, NAT, changing IP/network, battery and process lifecycle undermine always-on WSS | 24/25 | High | Not acceptable for production availability |
| Vercel Hobby origin | Familiar build/deploy workflow | Owner explicitly restricts deployment usage; no evidence this is a zero-cost persistent origin for this app | 22/25 | Medium | Rejected unless a separately verified requirement and budget boundary changes |

Winner: keep the current FastAPI/Redis reference architecture and do no account mutation. The native Worker path is a future feasibility alternative, not a production claim. This avoids a speculative deployment that could consume quota without solving the absent feed/origin problem.

## 4. Lane 3 — cost, quota and causality

Known source-level model:
- Lease TTL: 45 seconds.
- Lease refresh: every 15 seconds.
- Renewals per continuously active socket/day: 86,400 / 15 = **5,760**.
- 10 concurrent sockets: **57,600** renewals/day.
- 100 concurrent sockets: **576,000** renewals/day.
- 500 concurrent sockets: **2,880,000** renewals/day.
- Watchdog every 10 seconds: **8,640** polls/backend process/day.

These are modeled operations, not observed traffic. They do not include Redis command overhead, reconnect bursts, replay, fanout, TLS, or provider costs. No free-tier headroom conclusion can be drawn without the exact product plan and live usage counters. The connected account's Worker `usage_model: standard` field is not proof of permanent Free status or a no-billing guarantee; billing inspection remains deferred by owner instruction.

Causal chain:
- No origin binding -> ingress returns 503 -> no public WSS.
- No origin host/Tunnel -> binding alone cannot make the origin reachable.
- No permitted real-time feed -> a successful WebSocket would carry no verified live exchange data.
- No production Firebase/Redis runtime proof -> auth/ownership/lease acceptance remains incomplete.
- No physical Android lifecycle evidence -> APK/client production behavior remains incomplete.

## 5. Lane 4 — red-team and five-mode premortem

| Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|
| Missing ingress origin binding | Wrangler config has no origin variable; Worker returns 503 when unset | All ingress routes | Require a secret-managed HTTPS origin and a deployed health proof before enabling the route | Keep Server Master OFF; do not deploy |
| Origin exists only as a hostname, not a reachable service | Health/upgrade cannot reach origin | All users | Require independent HTTPS health and authenticated 101 from outside Cloudflare | Retain source implementation; defer public stream |
| No free/legal real-time provider | Databento explicitly disabled; no alternative entitlement evidence | No authentic market stream | Require provider terms, instrument coverage and live capture before provider adapter activation | Keep market stream disabled; no synthetic substitution |
| Quota/abuse exhausts public Worker allowance | Request growth, repeated rejected requests, no edge limiter | Ingress availability | Add a reviewed rate-limit/access boundary and observe usage before public exposure | Disable public endpoint if abuse is observed; preserve local tests |
| Production auth or Redis differs from CI fixtures | Missing Firebase owner UID, Redis ACL/TLS mismatch, lease renewal denied | Ticket issuance and all protected sockets | Production-equivalent config checks and negative auth/ACL tests | Fail closed; Server Master OFF |

Red-team corrections:
- A Worker source file is not a deployed Worker.
- `workers.dev` availability is not proof of a working origin.
- A 101 handshake is transport proof, not market-data proof.
- CI and Miniflare/Node tests cannot prove external DNS, Cloudflare deployment, origin reachability, production Firebase identity, or physical Android lifecycle.
- A no-cost label or `standard` usage model does not prove lifetime zero billing.
- The absence of a payment method in a screenshot does not certify every connected product or third-party provider.

## 6. Lane 5 — ordered execution and proof checklist

| Order | Work | Definition of done | Concrete verification | Current state |
|---:|---|---|---|---|
| 1 | Preserve lease/send hardening | All replay and live sends use one lease deadline | Exact-SHA CI plus source audit | GREEN — prior accepted code SHA |
| 2 | Ingress source contract | Strict routes, methods, headers, query and body bounds | Node/Miniflare tests | GREEN — source tests exist; deployed ingress not implied |
| 3 | Origin configuration | Valid HTTPS origin held as runtime secret/config | Read-only deployed Worker settings and origin health | AMBER — not configured/evidenced |
| 4 | Public ingress | Deployed Worker reaches a real origin | External HTTPS health and WebSocket HTTP 101 | AMBER — no production ingress Worker in account inventory |
| 5 | Provider | Real, legally usable feed for target instruments | Provider terms + authenticated live event capture | AMBER — none evidenced; paid Databento explicitly disabled |
| 6 | Production identity and Redis | Firebase owner authorization and TLS/ACL Redis proven | Positive/negative production-equivalent integration | AMBER — no production environment evidence |
| 7 | Android lifecycle | APK client connects, backgrounds, resumes, reconnects, and toggles controls independently | Physical device E2E | AMBER — not evidenced in this audit |
| 8 | Stage 1 close | 40/40 criteria directly evidenced | Acceptance ledger and Gate 10 review | LOCKED |

Exact Plan B trigger: if an existing owner-controlled no-cost origin and permitted real feed cannot be evidenced without creating paid obligations or consuming unbounded quotas, stop production-origin work, keep Server Master OFF, and do not label WebSocket Production 100%.

## 7. Lane 6 — final execution blueprint

1. Do not change Cloudflare account resources or deploy the ingress Worker while origin and feed are absent.
2. Keep production Server Master default OFF; keep second-based timeframe master OFF and allowlist empty.
3. Continue only source-level, deterministic tests and security review that do not require live services.
4. If an existing free origin becomes verifiable, first test HTTPS health, then the authenticated WebSocket upgrade, then lease/reconnect/soak behavior.
5. Independently prove provider rights, supported instruments, update cadence, and no-cost limits before connecting it.
6. Verify production Firebase owner UID and Redis TLS/ACL without exposing credentials.
7. Run physical Android E2E only after the endpoint and provider are accepted.
8. Only then calculate the 40/40 Stage 1 ledger and request Gate 10 validation. Do not enter Stage 2 before the explicit gate decision.

## 8. Stage and deadline

As of 2026-12-06, **18 calendar days** remain until 2026-12-24.

- Stage 1: IN PROGRESS; previous 30/40 remains provisional.
- WebSocket source lease hardening: GREEN for the exact previously tested application SHA.
- Ingress source contract: GREEN for local tests only.
- Deployed ingress/origin: AMBER / not evidenced.
- Real provider: AMBER / not evidenced.
- Production Firebase + Redis: AMBER / not evidenced.
- Physical Android E2E: AMBER / not evidenced.
- Gate 10: LOCKED.
- Stages 2–6: NOT STARTED.
- Scanner Pair: DEFERRED until WebSocket Production acceptance and its authorized stage.
- Final APK release: Stage 6 only.

No code, resource, billing, plan, provider, or deployment setting was changed in this batch. This is a source-level audit and execution blueprint; it does not upgrade production acceptance status.

## 9. Evidence

- [PR #23](https://github.com/deszztagd377-pixel/dezzta-chart/pull/23)
- [Batch203 live-send lease hardening](https://github.com/deszztagd377-pixel/dezzta-chart/blob/work/batch202-fastapi-redis-server-time-lease/docs/WORK_CYCLE_2026-12-06_BATCH203_LIVE_WEBSOCKET_SEND_LEASE.md)
- [Batch204 Cloudflare account/origin audit](https://github.com/deszztagd377-pixel/dezzta-chart/blob/work/batch202-fastapi-redis-server-time-lease/docs/WORK_CYCLE_2026-12-06_BATCH204_CLOUDFLARE_READ_ONLY_ORIGIN_AUDIT.md)
- [CI run 47593615224](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47593615224) — applies to application/test SHA documented in Batch203, not to this documentation-only commit.


## 10. Official Cloudflare platform references

These platform documents were checked on 2026-12-06:

- Workers limits: https://developers.cloudflare.com/workers/platform/limits/ — documents the Free plan request allowance (100,000 requests/day), 10 ms CPU time, 128 MB memory, and separate spending-limit controls. These are product limits, not a guarantee of lifetime zero billing and not proof of this account's current remaining quota.
- Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/ — documents Free-plan limits including 100 Durable Object classes/account and 5 GB SQLite-backed storage/account. This reinforces that any native Worker/DO design needs explicit per-account quota budgeting.
- Worker environment variables: https://developers.cloudflare.com/workers/configuration/environment-variables/ — explains that bindings are exposed through the `env` parameter and non-secret values should be used only for non-sensitive configuration.
- Worker secrets: https://developers.cloudflare.com/workers/configuration/secrets/ — secrets are encrypted bindings; required secret names can be declared so deploy validation checks their presence. Do not store origin credentials or bearer secrets in plaintext Wrangler `vars`.
- WebSocket API: https://developers.cloudflare.com/workers/runtime-apis/websockets/ and https://developers.cloudflare.com/workers/examples/websockets/ — confirm Worker WebSocket upgrade support and the 101 response mechanism. This supports the protocol design, not this project's deployed-origin or real-provider acceptance.
- Workers best practices: https://developers.cloudflare.com/workers/best-practices/ — recommends Durable Objects with the Hibernation API for reliable long-lived WebSockets because a plain Worker isolate can be evicted and its in-memory connection state lost.

Interpretation: Cloudflare supports the necessary primitives, but primitives and documented Free quotas do not make the current DEZZTA CHART Worker deployed, connect an absent origin, or supply a real market-data feed. Do not treat a successful local runtime test as production acceptance.
