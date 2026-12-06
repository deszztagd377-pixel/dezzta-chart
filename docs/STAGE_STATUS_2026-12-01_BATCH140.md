# DEZZTA CHART — Batch 140 Cloudflare Inventory and WebSocket Production Boundary

**Cut-off:** 1 December 2026  
**Target:** 24 December 2026  
**Time remaining:** 23 calendar days  
**Repository:** `deszztagd377-pixel/dezzta-chart`  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**Branch HEAD:** `084eafbbd75dfa83d4c5b6eaa5774f30f5b474ec`  
**PR:** [#18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18) — OPEN, unmerged  
**Last tested code SHA:** `a1911d013075e37e3367a66a9863129853bfe9de`  
**CI:** [Automated Tests #46599864275](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46599864275) — terminal SUCCESS, 45/45 steps

## 1. Executive decision

The repository's current WebSocket implementation and local runtime proof have substantial automated evidence. The production WebSocket is **not accepted** because the connected Cloudflare account currently has no application Durable Object namespace, no named Tunnel, no DNS zone, and no proven public FastAPI origin. The existing production-ingress Worker is an origin proxy; it cannot serve the application by itself without a valid origin.

This batch performs a fresh read-only Cloudflare inventory and reconciles the five engineering workstreams. It does not create resources, deploy code, modify secrets, enable provider ingestion, or claim production readiness.

## 2. Exact evidence and attribution

| Evidence | Result | Interpretation |
|---|---|---|
| Branch readback | `084eafbbd75dfa83d4c5b6eaa5774f30f5b474ec` | Current branch head |
| PR #18 readback | OPEN, unmerged | No merge performed |
| CI run #46599864275 | SUCCESS | Run is tied to code SHA `a1911d0...`, not the later documentation-only branch head |
| Test and Build job | 45/45 steps completed; 45/45 successful | Each step summary was independently read |
| FastAPI WebSocket POC | 17/17 unittest cases passed | Isolated POC scope only |
| Backend suite | 1,522 passed, 1 skipped, 6 warnings | Broad suite; TLS integration was separately run in its dedicated fixture |
| Cloudflare ingress | Local workerd HTTP and WebSocket proxy contract tests passed | Not a public deployment |
| Synthetic Worker/DO | Local workerd and Durable Object runtime steps passed | Not a production application namespace |
| Android tooling | Host preflight and immutable preview-publisher tests passed | Not a physical-device WSS test or final APK |

The documentation-only commit after the tested code SHA does not change runtime source. No CI run is attributed to the documentation-only commit unless GitHub reports one.

## 3. Fresh Cloudflare account inventory — read-only

The Cloudflare connection identity check succeeded. Read-only account API calls returned:

| Resource | Current inventory | Decision |
|---|---:|---|
| Worker scripts | 2 | Existing scripts are not the chart's application WSS service |
| Durable Object namespaces | 0 | No application DO namespace is provisioned |
| Named Cloudflare Tunnels | 0 | No Tunnel currently connects an owner-controlled origin |
| DNS zones | 0 | No custom-zone hostname is available in this account |
| Account workers.dev subdomain | `deszztagd377` | A subdomain identifier is present; it is not evidence of a production application route |

The two scripts are `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`. The first is a runner dispatch relay; the second is a synthetic lifetime probe. Neither is the chart's live market-data ingress.

This inventory is a read-only snapshot. It proves current account resource counts, not that resources can never be created. No resource was created or modified during this batch.

## 4. Five distinct engineering workstreams

### A. Cloudflare ingress and transport

**Verified:** `cloudflare/production-ingress/worker.mjs` exposes only the health, ticket-exchange, and market-data WebSocket paths; validates method and WebSocket upgrade; rejects missing/invalid origin configuration; prevents proxy loops; uses an explicit upstream request-header allowlist; and uses manual redirect handling. The exact tested code SHA passed the local workerd HTTP and bidirectional WebSocket proxy contract.

**Not established:** a valid production origin, public application route, production DNS/Tunnel, deployed WSS handshake, and browser-to-owner-origin session.

**Decision:** keep this Worker as an origin-proxy candidate. Do not publish it as the application endpoint while `PRODUCTION_ORIGIN_URL` and owner-origin acceptance are absent.

### B. Synthetic Cloudflare Worker and Durable Object proof

**Verified:** the pinned local workerd proof and Durable Object runtime test steps completed successfully. The proof is explicitly synthetic-only and uses a fixed synthetic subject and synthetic market-data contract.

**Not established:** an owner-controlled application DO namespace, live Firebase identity, real entitlement store, production provider ingress, and a deployed public WSS route.

**Decision:** do not relabel the proof Worker as production or connect the app to its synthetic data.

### C. Backend identity, entitlement, ticket, replay and ACK

**Verified by source and CI scope:** the FastAPI identity verifier calls Firebase Admin with `check_revoked=True`; the entitlement store is deny-by-default and keyed by verified subject plus canonical instrument UUID; the ticket module defines a 90-second, single-use ticket contract; the backend suite and isolated Redis TLS fixture completed in CI.

**Not established:** owner Firebase project E2E for valid/expired/revoked identities, real entitlement allow/deny and revocation, owner-host Redis TLS/ACL/persistence, and cross-service restart/replay/ACK acceptance.

**Decision:** preserve FastAPI as the contract owner unless a separately tested adapter proves exact parity. Do not duplicate or weaken authentication, revocation, entitlement, ticket, or receipt checks in a new Worker.

### D. Client, frontend and Android lifecycle

**Verified:** frontend tests/build and secret scans completed; source has bounded ticket exchange, heartbeat, reconnect, renewal and stream lifecycle handling; Android host preflight and preview-publisher tests completed.

**Not established:** a public authenticated WSS session on the Android device, app background/foreground and process recreation, network handover, and physical-device recovery from the durable cursor.

**Decision:** no final APK or device acceptance is claimed. Final release packaging remains Stage 6.

### E. Reliability, cost, operations and release governance

**Verified:** CI completed backend/container smoke, synthetic SQLite outbox and metrics benchmarks, image scan/report export, dependency audit and secret scanning. No Vercel deployment or Cloudflare resource mutation occurred in this batch.

**Not established:** owner-host load/soak, measured account-wide quotas, alert delivery, backup/restore, incident drill, and production rollback.

**Decision:** retain hard quota stop conditions. A green CI result is not a production capacity guarantee.

## 5. Why production WSS cannot honestly be marked complete yet

Two deployment paths remain technically possible, but neither is currently accepted:

1. **Cloudflare Worker proxy → FastAPI origin.** The Worker source and local proxy test exist, but no public origin, named Tunnel, DNS zone or owner-host acceptance is present in the account inventory.
2. **Cloudflare-native Worker + SQLite-backed Durable Object.** This removes the requirement for a separate origin for the socket runtime, but it still needs a production-grade adapter for the existing Firebase revocation, entitlement, ticket, canonical series, snapshot, replay, ACK, receipt and recovery contracts. The account currently has no application DO namespace, and the synthetic proof is not that adapter.

A raw WebSocket echo or successful 101 handshake is transport evidence, not market-data production acceptance. The application contract also requires identity, entitlement, canonical series binding, durable event persistence, replay, ACK/receipt integrity and restart recovery.

## 6. Zero-cost and capacity constraints

Official Cloudflare documentation currently lists the Workers Free plan at 100,000 requests/day and 10 ms CPU time per HTTP request. Durable Objects Free currently lists 100,000 requests/day and 13,000 GB-s/day; WebSocket application messages are part of DO request accounting. These are finite quotas, not unlimited hosting.

The client application heartbeat is a text message, not a protocol-level WebSocket ping. A 20-second interval is 4,320 incoming application messages per continuously connected client per day. If the applicable 20:1 incoming-message accounting is used, this is about 216 request-equivalents per client per day before ACKs, reconnects, alarms, ticket HTTP requests, internal RPC and other account traffic. This arithmetic is a planning upper bound only; it is not a safe connection capacity or a deployment approval.

No paid overage, plan upgrade, custom domain, paid provider, or paid monitoring is authorized. No deployment is performed by this batch.

## 7. Current stage and acceptance ledger

| Work item | Status | Evidence boundary |
|---|---|---|
| Exact tested repository CI | 🟢 | Run #46599864275, 45/45 steps on code SHA `a1911d0...` |
| FastAPI POC automated suite | 🟢 | 17/17 isolated unittest cases |
| Local Cloudflare ingress proxy contract | 🟢 | Local workerd test only |
| Synthetic Worker / DO runtime | 🟢 | Synthetic local runtime only |
| Public production WSS | 🟢🟡 | Architecture/source exists; live public endpoint not established |
| Firebase revocation and entitlement E2E | 🟢🟡 | Source/test seams exist; owner-project E2E absent |
| Owner-host Redis and durable recovery | 🟢🟡 | CI fixture evidence; owner-host acceptance absent |
| Android physical-device lifecycle | 🟢🟡 | Client/tooling evidence; device WSS acceptance absent |
| Stage 1 | 🟢🟡 **30/40 provisional** | Criteria 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39 still require owner-controlled evidence |
| Gate 10 | 🔵 **0/10 — closed** | Must wait for Stage 1 40/40 and explicit owner authorization |
| Stages 2–6 | 🔵 | Not started/authorized under the agreed gate |
| Final APK | 🔵 | Reserved for Stage 6 |
| Indicators and Scanner Pair | 🔵 | Explicitly deferred to their authorized stages |

Status semantics: 🟢 means the exact stated test or readback is directly verified. 🟢🟡 means source or automated evidence exists but the acceptance boundary is incomplete. 🔵 means intentionally gated or not started. These colors do not imply a production service is online.

## 8. Next execution sequence

1. Keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false` and provider ingestion disabled.
2. Complete a source-to-contract adapter review: compare Worker ticket, identity, entitlement, series, replay, ACK and close semantics against the current FastAPI contract; add no parallel implementation until parity requirements are enumerated.
3. Select one topology only after a no-charge quota and owner-host availability review. Do not create a namespace, Tunnel, DNS route or deploy without a verified free-tier budget and owner change approval.
4. Obtain the owner-controlled environment evidence required by the production acceptance runbook: Firebase project E2E, Redis host, public WSS, Android lifecycle, restore and operations.
5. Close all ten Stage 1 owner-evidence criteria to reach 40/40. Only then request Gate 10 validation and explicit Stage 2 approval.
6. Continue Stages 2–6 in order; final APK remains Stage 6.

## 9. Governance

- PR #18 remains open and unmerged.
- Application repository `main` remains untouched.
- No Vercel deployment, Cloudflare resource creation/update, DNS/Tunnel mutation, paid service, or provider activation occurred.
- The 10-minute interval remains canceled. No autonomous/background execution is claimed.
- No indicators, Scanner Pair, or final APK were developed in this batch.

## 10. Primary references

- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers WebSocket API: https://developers.cloudflare.com/workers/examples/websockets/
- Cloudflare Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Firebase ID token verification: https://firebase.google.com/docs/auth/admin/verify-id-tokens
- Firebase session revocation: https://firebase.google.com/docs/auth/admin/manage-sessions
