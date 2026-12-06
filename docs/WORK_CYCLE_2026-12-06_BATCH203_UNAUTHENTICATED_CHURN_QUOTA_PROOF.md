# DEZZTA CHART — Batch 203: Unauthenticated Socket Churn Quota Proof

Date: 6 December 2026  
Branch: `work/batch203-unauthenticated-churn-quota-proof`  
Base: `1bc380af93172494388f32469652c884e4213c9b` (authoritative Batch 202 head)

## Result

Added one deterministic Node regression test to quantify the alarm lifecycle for serial unauthenticated socket expiry. The test executes 100 post-admission socket lifecycles against the existing in-memory Durable Object storage/socket harness.

The test asserts, for 100 sequential expired unauthenticated sockets:
- 100 alarm schedules (`setAlarm`) are requested;
- 100 alarm handler invocations are executed by the test harness;
- every expired socket is closed with code 4408;
- no alarm remains scheduled after each expiry;
- no `deleteAlarm` call is needed when the platform has already consumed the alarm before invoking `alarm()`;
- no socket remains attached at the end.

This is a deterministic model of the Durable Object alarm lifecycle, not a deployed Cloudflare traffic test and not a public WebSocket handshake test.

## Cost and quota interpretation

For this specific serial-expiry path, the model is 1 alarm write + 1 alarm invocation per expired unauthenticated socket. A burst with multiple simultaneously pending sockets can coalesce to the earliest deadline and therefore has a different write/invocation profile. The test does not claim a universal per-connection cost for all connect/disconnect patterns.

The 100-iteration fixture is not a live usage measurement. It does not include Worker upgrade requests, account-wide traffic, other Durable Objects, SQLite work outside alarm scheduling, or any provider/origin usage.

## Architecture options reviewed

| Option | Pros | Cons | Risk / 25 | Difficulty | Best fit |
|---|---|---|---:|---|---|
| Keep bounded unauthenticated alarm expiry (selected) | Enforces the 15-second unauthenticated lifetime; no new product or service | Churn still consumes alarm writes/invocations | 7 | Low | Synthetic proof runtime with bounded unauthenticated admission |
| Remove all expiry alarms | No alarm write/invocation for this path | Leaves unauthenticated sockets without deterministic expiry | 17 | Low | Not acceptable while unauthenticated sockets are admitted |
| Add periodic sweep | Predictable cleanup cadence | Recurring alarm writes/invocations even with low traffic | 12 | Medium | Only if a future production requirement demands periodic cleanup |

## Red-team / failure-mode review

| Failure mode | Root cause | Early signal | Blast radius | Prevention | Fallback |
|---|---|---|---|---|---|
| Alarm not scheduled | Storage operation fails | Missing alarm deadline | Unauthenticated sockets linger | Fail closed on alarm scheduling failure; runtime test | Reject/close new connection |
| Alarm fires late | Runtime scheduling delay | Socket remains after TTL | Temporary slot occupancy | Recheck expiry on every admission and lifecycle event | Prune expired sockets before capacity check |
| Alarm storm from repeated churn | Repeated short-lived unauthenticated sessions | Alarm invocations and row writes rise with attempts | DO quota and availability | Per-series unauthenticated cap; earliest-deadline coalescing; observe usage before activation | Keep production endpoint disabled |
| Alarm reconciliation race | Concurrent socket lifecycle callbacks | Later deadline overwrites earlier one | Delayed cleanup | Serialized reconciliation and concurrency regression test | Fail closed and retain earliest known deadline |
| Synthetic test mistaken for production proof | Harness has no external origin/provider | No public DNS/TLS/101 evidence | False production acceptance | Keep evidence categories separate | Stage 1 remains unaccepted |

## Verification

- [x] Test added to existing Node proof suite.
- [ ] Exact-head GitHub Actions run: pending after push.
- [ ] Cloudflare deployed alarm behavior: intentionally not run; no deployment/resource activation.
- [ ] Production ingress: separate proxy contract and no-alarm guard; no production origin is established.
- [ ] Provider-connected WSS and Android E2E: not established.

## Stage acceptance

This batch improves quota evidence for the isolated synthetic Durable Object proof only. It does not add a Stage 1 acceptance point, does not complete WebSocket Production, and does not authorize Gate 10 or Stage 2.

No Workers Paid activation, paid product, Cloudflare deployment, Vercel deployment, billing change, provider activation, market alert, Scanner Pair, indicator implementation, or APK release was performed.
