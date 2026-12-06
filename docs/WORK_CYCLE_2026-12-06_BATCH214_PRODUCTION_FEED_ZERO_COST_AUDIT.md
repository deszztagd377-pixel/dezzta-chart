# DEZZTA CHART — Batch 214 Production Feed Feasibility & WSS Closure Audit

Date: 2026-12-06 (WIB)
Scope: targeted source audit after Batch 213; no code/runtime configuration changes.
Branch: `work/batch202-fastapi-redis-server-time-lease`

## Executive finding

The current backend source makes the production data-feed limitation explicit: production startup rejects any Databento API key or enabled Databento live/historical mode under the ZERO MONEY policy. The app's WebSocket can therefore have a valid authenticated transport while still having no real production market-data provider. A successful WebSocket handshake alone is not production market-data readiness.

This is a source-level finding, not a claim about the currently deployed FastAPI environment. Environment variable values and production process state were not read.

## Evidence inspected

### `backend/app/config.py`

- `databento_api_key` defaults to an empty string and is excluded from repr.
- `databento_live_enabled` defaults to false.
- `databento_historical_enabled` defaults to false.
- In production, Settings validation raises if the Databento key is present or either Databento mode is enabled. The exception text explicitly attributes the restriction to the ZERO MONEY policy.
- Production requires Redis URL, Firebase project ID, TLS scheme `rediss://`, Redis ACL username/password, and operator incident token.
- `provider_configured` only reports whether a Databento API key exists; it does not prove a live provider connection.

### `backend/app/main.py`

- The module header says provider OHLCV ingestion is optional and disabled unless explicitly configured.
- The backend imports Databento live and historical source adapters.
- The WebSocket status message describes an authenticated OHLCV subscription, and explicitly says no order-book stream is provided.
- The route has a deliberately named `offline-fixture` branch using an in-memory adapter. That fixture is not market data and must never be used as production proof.
- WebSocket ticket, Firebase identity, shared Redis capacity control, series entitlement, replay, and ACK checks exist in source, but production end-to-end execution has not been evidenced in this audit.

## Consequence for WSS Production

Separate these acceptance criteria:

1. Transport: TLS + WSS Upgrade HTTP 101.
2. Identity: verified Firebase principal and short-lived, single-use, subject/series-bound ticket.
3. Gateway: dedicated Cloudflare ingress forwarding the bidirectional session to FastAPI.
4. Feed: a real, authorized market-data source producing actual provider events.
5. Recovery: reconnect, durable replay, and bounded backpressure.
6. Client: Android runtime handshake, subscription, data receipt, and recovery.

A GREEN result in items 1–3 cannot be substituted for items 4–6.

## Zero-cost provider decision

No free provider is selected in this batch. A provider must be evaluated for:
- published no-cost terms with no trial-to-paid conversion;
- public/private WebSocket access conditions and rate limits;
- permitted redistribution/display inside a client app;
- supported asset classes and instrument coverage;
- actual bid/ask/order-book depth versus OHLCV-only data;
- connection, subscription, and message quotas;
- whether authentication, historical access, or production use requires payment.

Do not infer that a public WebSocket is free to redistribute commercially or that a free endpoint supports all instruments. Do not enable Databento or any paid provider. No provider key or secret was accessed.

## Architecture options compared

| Option | Advantages | Disadvantages | Risk (1–25) | Difficulty | Decision |
|---|---|---|---:|---|---|
| A. Keep transport and use offline fixture as feed | No provider spend; simple deterministic tests | Synthetic only; cannot satisfy live data acceptance | 25 | Low | Reject for production |
| B. Enable Databento | Existing adapter path and known market-data integration | Explicitly prohibited by current production ZERO MONEY guard; potential paid dependency | 25 | Medium | Reject |
| C. Add a separately reviewed no-cost public provider adapter | Can preserve provider abstraction and avoid paid feed if terms truly allow | Coverage, redistribution rights, quotas, stability and order-book availability are unproven | 12 | Medium–High | Selected investigation path; no implementation until terms and API contract are verified |
| D. Mark WSS transport-only and defer live feed | Honest scope and no provider billing exposure | Does not meet real market-data production goal | 7 | Low | Safe fallback if no eligible provider exists |

Risk scores are qualitative severity/likelihood estimates, not measured probabilities.

## Red-team: five critical failure modes

| Failure mode | Root cause | Early warning | Blast radius | Prevention | Plan B |
|---|---|---|---|---|---|
| Handshake mistaken for feed readiness | Acceptance test checks only HTTP 101 | Connected status but no provider event IDs/timestamps | Entire chart appears live while stale/empty | Require provider-origin event evidence | Keep feed status disconnected and label transport-only |
| Paid feed activated accidentally | Credentials or feature flags set in production | Unexpected provider env vars or usage | Billing exposure | Keep production guard; never inject paid credentials | Start without provider and disable feed |
| Free provider terms prohibit redistribution | Terms checked only for public endpoint | Terms mention display, redistribution, non-display, or commercial restrictions | Legal/operational shutdown | Review official terms before coding | Do not integrate that provider |
| Provider lacks required depth | API provides trades/OHLCV but not order book | No depth snapshots or incremental updates | Liquidity/Footprint feature invalid | Define data schema and capability matrix before adapter | Mark unavailable; never synthesize depth |
| Provider quota/reconnect storm | Unbounded subscriptions or reconnect loops | Rising connection attempts/message rate | Throttling and service instability | Shared subscription manager, jittered backoff, caps, circuit breaker | Disable feed globally and fall back to cached last-known data with stale label |

## Quantitative cost and quota model

For a provider stream with (N) instruments, (C) upstream connections, (r) messages/second/instrument, and average payload (b) bytes:

- inbound message rate: (M = N \times r);
- raw ingress bandwidth: (B = N \times r \times b) bytes/second;
- if one upstream connection multiplexes (S) instruments, minimum connections are (C = \lceil N/S \rceil);
- if clients each open independent provider sessions, upstream connections scale with client count and are unacceptable.

No numerical throughput claim is made because instrument count, provider limits, payload sizes, and target concurrency are not verified. A production load budget must use provider-published caps and measured payload distributions, not invented estimates.

Cloudflare Worker ingress should forward one client WebSocket session and avoid per-market-update Durable Object operations. Do not deploy or change usage model while account free-tier entitlement remains unverified.

## Execution sequence and definition of done

1. Provider eligibility research: official terms, API docs, no-trial/no-conversion terms, quotas, asset coverage and depth capabilities documented. Done only when redistribution and production display are explicitly permitted.
2. Adapter contract: normalized trade, quote, depth snapshot and incremental update schemas with source timestamps, sequence numbers, and stale-state semantics. Done only when schema and provider capabilities match.
3. Local provider contract tests: malformed messages, sequence gaps, duplicate updates, out-of-order timestamps, disconnect, reconnect, rate-limit response and empty subscriptions. Done only when deterministic tests cover each case.
4. Transport integration: provider events traverse FastAPI -> ingress -> authenticated client. Done only when event IDs and source timestamps are traceable end-to-end.
5. Cost gate: exact account plan, provider terms and usage ceilings independently verified. Done only when no paid plan, paid key, trial conversion, or uncapped usage is required.
6. Production proof: WSS 101 + authenticated ticket + real provider event + reconnect/replay + Android receipt. Done only when each is evidenced independently.

## Updated status ledger

| Area | Status |
|---|---|
| Existing CI run 47631406421 | GREEN — previously verified; not rerun |
| Existing Worker runner relay identification | GREEN — not production WSS |
| Existing synthetic lifetime probe identification | GREEN — synthetic-only |
| Backend production Databento guard source | GREEN — source-level guard confirmed |
| Production provider availability | [PERLU VERIFIKASI] — no eligible no-cost provider proven |
| Real provider market events | [PERLU VERIFIKASI] |
| Order-book depth stream | NOT PROVIDED by current WebSocket status contract |
| Dedicated production ingress | NOT PRESENT in Batch 213 live inventory |
| Production WSS HTTP 101 | [PERLU VERIFIKASI] |
| Firebase ticket + live route E2E | [PERLU VERIFIKASI] |
| Reconnect/replay through public ingress | [PERLU VERIFIKASI] |
| Android runtime | [PERLU VERIFIKASI] |
| Workers Free/Paid entitlement | [PERLU VERIFIKASI] |
| WSS Production 100% | LOCKED |
| Stage 1 40/40 | NOT ESTABLISHED |
| Gate 10 / Stage 2 | LOCKED |
| Scanner Pair | DEFERRED per sequencing rule |
| Final APK | Stage 6 only |

## Scope integrity

This batch performed targeted source inspection only. It did not change application code, provider credentials, environment variables, Cloudflare settings, DNS, billing, Worker deployments, Vercel deployments, or CI. It did not claim to have tested a live production provider. The concrete progress is identification of a production source-level guard that explains why the existing authenticated WebSocket implementation cannot, by itself, prove real market-data readiness.
