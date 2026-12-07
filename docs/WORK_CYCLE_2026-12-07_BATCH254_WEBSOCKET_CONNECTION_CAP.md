# Batch 254 — WebSocket Connection Ceiling Integrated into Stage 1

**Date:** 7 December 2026  
**Target branch:** `work/batch134-websocket-evidence-reconciliation`  
**Integration PR:** [#35](https://github.com/deszztagd377-pixel/dezzta-chart/pull/35) — merged  
**Integrated source commit:** `fd2135d87d96e268e9c2c4ccdb0245196fce64b3`  
**Exact post-merge CI:** [Run 47808628138](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47808628138) — terminal SUCCESS, 47/47 steps.

## Delivered source changes

- Backend `Settings` defaults: 10 concurrent WebSocket connections globally and 1 per account.
- Environment defaults: `WEBSOCKET_CONNECTION_LIMIT_GLOBAL=10`, `WEBSOCKET_CONNECTION_LIMIT_PER_ACCOUNT=1`.
- `Settings` rejects values above the project ceiling, including values parsed from environment configuration.
- `RedisSharedGuard` independently defaults to 10/1 and rejects constructor overrides above 10/1. The limit is therefore enforced at both configuration and shared-admission boundaries.
- Existing FastAPI startup wiring passes the validated Settings values into RedisSharedGuard.
- Tests cover defaults and over-cap rejection in both Settings and RedisSharedGuard.
- Vercel Git deployment is disabled for the temporary integration branch.

## Exact validation evidence

The exact integration commit `fd2135d...` completed the repository workflow successfully: 47/47 reported steps, no failed steps.

Backend test evidence:
- 1,576 passed.
- 1 skipped: the generic Redis TLS integration test is conditionally skipped because `REDIS_TEST_URL` is not configured. This skip is not represented as a pass.
- 6 warnings.
- All four new cap regression tests passed:
  - Settings rejects global 11.
  - Settings rejects per-account 2.
  - Settings defaults to 10/1.
  - RedisSharedGuard rejects over-cap values and defaults to 10/1.

Other relevant checks in the same exact-head workflow:
- Dedicated Redis TLS fixture step completed successfully; the fixture used a CA-validated TLS connection and exercised Redis persistence across restart.
- Backend container smoke passed health, Redis ACL authentication, AOF persistence across restart, fail-closed behavior during Redis outage, backend reconnection, non-root execution, persistent-volume ownership, SQLite integrity/restart persistence, and HTTP rate-limit rejection.
- Backend dependency audit reported no known vulnerabilities.
- Gitleaks, frontend dependency audit, frontend tests/build, ingress contract tests, synthetic Worker/workerd tests, and container scan/report steps completed successfully.

The workflow validates repository code and isolated CI fixtures. It does **not** prove a deployed public DEZZTA WSS endpoint, HTTP 101 against production, genuine provider frames, live Firebase revocation, production Redis recovery, Android physical-device lifecycle, or account-wide zero-cost billing.

## Stage and operational status

| Work item | Status | Boundary |
|---|---|---|
| Global WebSocket cap 10 / per-account cap 1 | GREEN | Integrated source + exact post-merge tests |
| Server Master ON/OFF | GREEN — source/CI scope | Existing implementation; not re-audited as new work in this batch |
| Seconds timeframe ON/OFF separation | GREEN — source/config scope | Independent switch; default OFF and allowlist empty |
| Public production WSS origin + handshake 101 | NOT ACCEPTED | No live production endpoint evidence |
| Compatible recurring-$0 provider with required rights | NOT ACCEPTED | No candidate currently passes the complete scope/cost/rights gate |
| Live Firebase owner/revocation E2E | OPEN | Production identity proof absent |
| Production Redis durability/recovery + Android E2E | OPEN | Target-environment evidence absent |
| WebSocket Production / Stage 1 | OPEN | Not 100% accepted |
| Gate 10 | LOCKED | 0/10 accepted |
| Stages 2–6 / final APK | LOCKED | Stage order preserved |
| Scanner Pair | DEFERRED | Educational-only scope; implementation waits for WebSocket 100% |

## Zero-cost and deployment record

- No Workers Paid activation.
- No paid provider activation.
- No Cloudflare deployment, route, Tunnel, Durable Object, or new resource creation.
- No billing or plan mutation; billing-read issue remains untouched.
- No Vercel deployment was initiated; integration branch has Vercel deployment suppression.
- No APK release and no Scanner Pair implementation.

## Next critical path

1. Continue selective PR #20 source reconciliation; do not bulk-merge the divergent branch.
2. Keep production Server Master OFF, second-based intervals OFF, consumer ACK disabled, and paid provider credentials absent.
3. Obtain a genuinely reachable owner-controlled WSS origin and an eligible recurring-$0 provider with explicit app display rights before any deployment.
4. Prove public WSS 101, genuine provider-frame provenance, Firebase owner/revocation, Redis durability/recovery, mobile lifecycle, reconnect/soak, and measured quota headroom.
5. Only after all WebSocket production acceptance criteria are proven, close Stage 1 at 100% and validate Gate 10.

**Deadline arithmetic:** 17 calendar days remained from 7 December to the 24 December 2026 target. The target remains active; it is not a guarantee that can override missing external prerequisites.
