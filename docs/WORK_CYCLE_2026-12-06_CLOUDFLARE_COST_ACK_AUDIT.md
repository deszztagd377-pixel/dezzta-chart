# DEZZTA CHART — Work Cycle 2026-12-06
## Cloudflare Free-Quota, Production ACK, Origin/TLS and Red-Team Audit

**Branch:** `phase-2/market-data-foundation`  
**Base head inspected:** `238783f868fa88ae69f6771e5a22b64ca6c661e0`  
**Scope:** Stage 1 WebSocket only. No production deployment, paid plan, account mutation, provider subscription, or APK release.  
**Policy:** Workers Paid OFF; paid services OFF; WebSocket and Seconds Timeframes remain independent and default OFF.

## 1. Verified branch and CI baseline

The latest branch head before this work cycle was `238783f868fa88ae69f6771e5a22b64ca6c661e0`. The following workflows completed successfully on that exact head:

- Automated Tests: [47600605722](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47600605722) — SUCCESS.
- CodeQL: [47600605771](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47600605771) — SUCCESS.
- OCI ARM64 Image Readiness: [47600605717](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47600605717) — SUCCESS.
- Full Git History Secret Audit: [47600605723](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47600605723) — SUCCESS.

The Docker image remediation was already included in the tested source ancestor `fe9c65124aad5473d499e9eb5fd08b146390b70a`; this cycle does not repeat that source change.

## 2. Source audit — verified facts and corrections

### 2.1 Production settings and ticket storage

Direct inspection of `backend/app/config.py` and `backend/app/main.py` establishes:

- `Settings.__post_init__` rejects production configuration without `REDIS_URL`.
- Production Redis must use `rediss://` and include ACL username and password.
- Production requires `FIREBASE_PROJECT_ID`.
- Production rejects Databento API credentials and provider-enable flags under the project's ZERO MONEY policy.
- When no guard is injected, `create_app()` constructs `RedisSharedGuard` from the required production Redis configuration.

Therefore the earlier shorthand claim that a valid production configuration could silently select `InMemoryWebSocketTicketStore` merely because no Redis guard was injected is inaccurate. The in-memory fallback is reachable for non-production configurations; it is not the normal valid production path. Keep the explicit fail-closed checks and do not weaken production Settings validation.

### 2.2 Origin, TLS and multi-user tests already exist

The backend test suite already contains:
- Rejection of an Origin outside the configured allowlist.
- Rejection of browser Origin when the allowlist is empty.
- Acceptance of a non-browser client without an Origin header, followed by authentication.
- A local Uvicorn HTTPS/WSS integration test using an ephemeral test CA.
- HTTPS ticket issuance, one-use ticket authentication, ticket renewal and heartbeat.
- Two authenticated users sharing the local WSS service with independent subscription cleanup.
- Rejection of a disallowed Origin before WebSocket upgrade.
- Rejection of an untrusted TLS CA.

These tests are meaningful local transport integration evidence. They are **not** proof of a public production hostname, public certificate lifecycle, live Firebase project, Android WebView behavior, or a deployed Cloudflare service.

Origin is not authentication. A non-browser client can forge an Origin header; Firebase-backed identity and one-use ticket validation remain mandatory.

### 2.3 Production ACK gap — current exact behavior

Observed source behavior:

- `src/services/ohlcvWebSocketClient.ts` sends `market_data.ack` only after the server advertises `consumerAckProtocolVersion: 1`.
- The client ACK frame currently contains protocol version, per-connection sequence, and event digest.
- `backend/app/ohlcv_stream.py` creates generation-scoped SHA-256 event digests. Live stream sequence numbers are assigned per subscription; durable cursors are global.
- Replay frames are re-attested with the current subscription generation and replay sequence.
- The FastAPI `market_data.status` response does not advertise ACK protocol v1.
- The FastAPI receive loop accepts heartbeat and authentication-renewal control messages; it has no production `market_data.ack` commit handler.
- A compliant client therefore does not send ACK frames to the current FastAPI route. A manually supplied unsupported ACK frame is rejected and the connection closes.

This is an intentional fail-closed compatibility state, not completed production ACK.

The SQLite source outbox uses a fixed bounded retention window. Its write path advances `retention_floor` and deletes older rows after the configured global window is exceeded. That mechanism does not currently consult a mobile-client ACK receipt. The client can be required to resnapshot when its cursor is older than the retained replay floor.

Do not advertise ACK v1 until the server has:
1. A bounded delivered-event ledger for each active connection, binding generation, sequence, global cursor and exact digest.
2. Strict validation that ACK is not ahead of delivered data, does not regress, belongs to the current authenticated principal/series/session, and matches the delivered digest.
3. A durable, atomic, idempotent receipt commit with a stable server-generated consumer/session identity.
4. Explicit expiry/release semantics so dead clients cannot pin state indefinitely.
5. A documented distinction between client ACK receipts and the source-publisher relay checkpoint. They are separate consumers and must not be conflated.
6. Concurrency, reconnect, stale-session, replay/resnapshot, storage outage and restart tests.
7. Exact-head CI for backend and frontend together.

### 2.4 New regression guard

This work cycle adds a backend integration test that:
- Verifies the FastAPI status frame does not advertise ACK v1.
- Completes an authenticated exact-series subscription and receives a snapshot.
- Sends a forged/unsupported ACK frame.
- Verifies the server closes the connection with policy code 1008.

Purpose: prevent a future status/capability mismatch from accidentally enabling a client protocol that the server cannot durably honor. This test deliberately preserves the current safe OFF state; it does not claim ACK implementation.

## 3. Cloudflare official quota research

Sources reviewed on 6 December 2026:

- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/
- Durable Objects WebSocket hibernation: https://developers.cloudflare.com/durable-objects/examples/websocket-hibernation-server/
- Durable Objects WebSocket best practices: https://developers.cloudflare.com/durable-objects/best-practices/websockets/

### 3.1 Free-plan limits relevant to this architecture

The official Durable Objects developer pricing page currently lists:

| Meter | Workers Free included allowance |
|---|---:|
| Durable Object requests | 100,000/day |
| Durable Object active duration | 13,000 GB-s/day |
| SQLite rows read | 5,000,000/day |
| SQLite rows written | 100,000/day |
| SQLite stored data | 5 GB total |

Workers Free separately lists 100,000 requests/day, 10 ms CPU per invocation, and 128 MB memory.

**Source discrepancy:** Cloudflare's marketing product page has surfaced a 50-million/day SQL-read figure, while the current developer pricing documentation lists 5 million/day. For engineering safety this work cycle uses the lower developer-doc value (5 million/day), not the more generous marketing-page number. Recheck the official developer pricing page before any future deployment.

On Workers Free, exceeding a free Durable Objects limit causes further operations of that type to fail; it does not grant unlimited free capacity. Workers Free request exhaustion can return Error 1027. These are service-availability failures, not permission to enable Workers Paid.

### 3.2 WebSocket billing behavior

Cloudflare's Durable Objects pricing documentation states:

- A WebSocket connection establishment is a request.
- Outgoing WebSocket messages are not charged as requests.
- Incoming WebSocket protocol-level ping frames are not charged as requests.
- Incoming application WebSocket messages use a 20:1 request billing ratio.
- The WebSocket Hibernation API can avoid duration charges while a Durable Object is idle and eligible to hibernate.
- Hibernation is for a Durable Object acting as the WebSocket server. Outgoing WebSocket client connections are not hibernatable.

The current DEZZTA client sends the literal text frame `ping` every 20 seconds by default. This is an application-level message, not an RFC WebSocket control ping. If that client were connected directly to a Durable Object, the frame would be counted under the incoming-message 20:1 rule.

### 3.3 Quantitative upper-bound model

Assume one active WebSocket series per client, connected 24 hours/day, and no market events, ACKs, reconnects or other requests except the current 20-second text heartbeat.

- Heartbeats per connection/day: (86,400 / 20 = 4,320).
- Durable Object request equivalents: (4,320 / 20 = 216) per connection/day.
- 100 always-active connections: (21,600) DO request equivalents/day, before connection creation, subscription, ticket/renewal calls, alarms, or market messages.
- Theoretical request-only ceiling: (100,000 / 216 approx 462) connections. This is **not** a safe capacity target; other work consumes the same quota.

For ACK writes, assume one SQLite row write per ACK and a constant stream of new events:

- At a 10-second ACK batch interval: (86,400 / 10 = 8,640) writes per active series/day. 11 series use 95,040 writes/day; 12 use 103,680 and exceed the 100,000/day included row-write quota.
- At a 30-second interval: 2,880 writes per series/day. 34 series use 97,920 writes/day; 35 use 100,800 and exceed the allowance.

These are conservative upper-bound scenarios, not measured usage. Actual writes may be lower when no events arrive, but one ACK may also cause multiple SQL row writes. A production budget must reserve headroom for tickets, leases, event records, alarms, migrations and cleanup.

For duration, an always-active 128 MB Durable Object would consume:
(86,400 	ext{ seconds} 	imes 0.125 	ext{ GB} = 10,800 	ext{ GB-s/day}).
That is about 83.1% of the 13,000 GB-s/day allowance for one continuously active object. Two such objects would require 21,600 GB-s/day and exceed the Free allowance. Hibernation can reduce server-side idle duration, but an outbound upstream WebSocket client connection prevents relying on that saving.

### 3.4 Zero-cost decision

Cloudflare Workers + SQLite-backed Durable Objects remain the preferred **architecture candidate** for the WebSocket edge, because the current proof code already tests Durable Object state, replay, ACK, receipts and hibernation in local workerd.

It is not yet approved for production deployment. Before that:
- Keep `workers_dev: false`, `preview_urls: false`, and proof mode synthetic-only.
- Do not enable Workers Paid.
- Do not deploy a real endpoint merely to test.
- Add explicit daily application caps below provider free quotas, with headroom.
- Make quota exhaustion fail closed: disable new subscriptions and expose a stale/unavailable status, never silently switch to paid or synthetic data.
- Avoid a design that creates one always-on outbound upstream WebSocket per symbol/series.
- Re-evaluate heartbeat semantics before a Cloudflare DO client endpoint is selected.
- Verify the legal rights and recurring-zero-cost status of any actual market-data source before connecting it.

A provider's current Free tier is not a lifetime price guarantee. The only defensible guarantee inside this repository is to avoid enabling paid plans/services and to keep network/production switches OFF unless explicit limits and billing controls are verified.

## 4. Four-lane technical options comparison

Risk score: 1 = lower risk; 25 = higher risk. Difficulty: Low / Medium / High.

| Option | Pros | Cons | Risk / 25 | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| Cloudflare Worker + SQLite Durable Objects | Native WebSocket server, durable per-series coordination, hibernation, current synthetic proof exists | Strict daily quotas; SQL writes and duration can dominate; no real upstream source yet; hibernation cannot be assumed for outbound feed sockets | 15 | High | A lawful free feed exists, one bounded ingestion topology is proven, and quota headroom is measured |
| FastAPI + Redis TLS/AOF | Existing Python backend, tested Redis guard/replica/outbox components, local real-TLS WSS test exists | Needs an always-on, durable, recurring-$0 host and Redis; no such complete hosting arrangement has been verified | 21 | High | A genuinely free durable host and Redis topology become verifiable without card, trial conversion or paid overage |
| Device-local/offline-only mode | No server bill, works as DEMO/sample mode, minimal attack surface | Not a public multi-user real-time server; mobile OS process/background limits; cannot promise always-on exchange feed | 5 | Low | No legally usable recurring-free upstream/server can be established; transport remains OFF and sample data is labeled |

**Winning strategy:** keep Cloudflare as the preferred edge/coordination architecture, but do not deploy it yet. Close the source protocol and quota proof first. Keep FastAPI/container portable as the current tested backend; do not assume a free always-on host. If no lawful zero-cost feed and host meet the gates, Plan B is OFF/DEMO rather than a fake live service or a paid fallback.

## 5. Five principal pre-mortem failure modes

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Fallback |
|---|---|---|---|---|---|
| DO free quota exhausted | Heartbeat/ACK/SQL writes scale with active series | Rising daily DO request or row-write count | New connections or receipts stop working until quota reset | Per-day budget, lower-than-quota caps, hibernation, bounded ACK writes | Reject new sessions; mark stream unavailable; keep paid plan OFF |
| Duration quota consumed by upstream connection | DO acting as outgoing WebSocket client cannot hibernate | Persistent duration usage while no clients are active | DOs stop accepting useful work when allowance is exhausted | Avoid per-symbol outbound sockets; prove actual lifecycle in workerd and quota simulation | Disable upstream path and require offline/demo state |
| ACK capability mismatch | Client sends ACK without server durable commit | Client sees ACK timeout/rejection or server closes 1008 | Stream reconnect churn; false receipt confidence | Capability advertised only after server commit and exact-head tests; new regression test | ACK remains disabled; replay/resnapshot remains authoritative |
| Feed rights or source availability invalid | Public endpoint mistaken for unrestricted redistribution or guaranteed-free service | Terms, rate limits, or endpoint behavior change | Live data disabled or use becomes non-compliant | Review provider terms, quotas, source provenance and rights before integration | Keep live transport OFF; no synthetic substitution |
| Origin/TLS confused with identity | Origin is forgeable by non-browser clients or TLS endpoint misconfigured | Origin-only requests, certificate/hostname mismatch | Unauthorized access or service interception | Firebase verification, single-use tickets, TLS trust/hostname checks, per-account limits | Reject handshake and keep endpoint disabled |

## 6. Red-team review and patched assumptions

1. **Marketing quota vs developer quota:** use 5M SQL reads/day from the developer pricing page, not 50M marketing copy, until Cloudflare resolves the discrepancy.
2. **Heartbeat type:** current client uses text `ping`, so it is an application message. Do not count it as a free protocol-level ping.
3. **Hibernation:** hibernation applies to server-side Durable Object WebSockets; do not budget as if an outbound exchange connection can hibernate.
4. **Origin:** Origin allowlisting is not authentication. Native clients may omit Origin; they still need valid server-issued authentication.
5. **ACK:** local synthetic DO ACK tests do not prove FastAPI production ACK. The FastAPI capability remains OFF.
6. **CI:** workflow success proves the executed tests and scans on the tested commit; it does not prove public endpoint, live feed rights, account billing settings or Android device lifecycle.
7. **Lifetime zero-cost:** no provider can promise a free tier forever. The project can guarantee only its own policy: no paid plans, no trial conversion, no paid fallback, hard usage caps and OFF-by-default behavior.

No runtime code, account settings, billing, deployment, secrets or production credentials were changed in this audit.

## 7. Ordered execution and strict Definition of Done

1. **ACK server contract and durable receipt design.** DoD: connection-bound delivered ledger, exact digest/generation/cursor validation, authenticated stable identity, idempotent monotonic receipt, expiry/release and failure semantics are implemented and tested.
2. **Receipt and replay/retention separation.** DoD: document and test client receipt semantics separately from publisher relay checkpoint and outbox retention. No client ACK may silently authorize deletion of relay data.
3. **Cloudflare quota guard.** DoD: bounded per-day requests, SQL row reads/writes, active duration, connection count, messages and storage; quota exhaustion rejects new work before the provider limit.
4. **Source-provider gate.** DoD: official terms, data rights, rate limits, recurring price, always-on behavior and source freshness are verified; otherwise no provider integration.
5. **Production runtime composition.** DoD: real Firebase Admin verification, Redis TLS/ACL/AOF or Cloudflare durable identity, public endpoint architecture, secret custody and restart recovery are proven.
6. **Android lifecycle.** DoD: owner device install and tests for foreground/background, process death, network handover, reconnect, switch OFF/ON and stale-data labels.
7. **Gate 10.** DoD: every Stage 1 criterion has exact source/test/device/host evidence; only then may Stage 1 be marked 100% and the owner may approve Stage 2.

**Plan B trigger:** if a recurring-free lawful market feed, public host and sufficient Cloudflare quota headroom cannot all be proven before deployment approval, production WebSocket stays OFF and DEZZTA CHART remains clearly labeled DEMO/offline. Never enable Workers Paid to mask quota exhaustion.

## 8. Stage and scope boundary

- Stage 1 remains OPEN; this audit does not close Gate 10.
- Stage 2 has not been started.
- No indicator implementation or development was performed.
- Scanner Pair remains deferred until the WebSocket/Stage 1 acceptance gates are complete; its eventual role remains educational volume, liquidity, footprint and metric interpretation, not deterministic market predictions.
- Final APK remains reserved for Stage 6.
- No Vercel deployment, Cloudflare deployment, Workers Paid activation, paid provider, alert system, or account billing mutation occurred.
