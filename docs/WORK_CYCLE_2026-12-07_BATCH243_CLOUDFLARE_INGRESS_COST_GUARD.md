# Batch 243 — Cloudflare Ingress Hard Limits and Cost Envelope

**Date:** 7 December 2026  
**Branch base:** `f676ec320b225d2def306e34ee7e477d189d9559`  
**Branch:** `work/batch243-ingress-cost-guard`  
**Source scope:** `cloudflare/production-ingress/worker.mjs`, `worker.node-test.mjs`, `wrangler.jsonc`

## Implemented

The production ingress Worker Wrangler manifest now declares:
- `limits.cpu_ms = 10`: a per-invocation CPU ceiling aligned with the documented Workers Free account limit.
- `limits.subrequests = 1`: a per-invocation outbound subrequest ceiling. The ingress implementation has one explicit outbound `fetch()` to the configured origin and uses `redirect: manual`; it does not require redirect-chain fetches.

The Node manifest contract test asserts both values exactly. The source also retains Batch 242's HTTPS default-port-only origin rule and regression coverage.

These settings are fail-closed resource ceilings. They do not reserve account quota, stop unrelated Workers from consuming quota, guarantee that the Worker always completes inside 10 ms, or establish that the account will never incur charges from other products.

## Verified Cloudflare pricing/limits facts

Cloudflare's current Workers documentation states:
- Workers Free: 100,000 inbound requests per day.
- Free CPU time: 10 ms per invocation.
- WebSocket connections count as a request at the initial `Upgrade`; messages routed after connection establishment do not count as additional Worker requests.
- Cloudflare documents that lower per-invocation CPU and subrequest limits can be set in Wrangler configuration.

Sources:
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
- [Subrequest-limit change log](https://developers.cloudflare.com/changelog/post/2026-02-11-subrequests-limit/)

## Quota arithmetic — handshake-only baseline (not a complete client budget)

One connection per session every 5 minutes means 288 new upgrades per session per day.

| Concurrent sessions | Upgrade requests/day | Share of 100,000/day |
|---:|---:|---:|
| 50 | 14,400 | 14.4% |
| 100 | 28,800 | 28.8% |
| 173 | 49,824 | 49.824% |
| 300 | 86,400 | 86.4% |
| 500 | 144,000 | 144% |

A 50,000/day planning envelope would leave nominal 50% headroom only if other Workers and HTTP requests use none of the remaining quota. This is not a guaranteed safe allocation: the quota is account-wide and must be measured from actual account usage. A 500-connection application cap is therefore not a promise that 500 clients may reconnect every five minutes under Free limits.

The quota arithmetic excludes ticket-creation HTTP requests, health checks, other Workers, other applications in the account, and any account-specific changes to Cloudflare plan limits. Each new reconnect/upgrade consumes another inbound request.

## Engineering interpretation

- The initial WebSocket handshake is the quota-sensitive event; high-frequency messages over an established connection do not add request counts according to Cloudflare's pricing note.
- Avoid fixed aggressive reconnect loops. Use bounded exponential backoff with jitter in the client and stop retrying when the owner-controlled server switch is OFF. Client-side reconnect behavior still requires Android E2E proof.
- The `subrequests = 1` cap is consistent with the current ingress proxy's single origin fetch. Any future additional outbound fetch, redirect-following, or secondary service call must be reviewed and the cap deliberately changed only with quota analysis.
- `cpu_ms = 10` matches the Free CPU ceiling; this is a ceiling, not a performance guarantee. The production path must be measured against it before deployment.
- No Durable Object, KV, D1, Queue, paid add-on, or new billing product is introduced by this change.

## Verification boundaries

The manifest and Node contract test were updated. The latest exact-head automated workflow has not yet been observed for this branch, so this batch does not claim the new assertions passed CI. Local fixture success cannot substitute for Cloudflare's production quota behavior.

This change does not prove public production HTTPS/WSS or HTTP 101, real provider-origin bidirectional market data, production Android reconnect/backoff behavior, account-wide actual request usage or invoices, or permanent zero cost across all Cloudflare products.

## Zero-cost safety

No deployment, Worker invocation, DNS/tunnel/resource mutation, plan switch, billing setting change, paid product activation, Vercel deployment, or provider subscription was performed. Source and CI changes only.

## Acceptance

- Batch 242 origin port parser and exact-head tests remain previously GREEN; not repeated here.
- Batch 243 resource caps: IMPLEMENTED; exact-head verification pending.
- Public production WebSocket: OPEN / not accepted.
- Gate 10: LOCKED.


## Batch 245 correction — recurring ticket renewals must be counted

The handshake-only table above is a baseline, not a complete per-client quota estimate. Source inspection found a recurring HTTPS ticket-renewal path that materially changes the request model.

### Source facts

- `src/services/ohlcvWebSocketClient.ts` defaults `ticketRenewalIntervalMs` to **45,000 ms** (45 seconds).
- `src/services/ohlcvStreamSupervisor.ts` calls `requestOhlcvWebSocketTicket` for the initial ticket and again for every renewal; each renewal is followed by an `auth.renew` control frame over the existing WSS connection.
- `src/services/ohlcvWebSocketTicket.ts` sends the ticket request as HTTPS to `POST /v1/auth/websocket-ticket`.
- The production ingress Worker explicitly allowlists that POST route as well as `GET /ws/market-data`.
- `backend/app/identity.py` verifies Firebase tokens with `check_revoked=True`. Firebase documents that revocation checking adds an additional backend request.

**Important condition:** the Worker quota impact below applies when the production `VITE_MARKET_DATA_API_BASE_URL` routes ticket requests through this Cloudflare ingress Worker. The production environment value is not established by repository source alone, so this routing assumption remains to be confirmed from a read-only deployment configuration audit. If ticket POSTs bypass the Worker, those POSTs do not consume this Worker request quota, although the Firebase/origin request load remains.

### Corrected request math

`86,400 seconds/day ÷ 45 seconds = 1,920 ticket renewals per continuously connected socket per day.`

For one socket that stays connected for the full day:

- 1,920 renewal POSTs
- 1 initial ticket POST
- 1 initial WebSocket Upgrade request
- **1,922 inbound Worker requests per socket-day**, when both HTTP paths use the Worker.

| Concurrent continuously connected sockets | Requests/day | Share of 100,000/day Free limit |
|---:|---:|---:|
| 1 | 1,922 | 1.922% |
| 10 | 19,220 | 19.22% |
| 20 | 38,440 | 38.44% |
| 25 | 48,050 | 48.05% |
| 50 | 96,100 | 96.10% |
| 100 | 192,200 | 192.20% |

A 50,000-request/day planning envelope therefore supports at most **26 continuously connected sockets** under this simplified model (`floor(50,000 / 1,922) = 26`). The mathematical Free ceiling is **52 sockets** (`floor(100,000 / 1,922) = 52`), but that leaves essentially no allowance for health checks, owner-control reads/writes, reconnects, unrelated Workers, or other account traffic. Neither number is a safe production concurrency target.

If each socket reconnects every five minutes, the model adds 288 initial ticket + Upgrade pairs per socket-day. With six 45-second renewals in each five-minute session, that is approximately **2,304 requests/socket-day**. The 50,000/day planning envelope then supports only 21 such sockets; the theoretical 100,000/day ceiling supports 43, before other account traffic.

### Multi-series implication

The current browser supervisor opens a stream for one selected canonical series. If a future all-pairs scanner opens one socket per series, request consumption scales linearly: 10 series ≈ 19,220 requests/day; 25 ≈ 48,050; 50 ≈ 96,100, for one continuously connected client. Scanner implementation remains deferred. Its future transport design must multiplex multiple authorized series over a bounded connection/session rather than silently opening one WSS per pair, and must be reviewed against per-series authorization, queue bounds, replay isolation, and quota limits.

### Firebase verification load

The same 45-second cadence means up to **1,920 ticket issuances and revocation-check verifications per socket-day**. The Firebase Admin SDK's `check_revoked=True` path adds an identity-provider round trip; this is separate from Cloudflare's inbound Worker request counter and must be included in origin latency and Firebase quota/load planning. No Firebase production traffic was generated during this audit.

### Engineering decision

- Retain the Cloudflare Worker ingress and its existing 10 ms CPU / one-subrequest ceilings; do not deploy it as a quota experiment.
- Do not treat the earlier upgrade-only table as the full request budget.
- Before production activation, establish whether the ticket endpoint uses the Worker base URL and obtain a read-only account-wide request-usage baseline.
- Review whether 45-second ticket renewal is a hard security requirement. Any interval increase must be paired with a deliberate Firebase revocation/entitlement freshness policy and corresponding tests; do not simply stretch the timer to save quota.
- Keep the Server Master and Seconds Timeframe controls separate. The second-timeframe opt-in is an independent stream-demand control, not a substitute for ticket-renewal quota control.
- Keep production Server Master OFF until the origin, identity, provider, Redis topology, and Android acceptance gates are independently satisfied.

## Batch 245 status

- **Source-derived renewal cadence: GREEN — confirmed.**
- **Corrected per-socket quota arithmetic: GREEN — calculated and documented.**
- **Production base URL routing through Worker: OPEN — deployment configuration not established from source.**
- **Actual account-wide request usage: OPEN — not measured in this work cycle.**
- **Production WSS / HTTP 101 / provider frames: OPEN — not deployed or accepted.**
- **No paid services, deployments, DNS/Tunnel changes, or billing mutations were performed.**
