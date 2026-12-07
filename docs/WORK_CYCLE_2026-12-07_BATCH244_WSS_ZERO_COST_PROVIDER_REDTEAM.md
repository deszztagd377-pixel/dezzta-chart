# Batch 244 — WebSocket Zero-Cost Red-Team and Provider Reality Check

**Date:** 7 December 2026  
**Base/source head:** `101dbe37a85cb0ab662119763d29d043e3cfdee2`  
**Code PR:** [#30 — ingress CPU/subrequest caps](https://github.com/deszztagd377-pixel/dezzta-chart/pull/30)  
**Exact-head workflow:** [47769572775 — Automated Tests](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47769572775)

## 1. Exact-head verification

PR #30 head `101dbe37a85cb0ab662119763d29d043e3cfdee2` completed Automated Tests successfully: 53/53 job steps completed, conclusion SUCCESS.

Objective evidence extracted from the completed job:
- Production ingress Node contract suite: 11/11 passed.
- Wrangler manifest contract suite: 3/3 passed; assertions include `limits.cpu_ms = 10` and `limits.subrequests = 1`.
- Local Miniflare/workerd production-ingress + synthetic Worker tests: 43/43 passed. The output includes an actual workerd WebSocket handshake and bidirectional frame test through a service-bound **synthetic** origin.
- Backend test suite: 1,606 passed, 1 skipped, 6 warnings.
- Backend container smoke: health endpoint, Redis ACL authentication, AOF persistence across restart, fail-closed Redis outage behavior, reconnection, non-root UID/GID, volume ownership, SQLite integrity/restart persistence, and HTTP rate-limit rejection were checked.
- Trivy artifact `container-vulnerability-reports.zip` was downloaded and parsed. Exact image `dezzta-chart-backend:ci`, Alpine 3.24.4, had zero OS-package and zero Python-package vulnerability records in the exported report. This is scoped to that image and scan configuration.

These results establish source/contract and local runtime behavior. They do **not** establish a public production endpoint, a production market-data provider, or account-wide billing safety.

## 2. Batch 243 ingress hardening accepted

The production ingress manifest pins CPU to 10 ms and outbound subrequests to one per invocation. The Worker has one explicit upstream fetch and uses manual redirect handling. The origin parser accepts only default HTTPS port semantics: explicit `:443` normalizes to the default port; non-default ports are rejected.

These are per-invocation ceilings. `subrequests = 1` does not cap inbound daily requests. `cpu_ms = 10` equals the documented Workers Free CPU ceiling; it is not extra headroom and does not guarantee every request finishes below the ceiling.

## 3. Corrected account quota model

Cloudflare documents Workers Free at 100,000 inbound requests/day, 10 ms CPU per HTTP request, 50 subrequests per invocation, and Error 1027 when the daily request quota is exceeded. Cloudflare also documents that the WebSocket connection counts as a request at the initial Upgrade; subsequent frames on the established connection are not additional Worker requests.

DEZZTA's production route map includes both `POST /v1/auth/websocket-ticket` and `GET /ws/market-data`. The ticket is consumed using an atomic Redis GET-then-DEL Lua script, so a new connection requires a fresh ticket. When both routes pass through the same Cloudflare Worker, a successful new WebSocket session therefore costs at least two inbound Worker requests: one ticket POST plus one Upgrade.

Assuming one fresh connection every five minutes per active session (288 connections/session/day):

| Active sessions | Ticket + Upgrade requests/day | Share of 100,000/day |
|---:|---:|---:|
| 50 | 28,800 | 28.8% |
| 86 | 49,536 | 49.536% |
| 100 | 57,600 | 57.6% |
| 173 | 99,648 | 99.648% |
| 174 | 100,224 | 100.224% |
| 500 | 288,000 | 288% |

At 500 sessions reconnecting every 30 minutes, the same minimum is 48,000 requests/day. These are scenario calculations, not measured traffic.

**Correction to Batch 243's earlier table:** that table counted only Upgrade requests and explicitly excluded ticket POSTs. It is not the full connection-flow budget. The two-request model above supersedes it for the ticket-authenticated production flow.

A 50,000/day planning envelope would correspond to at most 86 active sessions at a five-minute reconnect interval **before** health checks, other API calls, other Workers, or any unrelated account traffic. The 100,000/day quota is account-wide, not reserved for this Worker. The public `workers.dev` endpoint also means unsolicited requests can consume quota even when the request is rejected by route policy. No edge-wide daily counter or account-level reservation has been proven.

Therefore:
- Do not use a fixed aggressive reconnect loop.
- Android client must use bounded exponential backoff with jitter and stop retrying when the owner-controlled server switch is OFF.
- A 500-connection backend limit is not permission for 500 clients to reconnect every five minutes under Workers Free.
- Do not treat `subrequests = 1` as protection against the 100,000/day inbound quota.
- Actual account usage remains unverified; billing/account audit was intentionally not changed in this batch.

Official sources:
- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/) — Free limits, Error 1027, CPU and subrequest configuration.
- [Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) — WebSocket request accounting.

## 4. Real-provider conflict with ZERO COST

The repository's current market-data adapter is Databento for CME futures (`GLBX.MDP3`). Production `Settings` explicitly rejects any `DATABENTO_API_KEY`, `DATABENTO_LIVE_ENABLED`, or `DATABENTO_HISTORICAL_ENABLED` under the ZERO MONEY policy. This is fail-closed and must not be weakened.

Additional source-level facts:
- `backend/app/databento_sources.py` labels its SDK wrapper API surface UNVERIFIED and states it has never been executed against the real SDK or real credentials.
- `backend/requirements-dev.txt` includes the Databento SDK, while production `backend/requirements.txt` does not install it.
- CI uses fixtures/mocks and does not prove a real Databento live session.

Databento's official pricing page currently lists Standard at US$199/month for live access; live data also carries exchange licensing requirements. The advertised $125 new-account credits are for historical data and expire after six months; they are not permanent free live-data access. Databento's own service comparison states historical/delayed data is usage-based while live data is subscription/licensing based.

Sources:
- [Databento pricing](https://databento.com/pricing/)
- [Databento Quickstart — service pricing comparison](https://databento.com/docs/quickstart)
- [Databento Live data guide](https://databento.com/docs/portal/live-data)

**Decision:** do not activate Databento or insert its key. Under the current CME futures scope, no verified permanently-free live provider has been established. This is a hard acceptance blocker for the user's requirement of a real live provider and permanent zero cost. A local synthetic workerd test cannot substitute for real market data.

## 5. Existing WebSocket work not repeated

- Owner-controlled WebSocket Server ON/OFF already uses shared Redis state, revisioning, and Firebase owner identity checks. Ticket issuance and handshake are blocked when the switch is OFF.
- Seconds timeframes have a separate opt-in switch and allowlist; default is OFF. Existing tests cover default-off and invalid/inconsistent configuration.
- Bounded-send/lease-refresh protection is already present on the current parent branch. Current route code has 13 guarded send call sites, one direct `websocket.send_json` inside the helper, and an AST test asserting the current route's 13 guarded call sites. PR #27's older target-branch version had 17 call sites because its route differed; do not copy it blindly or rerun its already-passed code suite.
- No duplicate implementation of these already-present features was added in this batch.

## 6. Branch and release safety

- PR #30 is open, draft, mergeable, and based on the latest parent tip. No merge or deployment was performed.
- PR #29 was closed as superseded; it was not merged.
- No Cloudflare Worker invocation/deployment, DNS/tunnel/zone mutation, Vercel deployment, paid service activation, billing change, provider subscription, or APK release occurred.

## 7. Acceptance status

| Gate | Status | Evidence / remaining condition |
|---|---|---|
| Ingress origin-port validation | GREEN | Exact-head Node contract suite passed |
| Per-invocation CPU/subrequest caps | GREEN | Exact-head Wrangler contract suite 3/3 passed |
| Local Cloudflare WebSocket proxy | GREEN — LOCAL ONLY | workerd synthetic handshake + bidirectional frames passed |
| Public HTTPS/WSS + HTTP 101 through deployed Cloudflare | OPEN | No deployment/public endpoint accepted |
| Real live provider frames | BLOCKED BY ZERO-COST CONSTRAINT | Databento live is paid; no verified free CME live provider |
| Android reconnect/backoff + Origin E2E | LOCKED | Requires a publicly accepted production origin |
| Stage 1 / Gate 10 | NOT CLOSED | All six production acceptance conditions are not satisfied |
| Stage 2–6 / Scanner Pair / final APK | LOCKED | No stage advancement or final APK before Stage 1 and Gate 10 acceptance |

## 8. Next execution order

1. Keep PR #30 draft until source integration review; do not deploy it merely to obtain a public test.
2. Continue zero-cost origin discovery and inspect whether a Cloudflare-native production backend can meet existing Redis, Firebase, persistence, and runtime requirements without paid products. No rewrite or resource creation without a verified free-quota model.
3. Resolve the data-source contradiction: retain CME futures only if a legally usable, genuinely free live source is verified; otherwise the product data scope must be reconsidered before any provider code is enabled.
4. Only after a real public origin and real provider exist, run public TLS/WSS handshake, HTTP 101, bidirectional live frames, auth/ticket replay, reconnect/replay, and Android Origin/lifecycle tests.
5. Validate Gate 10 only after WebSocket Production reaches all acceptance criteria.

**No false production-green claim:** local runtime proof is green; public production WSS and real-provider acceptance remain open.