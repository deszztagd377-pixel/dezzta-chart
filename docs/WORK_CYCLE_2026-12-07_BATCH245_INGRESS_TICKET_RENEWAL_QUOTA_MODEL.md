# Batch 245 — Cloudflare WSS Ticket-Renewal Quota Correction

**Date:** 7 December 2026  
**Branch:** `work/batch243-ingress-cost-guard`  
**Parent SHA:** `706c2610d46c16f4696c57a5a910477969fd5f66`  
**Scope:** source-derived request model; no runtime or billing changes.

## Finding

The Batch 243 handshake-only model explicitly excluded ticket creation. The client code shows that this is a material recurring path: the default renewal cadence is 45 seconds and each renewal obtains a fresh HTTPS ticket before sending the renewal control frame over the existing WebSocket.

## Evidence chain

1. `src/services/ohlcvWebSocketClient.ts`: default `ticketRenewalIntervalMs ?? 45_000`.
2. `src/services/ohlcvStreamSupervisor.ts`: initial and recurring ticket issuance call `requestOhlcvWebSocketTicket`.
3. `src/services/ohlcvWebSocketTicket.ts`: HTTPS POST to `/v1/auth/websocket-ticket`.
4. `cloudflare/production-ingress/worker.mjs`: that POST route and `GET /ws/market-data` are both in the ingress allowlist.
5. `backend/app/identity.py`: Firebase verification uses `check_revoked=True`; Firebase documents an extra backend request for revocation checks.

Official sources:
- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/) — Free plan 100,000 requests/day and 10 ms CPU/invocation.
- [Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) — initial WebSocket Upgrade counts as a request; established WebSocket messages do not count as additional Worker requests.
- [Firebase Admin: verify ID tokens](https://firebase.google.com/docs/auth/admin/verify-id-tokens) — revocation checks add an additional backend request.

## Quota model

Assumption: the production `VITE_MARKET_DATA_API_BASE_URL` routes ticket POSTs through the Cloudflare ingress Worker. The actual deployed value is not established by repository source alone.

`86,400 ÷ 45 = 1,920` ticket renewals per continuously connected socket per day. Add one initial ticket POST and one initial WebSocket Upgrade: **1,922 Worker requests/socket-day**.

| Sockets | Requests/day | Free quota share |
|---:|---:|---:|
| 1 | 1,922 | 1.922% |
| 10 | 19,220 | 19.22% |
| 20 | 38,440 | 38.44% |
| 25 | 48,050 | 48.05% |
| 50 | 96,100 | 96.10% |
| 100 | 192,200 | 192.20% |

A 50,000/day planning envelope supports at most 26 continuously connected sockets under this simplified model. The mathematical 100,000/day ceiling is 52 sockets, but leaves no practical allowance for health checks, owner-control requests, other Workers, reconnects, or unrelated account traffic. These are ceilings from arithmetic, not recommended concurrency settings.

For a five-minute reconnect cycle, six 45-second renewals plus one initial ticket and one Upgrade per cycle yield approximately 2,304 requests/socket-day. That lowers the 50,000/day planning ceiling to 21 sockets and the mathematical 100,000/day ceiling to 43, before other traffic.

## Multi-series impact

The current chart supervisor opens one stream for one selected canonical series. One socket per series would multiply usage linearly. Future all-pairs scanner work remains deferred; when that stage is authorized, the transport should be designed for bounded multiplexing rather than one socket per pair, with per-series authorization, replay isolation, queue bounds, and quota tests.

## Security / operational trade-offs

- Ticket renewal also causes Firebase revocation verification at the origin. At the default cadence this is up to 1,920 revocation checks per socket-day; this is origin/Firebase traffic, not an additional Cloudflare inbound request.
- Increasing the renewal interval without revising token revocation and entitlement freshness policy is not acceptable.
- The Server Master switch and Seconds Timeframe switch remain independent. Disabling seconds intervals does not disable the 45-second auth-ticket renewal cycle.
- Keep production Server Master OFF until a real public origin, Firebase owner/revocation E2E, provider feed, production Redis topology, and Android E2E are accepted.

## Status

- **GREEN:** renewal cadence verified in source; corrected request arithmetic documented.
- **OPEN:** actual production base URL routing; account-wide usage baseline; public WSS/HTTP 101; real provider frames.
- **ZERO COST:** no deployment, Worker invocation, Vercel deployment, paid service, billing mutation, DNS/Tunnel mutation, or provider activation was performed.
