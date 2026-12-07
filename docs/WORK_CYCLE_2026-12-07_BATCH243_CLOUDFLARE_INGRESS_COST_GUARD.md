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

## Quota arithmetic — scenario analysis, not a usage forecast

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
