# DEZZTA CHART — Batch 152: Outbound WSS, Cloudflare Account, and Stage 1 Reconciliation

**Audit date:** 2 December 2026  
**Active application branch:** `work/batch134-websocket-evidence-reconciliation`  
**PR:** #18 — OPEN, unmerged; no merge authorized  
**Target:** 24 December 2026 — 22 calendar days remain  
**Scope:** read-only repository/account inspection plus documentation correction. No runtime source, cloud resource, billing, or deployment changes.

## 1. Executive result

The WebSocket source and synthetic runtime suites have substantial CI coverage, but the application does not yet have an accepted public production WSS path. The currently checked-in production-ingress Worker is a reverse proxy to a separately hosted HTTPS origin; the account inventory still contains no production ingress Worker, Durable Object namespace, Tunnel, or DNS zone. The synthetic proof remains explicitly disconnected from live providers.

A newly verified Cloudflare lifecycle constraint also changes the proposed architecture: outbound WebSockets from Durable Objects do not hibernate, and each outbound connection prevents eviction for at most 15 minutes. The earlier proposal to keep a permanent provider WebSocket inside a Durable Object is therefore not accepted as a 24/7 zero-cost design.

**No Stage 1 points are added by this audit. Stage 1 remains 30/40 provisional.**

## 2. Seven parallel workstreams

### A. Repository and CI evidence

<badge>🟢 VERIFIED</badge>

- PR #18 is still OPEN and unmerged.
- Current PR head at audit start: `3f9f16ac350e063004cc175a9baecba6946f1b8c`.
- The exact-head workflow lookup returned no workflow runs for that documentation head. Do not relabel an earlier source-commit run as exact-head CI.
- The previously recorded source commit `db9505013f0f5cd499a590c359aa8e46a0b21b92` has Automated Tests run #46813320664. The job was inspected directly: status `completed`, conclusion `success`, and all 45 test/build steps were terminal SUCCESS.
- The inspected steps include ingress contract tests, synthetic Worker tests, local workerd runtime, Durable Object tests, frontend tests/build, FastAPI WebSocket POC, Redis TLS fixture, backend tests, container smoke and security scans.
- No job from run #46813320664 remains running.

CI result is valid for the tested source commit and test objectives. It is not evidence of a public provider connection, live Firebase acceptance, account billing, or physical Android acceptance.

### B. Production-ingress source audit

<badge>🟢 VERIFIED</badge>

The checked-in `cloudflare/production-ingress/worker.mjs`:

- exposes only `/health`, `/v1/auth/websocket-ticket`, and `/ws/market-data`;
- requires a configured HTTPS `PRODUCTION_ORIGIN_URL`;
- rejects credential-bearing query parameters and unexpected upgrades;
- sanitizes forwarded headers before proxying;
- forwards the request to the configured origin with manual redirect handling.

This is a Worker-to-origin reverse proxy, not a self-contained provider connector. The checked-in Wrangler configuration declares a Worker script, but account inventory does not show that production ingress script deployed. The configured Worker still requires a reachable public origin. No production endpoint can be claimed from source files alone.

### C. Synthetic proof boundary

<badge>🟢 VERIFIED</badge>

The current `cloudflare/proof/worker.mjs` is explicitly documented as synthetic-only and not wired to FastAPI, Firebase, a market-data provider, or the UI. Its protocol status reports `providerConnected: false` and `liveProviderEnabled: false`. Its Durable Object tests prove local runtime behavior for the synthetic harness; they do not prove a real upstream provider connection.

### D. Cloudflare account inventory

<badge>🟢 VERIFIED — READ ONLY</badge>

A fresh read-only account inspection returned:

| Resource | Observed count / state |
|---|---|
| Worker scripts | 2 |
| Existing Worker names | `dezzta-chart-runner-relay`, `dezzta-chart-wss-lifetime-probe` |
| Existing Worker usage model | Both report `standard` |
| Durable Object namespaces | 0 |
| Cloudflare Tunnels | 0 |
| DNS zones | 0 |

The two listed Workers are not the application's production market-data ingress. No resource was created, updated, or deleted.

### E. Billing and zero-cost gate

<badge>🟢🟡 PARTIALLY VERIFIED</badge>

- The Cloudflare billing-profile and billing-history GET endpoints returned HTTP 403 because the connected integration lacks the accepted `billing:read` scope.
- The observed `usage_model=standard` for both existing Workers conflicts with the previously observed dashboard label “Workers Free — Active”.
- Effective account billing and current billable usage therefore remain NOT VERIFIED.
- Do not create a Durable Object namespace, deploy a new Worker, change usage model, enable billing, add a payment method, or create a paid resource to resolve this uncertainty.
- “Zero cost” remains a hard acceptance condition, not an assumption inferred from a dashboard label.

### F. Durable Object outbound WebSocket lifecycle correction

<badge>🟢 VERIFIED FROM OFFICIAL DOCUMENTATION</badge>

Cloudflare's current Durable Objects WebSocket documentation states:

- Hibernation is supported when the Durable Object acts as a WebSocket server for downstream clients.
- Outbound WebSockets do not hibernate.
- An active outbound connection prevents eviction for a maximum of 15 minutes per connection; after that, standard eviction rules resume even if the connection itself continues.

Official references:

1. Cloudflare, [Use WebSockets — Durable Objects](https://developers.cloudflare.com/durable-objects/best-practices/websockets/), see the outbound WebSocket and hibernation notes.
2. Cloudflare, [Outbound connections keep Durable Objects alive](https://developers.cloudflare.com/changelog/post/2026-06-19-outbound-connections-keep-dos-alive/), published 19 June 2026.

**Architecture decision:** do not use a permanently connected provider WebSocket inside a Durable Object as the assumed 24/7 zero-cost topology. The earlier GB-second arithmetic is a theoretical quota calculation, not measured runtime evidence and not a continuity guarantee.

Revised candidate order:

1. **Stateless Cloudflare Worker WSS proxy:** one app connection paired with one outbound provider WebSocket in the same Worker request lifecycle, with no Durable Object assumed. This still requires a pinned local workerd/Miniflare test for outbound connection, bidirectional frames, close propagation, reconnect, runtime updates, CPU and quota behavior.
2. **Android direct-to-provider WSS:** fallback if the stateless Worker path does not meet lifecycle or quota constraints. Provider access must be public, documented, lawful and genuinely free; private provider credentials must never be embedded in the APK.
3. **Durable Object:** reserve for bounded coordination and hibernatable downstream sockets when it does not need to own a permanently open upstream provider connection.

Documentation support is not a runtime test. None of these candidates is accepted as production-ready yet.

### G. Vercel and release discipline

<badge>🟢 VERIFIED — NO NEW DEPLOYMENT</badge>

- The linked Vercel team reports the Hobby plan and the projects `dezzta-chart` and `dezzta-chart-ws-poc`.
- No Vercel deployment was initiated during this audit.
- Avoid deploys solely to check whether CI passes; GitHub Actions is the validation path.
- APK final packaging and release remain Stage 6 only.

## 3. Stage acceptance ledger

| Area | Status | Current evidence |
|---|---|---|
| Stage 1 | 🟢🟡 30/40 provisional (75%) | 10 owner-environment acceptance criteria remain open |
| WebSocket source/protocol CI | 🟢 | Source commit test suite completed successfully |
| WebSocket production acceptance | 🟢🟡 | No public production ingress/origin/provider/device acceptance |
| Gate 10 | 🔵 0/10 — locked | Waits for Stage 1 40/40 and required WebSocket acceptance |
| Stage 2 | 🔵 locked | Pair ON/OFF remains unauthorized |
| Stage 3 | 🔵 locked | No entry |
| Stage 4 | 🔵 locked | No indicator development |
| Stage 5 | 🔵 locked | No entry |
| Stage 6 | 🔵 locked | Final APK only here |
| Scanner Pair | 🔵 deferred | Only after WebSocket acceptance and later stage authorization |

The ten remaining Stage 1 criteria are unchanged:

1. Secret injection and permission boundary.
2. Firebase sign-in, revocation, and entitlement E2E.
3. Target-host Redis TLS, ACL, persistence, and recovery.
4. Target-host database restore and integrity.
5. Encrypted off-host backup.
6. Target-host persistent volume and restart recovery.
7. Public HTTPS origin.
8. Public WSS browser and physical Android E2E.
9. Monitoring, retention, and alerting.
10. Incident and recovery drill.

No CI result can substitute for evidence that requires the owner's actual account, host, or Android device. Stage 1 may be closed only after all ten are accepted and the matrix totals 40/40.

## 4. Next execution order

1. Add an isolated, pinned local workerd/Miniflare test for a Worker-created outbound WebSocket; use a controlled mock endpoint and keep it outside production routing.
2. Test bidirectional frame relay, close codes, upstream disconnect, client disconnect, runtime restart, and bounded reconnect. Record exact runtime version and terminal test evidence.
3. Compare one-to-one stateless Worker proxy with Android direct WSS. Reject the Durable Object persistent-upstream design unless a measured, documented lifecycle can meet the service requirement within verified free limits.
4. Identify a lawful provider whose public WebSocket terms and free limits actually cover the intended educational chart display. If no provider passes, do not label any stream live.
5. Reconcile the Cloudflare plan/usage-model conflict through authoritative account billing evidence before any deployment or resource creation.
6. Continue closing Stage 1 owner-environment criteria without entering Stage 2. Physical Android acceptance can be performed later from the user's single Android device; do not require a PC or terminal from the user.

## 5. Controls preserved

- ZERO COST; no paid plan, trial conversion, payment method, or uncertain billing action.
- App repository `main` untouched.
- PR #18 remains OPEN and unmerged.
- No Cloudflare resource or production deployment changed.
- No Vercel deployment created.
- No 10-minute interval automation.
- No indicator implementation, Pair ON/OFF feature, Scanner Pair, or APK final release in Stage 1.
- No status upgrade without evidence.

**Deadline assessment:** 22 calendar days remain as of 2 December 2026. Completing all six stages and a release-ready APK by 24 December is a high-risk target; it is not responsibly guaranteed while production origin, provider eligibility, account billing, owner-host controls, and physical-device acceptance remain open.

## 6. Terminal CI evidence — Batch 152 audit commit

<badge>🟢 TERMINAL SUCCESS — EXACT TESTED COMMIT</badge>

- Tested commit: `2ecfe8c832af84aebaa5a79648bd918455ccdbea`.
- Workflow: **DEZZTA CHART - Automated Tests**.
- Run: [#46820187931](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46820187931).
- Terminal state: **SUCCESS**; one job completed; **45/45 workflow steps** completed successfully; no job remains running.
- The commit changed only the Batch 152 status document. No application runtime source changed in this run.

### Test objectives checked in the run

| Test objective | Terminal result |
|---|---:|
| Production ingress contract | 8/8 |
| Wrangler ingress manifest | 3/3 |
| Synthetic Worker Node tests | 38/38 |
| Tunnel Compose validation | 11/11 |
| Pinned local workerd/Miniflare runtime | 6/6 |
| Durable Object runtime | 27/27 |
| Frontend unit tests | 35 files; 347 tests passed |
| Backend suite | 1,535 passed; 1 skipped; 6 warnings |
| Dedicated Redis TLS CA/hostname/ACL fixture | 1 passed |
| Frontend dependency audit | workflow step SUCCESS |
| Temporary Cloudflare test dependency audit | total 0; critical 0; high 0; moderate 0; low 0 |
| Backend container smoke | workflow step SUCCESS |
| Container HIGH/CRITICAL scan | workflow step SUCCESS; report artifact uploaded |

The one backend-suite skip is the Redis TLS integration test in the general pytest invocation because its environment variables are scoped to the dedicated fixture step. The dedicated fixture separately executed that test and reported **1 passed in 0.11s**. Do not count it as absent, and do not treat the ephemeral CI fixture as owner-host acceptance.

The backend container smoke step checked health, Redis ACL authentication and AOF data across restart, backend fail-closed behavior during Redis unavailability, reconnection, non-root runtime identity, mounted-volume ownership, SQLite integrity and restart persistence, and HTTP rate limiting.

### Interpretation boundary

This run proves the checked-in contracts and test harness on the exact tested commit. It does **not** establish a public provider WebSocket, deployed Cloudflare ingress, effective zero-cost billing, live Firebase acceptance, owner-host backup/restore, or physical Android acceptance. Stage 1 remains 30/40 provisional and WebSocket production acceptance remains open.

A later documentation-only commit may move the branch HEAD beyond this tested SHA. That does not change the exact tested SHA or make this run evidence for an untested runtime commit.
