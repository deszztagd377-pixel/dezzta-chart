# DEZZTA CHART — Stage Status Batch 146: Cloudflare ingress credential-query hardening

**Cut-off:** 1 December 2026, 17:54 WIB (10:54 UTC)  
**Delivery target:** 24 December 2026 — 23 calendar days remaining  
**Repository:** `deszztagd377-pixel/dezzta-chart`  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**PR:** [#18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18) — OPEN, unmerged  
**Exact current PR head:** `ca13734813153cd16e29bfd22b4365a6111f0fbe`  
**Exact-head Automated Tests:** [#46631227239](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46631227239) — SUCCESS, terminal; 45/45 steps

---

## 1. Work delivered in this batch

A production-ingress security hardening change was made on the existing work branch. The Worker now rejects credential-bearing query parameter names before proxying a request upstream. Rejected names are case-insensitive and include:

- `ticket`
- `token`
- `access_token`
- `id_token`
- `authorization`
- `api_key` / `apikey`
- `firebase_token`

The Worker returns HTTP 400 with the bounded response `credentials_in_query_not_allowed`. Non-secret routing identity such as `seriesKey` remains supported.

This aligns the edge ingress with the existing DEZZTA browser client: it constructs the WebSocket URL with the canonical `seriesKey`, then sends the short-lived ticket in the WebSocket authentication message. The ticket is not required in the URL.

**Files changed:**
- `cloudflare/production-ingress/worker.mjs`
- `cloudflare/production-ingress/worker.node-test.mjs`
- `cloudflare/production-ingress/worker.miniflare-test.mjs`

No production resource was deployed or changed. No credentials or provider keys were accessed. No paid service was used.

## 2. Exact validation evidence

Final exact-head run:
- Run ID: `46631227239`
- Commit SHA: `ca13734813153cd16e29bfd22b4365a6111f0fbe`
- Terminal result: **SUCCESS**
- Job: Test and Build
- Completed steps: **45/45**
- Final cleanup step: completed successfully

Relevant workflow checks:
- Cloudflare production WebSocket ingress proxy contract — SUCCESS.
- Synthetic Cloudflare Worker proof — SUCCESS.
- Cloudflare Durable Object hibernation, alarms and isolation suite — SUCCESS.
- Cloudflare Tunnel Compose validation — SUCCESS.
- Frontend unit tests — SUCCESS.
- Frontend production build — SUCCESS.
- Backend tests — SUCCESS.
- Container smoke/security steps and final cleanup — SUCCESS.

The ingress tests cover:
1. credential-bearing query rejection, including mixed-case names;
2. acceptance of the non-secret `seriesKey` query;
3. HTTP ticket request forwarding with Authorization header and body preservation;
4. removal of spoofable proxy headers and cookies;
5. WebSocket handshake forwarding through the pinned local workerd/Miniflare runtime;
6. bidirectional WebSocket frame exchange through a service-bound origin fixture;
7. fail-closed behavior when the configured origin is unavailable.

**Evidence boundary:** this is a local workerd/Miniflare transport and contract test. The origin fixture is intentionally synthetic. It is not a public Cloudflare endpoint and does not prove Firebase owner-project acceptance, live provider data, or physical Android behavior.

An intermediate commit workflow ran before the matching test-file update had reached the branch head and did not pass its then-current legacy query fixture. The final commit includes the implementation and aligned tests; the exact final-head run above completed successfully. Do not attribute the final result to an earlier SHA.

## 3. Six parallel WebSocket work lanes — reconciled

| Lane | Repository evidence | Live acceptance |
|---|---|---|
| A. Browser transport and URL contract | 🟢 Client URL contains canonical series identity; ticket sent in auth frame; reconnect/heartbeat/replay tests pass | 🟢🟡 Public WSS and Android WebView lifecycle not yet tested |
| B. Identity and ticket security | 🟢 FastAPI verifier/ticket/entitlement source and CI fixtures; ingress now rejects credential query strings | 🟢🟡 Real Firebase project, revocation and entitlement E2E pending |
| C. Cloudflare ingress | 🟢 Production proxy contract, query validation, header allowlist, workerd handshake/frame fixture pass | 🟢🟡 No production origin or public application WSS route |
| D. Durable events, ACK and recovery | 🟢 Synthetic DO schema, replay, lease, receipt and hibernation tests pass | 🟢🟡 Production store, owner-host recovery and ACK acceptance pending; ACK stays disabled |
| E. Provider data provenance | 🟢 Event/protocol contracts and synthetic provenance labeling are present | 🟢🟡 No approved zero-incremental-cost live provider feed or redistribution-rights evidence |
| F. Android and operations | 🟢 Frontend lifecycle source and APK CI tooling are present | 🟢🟡 Physical-device lifecycle, release artifact, backups, monitoring and recovery drill pending |

These lanes are separate engineering dimensions; their green repository tests must not be converted into a claim that the production service is live.

## 4. Cloudflare Free-tier capacity guardrails

Current official Cloudflare documentation lists these relevant Workers Free / SQLite Durable Objects Free limits:

- Workers: 100,000 requests/day; 10 ms CPU per invocation; 128 MB memory.
- Durable Objects: 100,000 requests/day; 13,000 GB-s/day; 5 million SQL row reads/day; 100,000 SQL row writes/day; 5 GB SQLite storage across the account.
- Durable Object incoming WebSocket messages use a 20:1 request-billing ratio for compute requests. Outgoing WebSocket messages and incoming WebSocket protocol ping frames are not charged as requests. Application text messages are not protocol ping frames and must be included in the request model.
- Hibernation is the recommended WebSocket server model because connected clients can remain connected while the Durable Object is evicted from memory, avoiding idle duration charges when eligible.

Official sources:
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/
- Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- WebSocket hibernation: https://developers.cloudflare.com/durable-objects/best-practices/websockets/

### Illustrative request budget

The current browser defaults are a 20-second application heartbeat and a 10-second ACK batch interval. If every such message reaches a Durable Object:

- Heartbeat messages per client-day: 86,400 / 20 = 4,320.
- ACK messages per client-day: 86,400 / 10 = 8,640.
- Combined incoming application messages: 12,960.
- At the documented 20:1 billing ratio: approximately 648 request-equivalents per continuously active client-day, before connection setup, auth/ticket calls, provider events, alarms, RPC calls and other account workloads.

This is an upper-bound planning scenario, not measured usage. Actual counts depend on whether the protocol emits ACKs continuously, whether server-side app heartbeats are enabled, and how messages are routed to the Durable Object.

A prior synthetic proof schema also illustrates why SQL write budgets require careful modelling: if each 10-second ACK causes two row writes (receipt plus lease) and each 20-second heartbeat causes one lease write, that would be 21,600 SQL row writes per continuously active client-series per day. At 100,000 row writes/day, the arithmetic ceiling would be 4.62 such client-series before event inserts, compaction, alarms and all other workloads. This is a deliberately conservative scenario based on stated assumptions, not a measured production limit or capacity promise.

**Engineering decision:** do not activate production ACK until the real Worker/DO design has measured SQL read/write counts, request equivalents, GB-s duration and storage growth. Keep graceful backpressure and hard quota stop behavior. No paid overage, billing switch or auto-upgrade is authorized.

## 5. Hosting architecture decision

The existing production-ingress Worker is an origin proxy and still needs a reachable HTTPS origin. The connected account inventory previously showed no application Durable Object namespace, no named Tunnel and no DNS zone. The owner also has no PC/always-on backend host.

Cloudflare Python Workers officially support FastAPI through an ASGI adapter. However, the current official FastAPI integration example demonstrates HTTP routes and does not establish that the full DEZZTA FastAPI WebSocket path and all of its dependencies run unchanged. Therefore, direct FastAPI porting is not accepted without a dedicated ASGI WebSocket runtime proof and dependency compatibility audit.

For a no-domain Cloudflare design, a native Worker plus SQLite-backed Durable Object remains the primary investigation path. It must preserve Firebase signature, issuer, audience, expiry, revocation and entitlement semantics; canonical series binding; one-time ticket consumption; snapshot/replay; event integrity; and consumer receipt fencing. A token signature-only check is not an acceptable substitute.

## 6. Stage and gate accounting

| Area | Status | Accounting |
|---|---|---|
| Synthetic WSS lifetime POC | 🟢 CLOSED | 270.167 seconds, 28 pong, normal close; do not reopen |
| Isolated Vercel POC | 🟢 CLOSED within documented scope | READY and HTTP checks; not the application WSS endpoint |
| Cloudflare ingress source/contract | 🟢 | Exact-head tests pass |
| Application production WSS | 🟢🟡 | No public application endpoint or real provider feed |
| Stage 1 | 🟢🟡 | 30/40 provisional (75%); no points awarded by this batch |
| Gate 10 | 🔵 gated | 0/10 validated; keep closed until Stage 1 40/40 and explicit authorization |
| Stages 2–6 | 🔵 gated | Not started/authorized; no indicator implementation |

Stage 1 criteria still open: **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39**. This batch does not close owner-side Firebase, public WSS, persistence, or Android acceptance.

## 7. Governance and next execution

- PR #18 remains OPEN and unmerged. No merge was performed.
- App repository `main` was not modified.
- No Vercel deployment was created.
- No Cloudflare resource, namespace, route, secret, Tunnel or DNS record was mutated.
- The cancelled 10-minute recurring automation remains cancelled.
- No indicator or Scanner Pair work was started.
- Final APK release remains reserved for Stage 6.
- ZERO COST remains a hard constraint.

Next engineering sequence:
1. Build a dedicated Cloudflare-native Worker/DO adapter against the existing DEZZTA ticket and series contract.
2. Prove Firebase revocation and entitlement semantics with the real owner project without weakening checks.
3. Implement durable provider-event ingress and replay/receipt persistence with measured quota accounting.
4. Run the exact browser client against the candidate Worker using real handshake, snapshot, replay and reconnect behavior.
5. Run Android WebView lifecycle tests on the owner device.
6. Reconcile the remaining Stage 1 acceptance criteria; only then request Gate 10 validation.

**Deadline:** 23 calendar days remain from 1 December to 24 December 2026. This target is high-risk because production identity, live data rights, hosting and Android acceptance are still external dependencies. Parallel engineering reduces code-path latency; it cannot manufacture owner-side evidence or free capacity beyond Cloudflare's published quotas.
