# Batch 132 — Cloudflare Workers, zero-cost capacity, and PR integration audit (2 December 2026)

## Scope and change control
Five independent workstreams were inspected: backend WebSocket security, frontend transport timing, Cloudflare account/deployment inventory, Cloudflare Free-tier capacity, and Git branch integration. This batch made no application-source, workflow, secret, deployment, DNS, Tunnel, Durable Object namespace, PR metadata, merge, rebase, force-push, or default-branch changes. The findings below are read-only evidence and engineering calculations.

## 1. Backend WebSocket security — 🟢 SOURCE/TEST EVIDENCE
- The ticket endpoint requires a verified Firebase Bearer identity.
- Production tickets require a canonical OHLCV series and canonical instrument ID. The series digest is bound to the single-use ticket.
- The WebSocket route checks the ticket against the same Origin and series digest, rechecks series entitlement before subscription, and revalidates entitlement during the live session.
- The repository includes allowlisted-Origin rejection, exact-Origin ticket binding, cross-Origin replay rejection, same-Origin renewal, entitlement-revocation, and 1s-ticket/5s-subscription mismatch tests.
- The existing local TLS WebSocket integration test exercises ticket authentication, Origin policy, and multi-user heartbeat behavior. This is CI/local-runtime evidence, not Android WebView or public production acceptance.

## 2. Frontend transport — 🟢 SOURCE/TEST EVIDENCE
- `src/services/ohlcvWebSocketClient.ts` defaults to a 20,000 ms heartbeat and a 10,000 ms durable-ACK batch interval.
- The client validates the event digest before applying updates, defers durable cursor advancement until ACK confirmation, and only enables ACK when the server advertises the protocol.
- The supervisor waits for the authoritative close event before reconnecting and cancels pending identity-token requests when stopped.
- These properties are covered by repository tests; they do not establish an Android device acceptance run.

## 3. Cloudflare live account inventory — 🟢 ACCOUNT CONFIGURATION VERIFIED; CHART DATA PATH NOT DEPLOYED
Read-only Cloudflare API inventory on 2 December returned:
- Account Workers subdomain: `deszztagd377`.
- Worker scripts: `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`.
- Both scripts have workers.dev subdomains enabled.
- The WSS lifetime probe has a deployment record created 30 November 2026, with version `b31bf1d5-0ee2-4ef0-9721-8860f4af320a` receiving 100% traffic.
- Custom Worker domains: 0.
- DNS zones: 0.
- Named Cloudflare Tunnels: 0.
- Durable Object namespaces: 0.

The WSS probe is a deployed, stateless synthetic ping/pong endpoint on the workers.dev platform. It is not the DEZZTA chart backend, does not authenticate Firebase users, does not access a real market-data provider, and does not persist durable replay/ACK receipts. The expected workers.dev hostname follows the account subdomain and Worker name, but this audit did not complete an external HTTP/WebSocket request against it. The 270-second same-socket test is therefore not accepted as passed.

This supersedes Batch 131's overly broad phrase that no public WSS hostname exists: a workers.dev probe endpoint is configured and deployed; a production chart-data WSS endpoint is not established.

## 4. WSS lifetime probe — 🟢 DEPLOYED; ACCEPTANCE HARNESS NEEDS HARDENING
Inspection of the deployed `dezzta-chart-wss-lifetime-probe` script found:
- The browser page increments its pong count for every JSON frame of type `pong`, without verifying that the returned sequence equals the outstanding ping sequence or rejecting duplicate/out-of-order responses.
- The 270-second completion condition is elapsed time >= 270,000 ms and pong count >= 25. It does not enforce a deadline for each heartbeat response.
- If the pong count stays below 25, the page can continue pinging without reaching a bounded terminal result.
- Consequently, the page is useful as a basic transport smoke probe, but its current PASS condition is not strong enough to certify every 10-second heartbeat was answered correctly.

Required harness acceptance before using it as production evidence: exact sequence matching, duplicate/out-of-order rejection, a bounded pong deadline, a terminal timeout result, and a complete 270-second same-socket record. No probe result is claimed in this batch.

## 5. Cloudflare Free-tier capacity — 🟢 OFFICIAL LIMITS VERIFIED; CURRENT DO MODEL EXCEEDS FREE WRITE BUDGET
Official Cloudflare documentation states:
- Workers Free: 100,000 requests/day, 10 ms CPU per HTTP request, 128 MB memory.
- Durable Objects Free: 100,000 requests/day, 13,000 GB-s/day, SQLite storage up to 5 GB.
- SQLite-backed Durable Objects Free: 100,000 rows written/day and 5 million rows read/day.
- Each Durable Object `setAlarm()` is billed as one row written; deletes also count as writes.
- Incoming WebSocket messages use a 20:1 request billing ratio; outgoing WebSocket messages and native WebSocket protocol pings are not charged as requests. DEZZTA's JSON application-level ping is an incoming WebSocket message, not a native protocol ping.

Official references:
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/

### Reproducible write-budget calculation from current repository source
Current client defaults:
- ACK batch interval: 10 seconds → 86,400 / 10 = **8,640 ACKs/day**.
- JSON heartbeat interval: 20 seconds → 86,400 / 20 = **4,320 heartbeats/day**.

Current synthetic Durable Object source:
- Each newly accepted canonical event inserts one `series_events` row and updates one `series_state` row: **2 row writes/event**.
- A normal new ACK updates/inserts `consumer_receipts` and updates `required_consumers`: **2 row writes/ACK**.
- Each ACK then schedules the lease alarm: **1 additional row write/ACK**.
- Each JSON heartbeat renews `required_consumers` and schedules the lease alarm: **2 row writes/heartbeat**.

At a conservative floor of one new 1-second OHLCV event per second:
- Market-data event persistence: 86,400 × 2 = **172,800 rows/day**.
- ACK persistence and alarm: 8,640 × 3 = **25,920 rows/day**.
- Heartbeat lease renewal and alarm: 4,320 × 2 = **8,640 rows/day**.
- **Total modeled writes: 207,360 rows/day**, before connection registration/release, snapshot state, retention/compaction, migrations, and other consumers.

The Workers Free SQLite-backed Durable Objects write allowance is 100,000 rows/day. The current synthetic DO design therefore consumes about **2.07× the daily write allowance for one continuously active 1-second series and one consumer** under this stated cadence. If the event path emits more than one update per second, consumption increases. Even an optimistic one-write-per-market-event variant would be 86,400 + 34,560 = **120,960 rows/day**, still above the allowance.

This is a source-derived capacity model, not measured account usage. It establishes that the current DO proof must not be promoted to production on the Free tier as-is. Redesign options include reducing durable writes through batching/coalescing, avoiding per-message alarm writes, changing the event high-water persistence model, or using an existing owner-controlled durable backend. Each option requires a new transactional correctness proof and tests. Do not create a namespace or deploy this design until the revised budget has headroom.

## 6. PR/branch integration — 🟢 STATE VERIFIED; SOURCE INTEGRATION HELD
- PR #13 remains OPEN, unmerged, and GitHub reports `mergeable=false`.
- Active branch: `work/batch95-websocket-ack-protocol`.
- Comparison against `phase-2/market-data-foundation`: **325 commits ahead / 16 behind**, status `diverged`.
- PR currently changes **79 files**.
- The 16 commits on the base branch since the merge base touch 18 files; **17 paths overlap** with PR-changed files. Overlaps include `backend/app/main.py`, `backend/app/ohlcv_stream.py`, Cloudflare Worker/DO runtime and tests, frontend stream protocol/client and tests, CI workflows, `PROJECT_STATUS.md`, and the Stage 1 matrix.
- This is an integration boundary, not permission to merge or rebase. No integration operation was performed. Source changes on the current PR branch are held until the incoming base changes can be reconciled without discarding either side's work.

## Stage and schedule
- Stage 1: **30/40 provisional (75%)**, unchanged.
- WebSocket source protocol/security: repository implementation and regression evidence present.
- Synthetic WSS probe: deployed on workers.dev, but 270-second acceptance is not completed and its PASS criteria need hardening.
- Production chart WSS: not established.
- Cloudflare DO production path: current write model exceeds the Free-tier write allowance at the 1-second baseline; no namespace exists.
- Gate 10: **0/10; closed**.
- Stage 2: not authorized. Indicator implementation and Scanner Pair remain out of scope.
- Deadline: 24 December 2026; **22 calendar days remain** from 2 December.

## Status key
- 🟢 Repository source or account configuration directly verified.
- 🟢🟡 Implementation exists, but production/device acceptance or quota-safe deployment is not yet proven.
- No stage acceptance points are added by this audit. No status is promoted based on a synthetic endpoint or CI badge alone.

## Decision
Keep the current FastAPI WebSocket protocol as the application contract. Do not replace it with the present Cloudflare DO proof: its free-tier write budget is insufficient for the stated 1-second stream and ACK cadence. Keep the deployed Worker as a synthetic transport probe only. Before further source changes on PR #13, reconcile the 16 incoming base commits and 17 overlapping paths. Preserve ZERO COST, keep Gate 10 closed, and do not cross the Stage 2 authorization boundary.
