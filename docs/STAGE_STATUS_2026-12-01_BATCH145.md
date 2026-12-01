# DEZZTA CHART — Stage Status Batch 145: WebSocket Production Integration Reconciliation

**Cut-off:** 1 December 2026, 17:19 WIB (10:19 UTC)  
**Delivery target:** 24 December 2026  
**Remaining time:** 23 calendar days  
**Repository:** `deszztagd377-pixel/dezzta-chart`  
**Working branch:** `work/batch134-websocket-evidence-reconciliation`  
**PR:** [#18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18) — OPEN, unmerged  
**Current PR head:** `f011e70449b382f4fd23e36f3dffc753915af2e7`  
**Latest completed application CI source SHA:** `6e2c181593f969dcda7bc1dc26161fe7bf20c8e3`  
**Latest completed CI:** [Automated Tests #46615941679](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46615941679) — SUCCESS, 45/45 steps

---

## 1. Executive decision

The synthetic Cloudflare WSS lifetime POC remains **CLOSED**. It is not reopened and is not part of the remaining production integration work.

The current focus is the actual DEZZTA market-data WebSocket integration. The repository contains substantial FastAPI and browser-client protocol implementation plus Cloudflare Worker/Durable Object synthetic proof code. The application production path is **not yet accepted**: there is no deployed application WSS endpoint, no live provider ingress, and no owner-side Firebase/production persistence/physical Android E2E evidence.

This status update records a multi-lane source and evidence audit. It does not award Stage 1 points, validate Gate 10, enable live data, deploy Cloudflare resources, or merge PR #18.

## 2. Exact CI evidence and tested-source boundary

Workflow #46615941679:
- Terminal conclusion: SUCCESS.
- Job: Test and Build.
- 45/45 numbered steps completed successfully.
- The job included frontend tests/build and secret scans, backend tests, dedicated Redis TLS CA/hostname fixture, Cloudflare production-ingress proxy contract test, synthetic Worker proof, pinned workerd/Miniflare tests, Durable Object tests, isolated FastAPI WebSocket POC, container smoke tests, dependency audits and Android release-tooling tests.

The run's actual `head_sha` is `6e2c181593f969dcda7bc1dc26161fe7bf20c8e3`. The current PR head is `f011e70449b382f4fd23e36f3dffc753915af2e7`, four commits ahead. The intervening commits are:
- `5e31a06c630c3eafac3281ac96f75a6abbbcd6ab` — Stage 144 status documentation.
- `fb4a5ced22665bcc80247f7095f22d0df766efab` — synthetic WSS POC closure documentation.
- `c10284742d51a1fc6904401892f3e5492b44b4e3` — isolated Vercel POC entrypoint declaration.
- `f011e70449b382f4fd23e36f3dffc753915af2e7` — isolated Vercel POC FastAPI dependency declaration.

The intervening changes do not modify the DEZZTA application WebSocket runtime source. However, CI #46615941679 must be attributed to SHA `6e2c181...`, not relabelled as a run on `f011e704...`. The final two commits concern the isolated Vercel POC, whose deployment is now closed within its documented scope.

## 3. Five parallel WebSocket engineering lanes

### Lane A — Browser client and protocol state machine

**Inspected:** `src/services/ohlcvWebSocketClient.ts`, frontend tests and the Cloudflare/client gap matrix.

Repository implementation includes:
- HTTPS-to-WSS URL construction for production.
- HTTPS Firebase-token-to-short-lived-ticket flow.
- Bounded handshake and heartbeat timeouts.
- Ticket renewal with fresh identity token.
- Snapshot/watermark validation, replay cursor handling and sequence-gap protection.
- Bounded reconnect with jitter and terminal close-code handling.
- Optional consumer ACK negotiation only when the server advertises protocol v1.

**Evidence status:** 🟢 source and CI test evidence. 🟢🟡 real public Cloudflare-to-browser transport and physical Android lifecycle remain unverified.

### Lane B — FastAPI identity, ticket and entitlement

**Inspected:** `backend/app/main.py`, `backend/app/identity.py`, `backend/app/websocket_tickets.py`, `backend/app/ohlcv_ticket_identity.py`.

Repository implementation includes Firebase Admin ID-token verification with `check_revoked=True`, strict canonical series identity binding, short-lived one-time ticket semantics, and entitlement checks in the existing FastAPI path.

**Boundary:** these source controls are not a live owner Firebase project acceptance. A native Cloudflare Worker cannot simply assume Firebase Admin SDK or the current Python verifier is portable. Revocation, disabled-account and entitlement grant/revoke semantics must remain intact.

**Evidence status:** 🟢 source/fixture evidence. 🟢🟡 owner Firebase E2E and a supported Cloudflare identity adapter remain open.

### Lane C — Cloudflare ingress, Worker and Durable Object

**Inspected:** `cloudflare/production-ingress/worker.mjs`, `cloudflare/proof/worker.mjs`, `cloudflare/proof/worker.durable-object.runtime.mjs`, `cloudflare/wrangler.jsonc`, and Cloudflare account inventory documented in the hosting ADR.

Findings:
- The production-ingress Worker is an origin proxy. It requires a configured HTTPS origin and intentionally rejects loopback, private, workers.dev and invalid origins. No application FastAPI origin is currently established.
- The proof Worker/Durable Object implements meaningful handshake, ticket, snapshot, replay, sequence, lease and receipt mechanics, but is explicitly synthetic-only and hard-codes a synthetic proof subject. It is not a production identity adapter or live market-data ingress.
- Existing Wrangler configuration has `workers_dev=false`; the synthetic proof is not a public application endpoint.
- Account inventory recorded a workers.dev subdomain, two existing Worker scripts, zero application Durable Object namespaces, zero named Tunnels and zero DNS zones. Existing scripts are the runner relay and synthetic lifetime probe, not the application ingress.

**Decision:** keep Cloudflare as the target platform, but do not deploy the synthetic proof as production and do not deploy the origin proxy without a reachable owner-controlled origin. The next implementation slice must adapt the production identity/ticket/data contract to a Cloudflare-native Worker + SQLite-backed Durable Object design, then test the exact candidate runtime locally before any deployment decision.

**Evidence status:** 🟢🟡 local/synthetic Worker and DO protocol tests. Production public WSS and edge-to-real-origin acceptance remain open.

### Lane D — Durable events, Redis, ACK and recovery

**Inspected:** backend Redis configuration, shared guard, ticket/lease/replay/receipt code, Worker Durable Object SQLite schema and CI fixtures.

Verified repository/CI evidence includes:
- Dedicated Redis TLS CA and hostname enforcement fixture.
- Redis ACL/AOF persistence and container restart smoke test.
- Synthetic Worker Durable Object schema, lease, replay, receipt and compaction tests.
- ACK is opt-in and the repository guard keeps `WEBSOCKET_CONSUMER_ACK_ENABLED=false` until target-environment acceptance.

**Boundary:** CI fixtures do not prove an owner-controlled persistent production store, cross-instance ticket consume, actual quota headroom, backup/restore or eviction recovery under the target deployment.

**Evidence status:** 🟢 CI/fixture evidence. 🟢🟡 production persistence, backup/restore and quota-backed soak remain open.

### Lane E — Provider event ingress and real data provenance

The current production settings intentionally disable paid market-data credentials and provider access under the zero-cost rule. The Cloudflare proof emits synthetic fixture events only. No live exchange/provider event is connected to the application WSS path.

**Decision:** do not label synthetic events as real market data. Before enabling a provider, document a genuinely zero-incremental-cost source, its redistribution/display rights, rate limits, symbol mapping, session behavior and data provenance. No paid provider or billing path is authorized.

**Evidence status:** 🟢🟡 event schema and synthetic transport tests exist; live provider ingress and zero-cost data-rights acceptance remain open.

### Lane F — Android lifecycle, APK and operations

The frontend contains browser lifecycle/reconnect handling. The Android workflow is a manual CI pipeline for a frontend-only debug APK with provenance/signature/checksum checks; its existence and script tests are not proof that an APK has been built, installed or passed device tests.

Physical acceptance still needs actual Android tests for background/foreground, process recreation, Wi-Fi/mobile handover, token/ticket renewal, reconnect and replay. Operations acceptance also needs quota telemetry, alerting, backup/restore and incident/rollback drill.

**Evidence status:** 🟢 source/tooling checks. 🟢🟡 actual APK artifact, device E2E and operations drills remain open.

## 4. Stage and gate accounting — no score inflation

| Area | Status | Evidence/accounting | Decision |
|---|---|---|---|
| Synthetic WSS lifetime POC | 🟢 CLOSED | 270.167 sec, 28 pong, normal close; accepted in Batch 145 history | Do not reopen or repeat |
| Vercel isolated POC deployment | 🟢 CLOSED within scope | READY; `/` and `/health` HTTP 200; synthetic-only | Not the app WSS endpoint |
| Repository WebSocket components | 🟢 | CI/fixture and source evidence on stated SHA | Continue production adapter work |
| Application production WSS | 🟢🟡 | No deployed app endpoint or real handshake evidence | OPEN |
| Firebase owner identity/entitlement E2E | 🟢🟡 | Source implementation; no owner-project E2E | OPEN |
| Durable production state/ACK/recovery | 🟢🟡 | CI fixtures; no target-host acceptance | OPEN; ACK remains disabled |
| Android/device and operations acceptance | 🟢🟡 | Source/tooling; no current APK/device evidence | OPEN |
| Stage 1 | 🟢🟡 | **30/40 provisional (75%)** | Ten owner-evidence criteria remain open |
| Gate 10 | 🔵 gated | **0/10 validated; closed pending Stage 1 40/40 and owner authorization** | Do not validate yet |
| Stages 2–6 | 🔵 gated | Not started/authorized | Preserve stage order; no indicators |

Stage 1 open criteria remain: **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39**. This audit does not substitute repository CI for owner-side acceptance evidence.

## 5. Immediate engineering sequence

The next code-bearing work should be split into independent, reviewable changes on the same work branch:

1. **Cloudflare contract adapter:** define a production-only message and route contract that contains no synthetic fixture subject, hard-coded instrument, fake candles or implicit auth bypass.
2. **Firebase identity adapter:** prove signature, issuer, audience, expiry, revocation and disabled-user semantics without weakening the existing FastAPI security policy.
3. **Durable Object persistence adapter:** transactional ticket consume, series generation, event log, bounded replay, receipt/lease fencing, retention and restart/eviction behavior.
4. **Client contract compatibility:** shared contract tests for ticket, auth, subscribe, snapshot, update digest, heartbeat, renewal, ACK, close and reconnect.
5. **Quota/operations harness:** hard admission limits, request/message/SQL/GB-s accounting, backpressure and no-paid-overage safeguards.
6. **Android/CI acceptance:** keep the mobile lifecycle matrix and APK provenance workflow ready; execute physical-device acceptance at the appropriate gate.

Do not combine these into one unreviewable change. Run independent local tests in parallel, then one exact-head CI run after integration. Do not leave a running workflow unattended.

## 6. Zero-cost and deployment controls

- No paid Cloudflare overages, paid Redis, paid market-data provider, paid domain, paid monitoring or paid runner.
- No new Vercel deployment for routine testing; preserve existing usage headroom.
- No Cloudflare Worker, Durable Object namespace, Tunnel, DNS, secret or route mutation in this batch.
- No production traffic routed to the synthetic proof Worker.
- No production ACK enablement until target persistence/recovery is accepted.
- No final APK publication before Stage 6.
- No indicator or Scanner Pair development before its authorized stage.
- The 10-minute recurring automation remains cancelled.
- App repository `main` remains untouched; PR #18 remains open and unmerged.

## 7. Schedule arithmetic and risk

From 1 December to 24 December 2026 is **23 calendar days**. The target covers all six stages and APK delivery, not Stage 1 alone.

The date is a constrained objective, not a guarantee. The current critical path is: Cloudflare production adapter proof → real Firebase identity/entitlement → durable production event/receipt state → public WSS/client E2E → remaining Stage 1 owner evidence → explicit Gate 10 authorization/validation → Stages 2–5 → Stage 6 APK/device acceptance.

Parallel work can reduce engineering latency, but cannot replace owner-controlled identity, data rights, persistent hosting or physical-device evidence. The zero-cost constraint and security acceptance criteria take priority over a deadline-driven false green.

## 8. Evidence links

- PR #18: https://github.com/deszztagd377-pixel/dezzta-chart/pull/18
- CI #46615941679 (exact SHA 6e2c181...): https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46615941679
- Current PR head: https://github.com/deszztagd377-pixel/dezzta-chart/commit/f011e70449b382f4fd23e36f3dffc753915af2e7
- Previous status Batch 144: https://github.com/deszztagd377-pixel/dezzta-chart/blob/work/batch134-websocket-evidence-reconciliation/docs/STAGE_STATUS_2026-12-01_BATCH144.md
- WebSocket gap matrix: https://github.com/deszztagd377-pixel/dezzta-chart/blob/work/batch134-websocket-evidence-reconciliation/docs/WEBSOCKET_CLIENT_CLOUDFLARE_PRODUCTION_GAP_MATRIX_2026-11-30.md
- Zero-cost hosting ADR: https://github.com/deszztagd377-pixel/dezzta-chart/blob/work/batch134-websocket-evidence-reconciliation/docs/ADR_2026-11-30_ZERO_COST_NO_DOMAIN_WEBSOCKET_HOSTING.md

---

**Status semantics:** 🟢 = exact source/CI/readback evidence verified for the stated scope; 🟢🟡 = meaningful implementation evidence exists but production/owner acceptance remains open; 🔵 = intentionally gated. A green status never means a production claim that has not been tested.
