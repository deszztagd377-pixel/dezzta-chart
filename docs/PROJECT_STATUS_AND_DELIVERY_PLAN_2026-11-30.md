# DEZZTA CHART — Project Status & Delivery Plan
**Cut-off:** 30 November 2026  
**Target:** 24 December 2026  
**Time remaining:** 24 calendar days  
**Repository:** `deszztagd377-pixel/dezzta-chart`  
**Active work branch:** `work/batch134-websocket-evidence-reconciliation`  
**Active PR:** [#18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18) — open, unmerged

## 1. Executive status

| Area | Evidence-backed status | Meaning |
|---|---|---|
| GitHub Actions Automated Tests | 🟢 PASS | Exact SHA `7a040ff90eb43f0f9bb6f4512d963bcb50eb5cac`, run [#46351807715](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46351807715), all 43 steps completed successfully |
| Synthetic Cloudflare Worker / workerd | 🟢 PASS | Local synthetic proof and Durable Object runtime test steps passed in that run |
| Frontend unit tests and build | 🟢 PASS | Both completed in that exact run |
| Backend tests and container smoke | 🟢 PASS | Backend tests, Redis TLS fixture, persistent-volume/Redis smoke and image scan completed in that exact run |
| SQLite / ACK benchmark jobs | 🟢 PASS | Synthetic benchmark jobs and reports completed; not production capacity certification |
| Android release-tooling checks | 🟢 PASS | Read-only host preflight and immutable preview-release publisher tests passed; no final APK/device acceptance implied |
| Production WebSocket | OPEN | Public ingress, live provider, owner Firebase/Redis and physical Android E2E remain unaccepted |
| Stage 1 | 30/40 provisional | Ten acceptance criteria remain open; CI does not award owner-host points |
| Gate 10 | 0/10 — CLOSED | Must not be declared passed |
| Stages 2–6 | NOT STARTED / NOT AUTHORIZED | Sequence remains gated by Stage 1 and Gate 10 |
| APK final delivery | OPEN | No verified final signed APK and physical-device acceptance recorded in this checkpoint |

**Interpretation:** repository CI has a genuine green result. It is not truthful to color production WebSocket, Stage 1, Gate 10 or APK delivery green yet.

## 2. Verified workstreams completed in the successful CI run

Run [#46351807715](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46351807715) belongs to exact commit `7a040ff90eb43f0f9bb6f4512d963bcb50eb5cac`, branch `work/batch134-websocket-evidence-reconciliation`, PR #18. GitHub reports terminal `completed / success`; the `Test and Build` job has 43 successful steps.

### Workstream A — WebSocket and Cloudflare runtime
- Synthetic Worker proof.
- Pinned local workerd runtime execution.
- Durable Object hibernation, alarm and per-series isolation tests.
- Miniflare v5 compatibility harness corrected to use Cloudflare's `convertV4MiniflareOptions` adapter and a complete ES module manifest.

### Workstream B — Frontend quality and secret boundary
- Frontend unit tests.
- Frontend source scan for server credentials before bundling.
- Frontend build.
- Built-bundle secret scan and scanner tests.

### Workstream C — Backend, identity and storage
- Backend test suite.
- Isolated Redis TLS fixture with CA and hostname enforcement.
- Backend dependency audit.
- Backend container build.
- Container smoke test using shared Redis guard and persistent volume.
- Backend image scan and vulnerability report export.

### Workstream D — Durability and performance evidence
- Synthetic WebSocket ACK benchmark report.
- Bounded synthetic SQLite outbox benchmark and report.
- Same-host SQLite metrics collector benchmark and report.

### Workstream E — Supply chain and Android release engineering
- Pinned Gitleaks CLI verification and reachable Git-ref/history scan.
- Frontend and backend dependency audits.
- Container vulnerability scan.
- Read-only Android host preflight tests.
- Immutable Android preview-release publisher tests.

These are different engineering work types, not five differently named versions of the same task. They were executed by one CI workflow with shared exact-SHA evidence.

## 3. WebSocket: what is proven and what is not

### Proven at repository level
- The current Worker source includes versioned SQLite schema, canonical event persistence, bounded replay, receipt/ACK and lease/fencing logic.
- The FastAPI source includes one-time Redis-backed WebSocket tickets, Firebase identity/entitlement checks, replay/outbox and ACK receipt paths.
- The client source includes ticket-based connection, snapshot/replay handling, sequence tracking, heartbeat, ACK batching and reconnect supervision.
- Synthetic Worker/workerd and Durable Object tests pass in the exact CI run above.

### Not yet proven in the owner's production environment
1. Public HTTPS/WSS hostname and live Cloudflare ingress.
2. Live integration between Cloudflare Worker/DO and the actual FastAPI service.
3. Actual provider connection, licensing and zero-cost usage rights.
4. Firebase signed-token, revocation and entitlement E2E against the owner's Firebase project.
5. Owner-host Redis TLS/ACL, persistence, restart and recovery.
6. Physical Android WebView background/foreground, process recreation, reconnect and network handover.
7. Multi-client load/soak, measured account-wide quota headroom, alert delivery and operational recovery.
8. Backup/restore and incident/rollback drills.

The proof Worker remains synthetic-only. It must not be presented as a live feed. Keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false` until production receipt/reconnect/lease acceptance is complete.

## 4. Stage 1 outstanding acceptance matrix

Last recorded score: **30/40 provisional**. Remaining ten criteria:

| Criterion | Required owner-side evidence | Status |
|---:|---|---|
| 8 | Secret injection and host permission boundary | OPEN |
| 20 | Firebase sign-in, revocation, entitlement and device E2E | OPEN |
| 25 | Redis TLS, ACL, persistence and recovery on owner host | OPEN |
| 30 | Database restore and integrity verification | OPEN |
| 31 | Encrypted off-host backup and key custody | OPEN |
| 34 | Persistent volume and restart recovery on target host | OPEN |
| 35 | Backend HTTPS hosting on owner-controlled origin | OPEN |
| 36 | Public WSS plus browser and Android E2E | OPEN |
| 38 | Monitoring, retention, backup and alert delivery | OPEN |
| 39 | Incident, escalation and recovery drill | OPEN |

No criterion becomes accepted merely because a source file exists or a synthetic CI test passes. Each needs its defined owner-environment evidence.

## 5. Gate and stage controls

- Gate 10: **0/10, closed**.
- Stage 2–6: **not started and not authorized** until the Stage 1 40/40 and Gate 10 validation sequence is satisfied.
- Indicator development: explicitly out of scope until its own stage is authorized.
- PR #18: open and unmerged; no merge, rebase, force-push, retarget or main-branch change is performed by this status update.

## 6. Deadline plan — 24 calendar days

This is a dependency-aware execution plan, not a guarantee that external prerequisites can be bypassed.

| Window | Priority | Parallel work packages | Exit evidence |
|---|---|---|---|
| 30 Nov–3 Dec | Close production WebSocket prerequisites | Cloudflare ingress design and owner-resource inventory; FastAPI/Firebase contract audit; Redis host readiness and recovery plan; browser/Android E2E test matrix; quota and provider-rights audit | Named owner topology, exact secrets/permissions checklist, reproducible target-environment test plan |
| 4–8 Dec | WebSocket production acceptance | HTTPS/WSS ingress; Firebase E2E; Redis TLS/persistence; reconnect/receipt/lease verification; Android lifecycle and network-handover checks | Public WSS and end-to-end evidence; production ACK decision; no paid services |
| 9–11 Dec | Stage 1 closure | Backup/restore; persistent-volume recovery; monitoring/alerts; incident/rollback drill; close remaining criterion evidence | Stage 1 40/40 with artifacts, then Gate 10 validation |
| 12–20 Dec | Stages 2–5 | Execute each stage in its prescribed dependency order; parallelize only independent reviews, test automation and documentation | Each stage's own acceptance evidence; no indicator work before its authorized stage |
| 21–24 Dec | Stage 6 and delivery | Android build, signing, install, physical-device QA, release notes and immutable artifact verification | Final APK installed and verified on the target Android device; checksum and release evidence |

**Schedule risk:** high. The 24-day target depends on timely owner access to Firebase, DNS/domain, a persistent backend/Redis host, legal provider rights and the physical Android device. If any prerequisite is absent, a synthetic substitute cannot be counted as production acceptance.

## 7. Zero-cost constraints

- No paid Vercel deployment or repeated preview builds just to test.
- Use GitHub Actions only within the existing free quota and account policy.
- Cloudflare Free limits are finite and account-wide. Exceeding a daily limit can stop that class of operation until reset; no unlimited-free assumption is allowed.
- Do not activate paid overages, paid hosting, paid data, paid runners or paid observability.
- Do not weaken durable receipts or recovery semantics merely to fit a quota.
- Measure request volume, SQL writes, GB-s and storage before any production traffic.
- Legal provider terms must explicitly permit the intended use at zero incremental cost. A technically reachable feed is not automatically a legally usable feed.

Current synthetic model: ACK every 10 seconds and text heartbeat every 20 seconds. Under the documented assumption of two SQL writes per ACK and one lease write per heartbeat, this is 21,600 SQL row writes per continuously active consumer-series per day. Against 100,000 free SQL row writes/day, the simplified arithmetic ceiling is 4.62 such consumer-series before event writes and other workloads. This is a conservative design warning, not a measured capacity claim. See [Cloudflare Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) and [limits](https://developers.cloudflare.com/durable-objects/platform/limits/).

## 8. One-phone development and APK delivery

- GitHub branch, PR and Actions monitoring are available through the mobile browser.
- The CI run validates Android release-tooling scripts only; it does not prove a final APK exists.
- APK acceptance requires a reproducible Android build, signing custody, checksum, installation on the user's Android device, launch, network lifecycle tests and artifact retention.
- Do not assume a PC is available. The build/release route must be compatible with the existing repository CI and Android-only final verification.
- Signing keys and credentials must never be committed to Git.

## 9. Source of truth and links

- [PR #18 — WebSocket evidence and CI correction](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18)
- [Successful Automated Tests run #46351807715](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46351807715)
- [Durable WebSocket delivery specification and evidence reconciliation](BATCH90_95_DURABLE_WEBSOCKET_DELIVERY_SPEC.md)
- [Cloudflare Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [Cloudflare Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)

**Status discipline:** green means terminal evidence on the stated commit; OPEN means owner-side acceptance evidence is still absent. No status is promoted by optimism, preview deployment, source inspection alone or an unexecuted plan.

## 10. Production-readiness re-audit — 30 November 2026

This addendum records a second, read-only inspection of the repository and the connected Cloudflare account. It does not promote any owner-side acceptance criterion.

### 10.1 Cloudflare account inventory (read-only)

- Account identity was resolved through the connected Cloudflare account.
- Account Workers inventory returned one Worker script: `dezzta-chart-runner-relay`.
- Account active zone inventory returned zero zones.
- Account non-deleted Cloudflare Tunnel inventory returned zero tunnels.
- The existing `dezzta-chart-runner-relay` is the GitHub Actions runner relay; it is not the application FastAPI origin and is not the public market-data WebSocket endpoint.
- No DNS, Tunnel, Worker, secret, route, or deployment mutation was performed.

**Consequence:** a production hostname and public ingress cannot be marked accepted from the current account inventory. A staging-only `workers.dev` route is not a substitute for an owner-controlled production hostname and does not itself host the Python FastAPI/Redis services. The next architecture step must use an owner-controlled DNS zone or a separately documented, explicitly accepted alternative; do not create or purchase one under the zero-cost constraint without authorization.

### 10.2 Backend fail-closed configuration re-check

The checked-in `backend/app/config.py` production validation enforces:
- `APP_ENV=production` requires `REDIS_URL`.
- Production Redis URL must use `rediss://` and a non-empty ACL username and password.
- `APP_ENV=production` requires `FIREBASE_PROJECT_ID`.
- Databento credentials and provider access flags are rejected in production under the repository's ZERO MONEY policy.
- The app constructs the shared Redis guard when a Redis URL is configured; the in-memory ticket store is only the non-Redis fallback. The production Redis requirement prevents that fallback when settings are validated normally.

This is source/configuration evidence, not a live Redis TLS/ACL or Firebase project E2E test. Custom application construction and owner deployment wiring still require a production startup test.

### 10.3 Origin and native-client contract

The FastAPI ticket endpoint rejects a supplied Origin unless it exactly matches configured CORS origins. The WebSocket endpoint likewise rejects a supplied non-allowlisted Origin. A missing Origin is currently permitted so native clients can connect; therefore Origin is a browser-origin boundary, not an authentication factor. Authentication remains the one-time ticket and Firebase-verified principal. Acceptance must test:
- Browser: exact allowlisted HTTPS Origin accepted; unlisted Origin rejected.
- Android native/WebView: actual Origin behavior recorded and explicitly allowlisted where applicable.
- Missing Origin: accepted only with a valid, unexpired, single-use ticket; replay and cross-series binding remain rejected.
- Ticket storage: all production replicas share Redis-backed atomic consume semantics.

No policy was weakened or changed by this audit.

### 10.4 Android APK pipeline — precise scope

The checked-in `.github/workflows/android-apk.yml` is a manual GitHub Actions workflow. It:
- Uses Node 22 and Java 21.
- Installs Android SDK platform/build-tools 35.
- Installs pinned Capacitor 7.4.3 tooling without changing package manifests.
- Generates a temporary Capacitor Android wrapper and runs `assembleDebug`.
- Verifies package ID `com.dezzta.chart`, APK signature, SHA-256, and source provenance.
- Uploads the APK plus checksum/provenance as a 7-day CI artifact.
- Publishes an immutable GitHub preview release only when the manual boolean input is enabled.

The release publisher explicitly labels the APK frontend-only and states that it does not bundle or supervise FastAPI/Redis. The publisher and preflight script tests passed in the previous CI run, but that run did not execute the full APK assembly workflow. No APK artifact or device installation is claimed by this addendum.

### 10.5 Five independent production work packages

| Work package | Scope | Exit evidence |
|---|---|---|
| Protocol/runtime | Worker/DO event identity, replay bounds, ACK receipts, lease fencing, hibernation and quota behavior | CI plus production browser reconnect/replay/ACK soak evidence |
| Backend identity/security | Firebase token revocation, entitlement checks, one-time ticket, origin policy, shared Redis consume | Owner Firebase project E2E and multi-instance Redis ticket tests |
| Cloudflare/hosting | Owner DNS, WSS ingress, Worker-to-FastAPI routing, TLS and rollback | Public HTTPS/WSS handshake and end-to-end path to the actual backend |
| Android/release | Capacitor APK build, signing, lifecycle, reconnect and network handover | APK artifact, checksum, installation and physical-device lifecycle report |
| Operations/data rights | Backup/restore, metrics, alerts, incident drill, provider terms and quota | Restore/incident evidence, quota headroom report and documented zero-cost data rights |

These packages can be audited and test-prepared in parallel. Production acceptance remains dependency-gated; synthetic results cannot substitute for owner-host evidence.

### 10.6 Immediate zero-cost technical decisions

1. Keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false` until production receipt, reconnect, compaction and lease recovery are accepted.
2. Do not deploy repeatedly to Vercel for test feedback. Prefer repository CI and local/synthetic tests.
3. Do not enable Cloudflare paid overages or paid Workers/DO capacity. The documented daily free limits are hard operational ceilings, not unlimited free capacity.
4. Do not claim live market data until a provider grants the intended usage rights at zero incremental cost and the integration is tested. The current production config intentionally disables Databento.
5. Do not treat the debug APK pipeline as a final production mobile release. Production backend integration, signing custody, device E2E and release acceptance are separate gates.

**Audit conclusion:** the repository has meaningful green synthetic CI evidence. The Cloudflare account inventory and missing owner-side service evidence keep production WebSocket and Stage 1 acceptance open. Gate 10 remains closed at 0/10. No indicator development is included.



## 11. No-domain zero-cost hosting re-audit — 30 November 2026

Decision record: [ADR — Zero-cost, no-domain WebSocket hosting feasibility](ADR_2026-11-30_ZERO_COST_NO_DOMAIN_WEBSOCKET_HOSTING.md).

### 11.1 New verified feasibility findings

- Cloudflare provides a `workers.dev` subdomain without a custom domain. It is public and intended for personal/hobby workloads, not business-critical service.
- Cloudflare Python Workers support FastAPI through ASGI for HTTP, but the official FastAPI guide demonstrates HTTP routes only. A source-level review of the upstream `workers-py` ASGI adapter found a separate WebSocket path with handshake/close-event handling gaps; do not assume the existing FastAPI `/ws/market-data` route is portable. The exact runtime version must be pinned and proven before this route can be selected.
- Cloudflare Workers support WebSocket endpoints and Durable Objects. Free quotas remain hard limits; no paid overages are allowed.
- Vercel WebSocket support reached GA on 20 October 2026. Python FastAPI/ASGI WebSockets are supported on Fluid compute; Hobby connection lifetime is bounded by the 300-second Function maximum and requires reconnect/replay. This is a fallback candidate, not a reason to deploy or consume quota now.
- Firebase Spark supports most Authentication options without payment information. Phone authentication and some Firebase products have separate paid-tier conditions; keep the selected auth method within Spark's no-cost features.
- Render Free is excluded as a production choice because its local filesystem is ephemeral, persistent disks are unavailable on Free, services can spin down/restart, and Render explicitly says not to use Free instances for production.
- Upstash Free Redis is bounded at 256 MB, 10 GB monthly bandwidth and 500,000 commands/month; it is a prototype/hobby allowance, not a production SLA. Do not add a card or enable Pay-as-You-Go/auto-upgrade.

### 11.2 Account and source evidence reconciled

- Cloudflare inventory remains one runner-relay Worker, zero active DNS zones and zero named Tunnels. The runner relay is not the chart WebSocket.
- `cloudflare/wrangler.jsonc` still has `workers_dev=false`, and the existing Worker is synthetic-only. No Worker or Durable Object namespace was deployed or changed.
- The named-Tunnel Compose/runbook remains a valid alternative only for an owner with an existing domain/zone and a Linux/Docker host. It is not the current no-domain path. The runbook now carries an explicit stop note and points to the ADR.
- Vercel's two projects still have SSO Protection enabled; the backend project protects all deployments. The read-only environment listing returned zero visible and zero hidden production variables. Latest deployments for current docs SHA `e70fafdd2acb461075cf5e7aeed1e260beec7933` were CANCELED (ignored build step); no new deployment was initiated.
- PR #18 remains open/unmerged. The new ADR is documentation-only and awards no Stage 1 points.

### 11.3 Five parallel work packages

| Lane | Focus | Next technical exit evidence |
|---|---|---|
| A | Cloudflare native Worker + Durable Object WSS; evaluate Python ASGI separately | Exact pinned-runtime tests for handshake/auth rejection, text/binary, close codes, disconnect, reconnect, hibernation and replay |
| B | Backend portability | Full import/dependency matrix for Pyodide/Workers compatibility; remove local-file and unsupported-runtime assumptions only through tested adapters |
| C | Firebase identity and entitlement | Real project E2E for signature, issuer, audience, expiry, revocation, disabled account and instrument entitlement |
| D | Durable state and quota | D1/DO schema and transaction design, restart/replay/restore tests, measured SQL/requests/GB-s headroom |
| E | Android and operations | Existing reconnect/replay client audit, Android WebView lifecycle test plan, APK provenance, monitoring and incident evidence |

### 11.4 Evidence-backed status

| Workstream | Status | Meaning |
|---|---|---|
| No-domain architecture research | 🟩 | Official Cloudflare, Vercel, Firebase, Render and Upstash docs reviewed; ADR committed |
| Existing Cloudflare synthetic DO proof | 🟩 | Exact prior CI scope passed; still synthetic only |
| Cloudflare Python ASGI WebSocket compatibility | 🟨 | Basic FastAPI echo and text/binary/close/disconnect tests exist upstream; DEZZTA app lifespan starts Redis guard and workers that generic WS entrypoint bypasses; exact-version integration not run |
| Backend dependency portability | 🟨 | Source inventory started; complete Worker compatibility proof pending |
| Firebase owner-project E2E | 🟨 | No owner project/credential E2E evidence |
| Owner durable storage/backup/restore | 🟨 | No target-host evidence |
| Public WSS and Android E2E | 🟨 | No production endpoint or physical-device acceptance |
| Stage 1 | 🟨 | 30/40 provisional; ten criteria remain open |
| Gate 10 | 🟨 | 0/10; closed |
| Stage 2–6 | Not authorized | No stage boundary crossed |

### 11.5 Controls

- No domain purchase, paid service, paid overage, billing change, DNS/Tunnel/Worker mutation, manual/production Vercel deployment or APK publication was performed. Vercel's Git integration created preview deployment records for documentation commits, but the records were `CANCELED` with `ignored build step`; their status-check summaries later reported `success`, which is not evidence of a completed application build.
- Keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false`.
- Keep Databento credentials and live/historical provider flags disabled.
- Do not promote synthetic data to live market data.
- No indicator development.
- No 10-minute recurring automation.
- Target remains 24 December 2026; 24 calendar days remain at this review. The six-stage target is high-risk until the no-domain Worker WSS proof and all ten Stage 1 owner-evidence criteria are closed.

### 11.6 Upstream ASGI source audit — material compatibility finding

- Official FastAPI-on-Workers documentation describes the ASGI integration; upstream `cloudflare/workers-py` also implements a WebSocket adapter and tests basic FastAPI echo plus text/binary frame, disconnect, close-code and application-crash handling.
- Application-specific boundaries remain: pre-upgrade HTTP denial and ASGI subprotocol negotiation are not implemented, but the current DEZZTA v1 client does not use subprotocols and the current FastAPI route itself accepts before validating its one-time ticket. The material blocker is that the generated WebSocket entrypoint bypasses the app lifespan. DEZZTA's `backend/app/main.py` starts the shared Redis guard and optional publisher/replica/operations workers inside lifespan. The adapter also uses ordinary `server.accept()`, not Durable Object `acceptWebSocket()` hibernation.
- The project does not pin a `workers-py` runtime version. The source inspection is a warning against assuming compatibility, not a version-specific runtime acceptance result.
- Decision: do not port the current FastAPI `/ws/market-data` route unchanged through the generic ASGI entrypoint until lifespan-managed Redis/runtime services have an explicit supported initialization path. Prefer a native JavaScript Worker + SQLite-backed Durable Object for public WSS lifecycle, hibernation, replay and receipts, subject to an exact-SHA proof. Identity, entitlement and provider adapters still need a separate portability design.
- The existing FastAPI route's ticket authentication, canonical series binding, entitlement re-check, Redis connection lease, replay and optional ACK logic are repository code; they are not yet proven on Cloudflare Python Workers.

### 11.7 Quota model correction and operating envelope

Cloudflare's Durable Objects Free pricing counts incoming WebSocket messages at a 20:1 request-billing ratio, while SQL row reads and writes are separately metered. Current official limits are 100,000 DO requests/day, 13,000 GB-s/day, 5 million SQLite row reads/day, 100,000 SQLite row writes/day and 5 GB SQLite storage. Free quota exhaustion stops the relevant operation until reset.

For the existing synthetic model (ACK every 10 seconds, two SQL writes per ACK, one lease write per 20-second heartbeat):

- 8,640 ACKs/day × 2 rows = 17,280 SQL writes/day.
- 4,320 heartbeats/day × 1 row = 4,320 SQL writes/day.
- Total modelled = 21,600 SQL writes/day per continuously active consumer-series, before event inserts, ticket writes, alarms, cleanup, compaction and unrelated traffic.
- The arithmetic ceiling is floor(100,000 / 21,600) = 4 continuously active consumer-series. This is not a safe capacity commitment. Reserve headroom and measure actual writes per event before admitting users.
- Incoming WebSocket message request accounting is reduced by the 20:1 billing ratio; this does not reduce SQL row-write usage.

Source: https://developers.cloudflare.com/durable-objects/platform/pricing/

### 11.8 Continuation work performed — five distinct lanes

| Lane | Verified repository/source inspection | Current evidence boundary |
|---|---|---|
| 1. WebSocket protocol | FastAPI route, ticket issuance/consumption, replay, lease renewal and ACK gating | Code-level design exists; production runtime and end-to-end device proof remain open |
| 2. Frontend/mobile lifecycle | Browser visibility, pagehide/pageshow, online/offline pause and supervisor acquisition in `CandlestickChart.tsx` | Lifecycle hooks exist; physical Android process recreation/network handover not verified |
| 3. Firebase identity/entitlement | Firebase Admin verifier uses `check_revoked=True`; entitlement store denies access without a canonical grant | Source-level controls exist; owner Firebase project E2E not verified |
| 4. Cloudflare/storage/quota | Wrangler synthetic proof, account inventory, upstream ASGI source and DO quota model | No application Worker/DO production deployment; no owner backup/restore proof |
| 5. Android/CI/release | Manual Capacitor APK workflow, exact package/signature/checksum/provenance steps | Workflow exists; no APK build on current head and no physical-device acceptance |

### 11.9 Final head verification — 30 November 2026

- PR #18 pre-addendum head used for the deployment/status inspection: `5bf701bd3f28f90601be577618956032969c354d`. This final verification note was then committed as `4b7ce0070972d722c1099ef780b335ec26d0ba3a`; the PR remains open and unmerged, based on PR #17 branch.
- GitHub Actions workflow runs associated with this exact head: none returned by the connector. No Actions success is claimed for the documentation commits.
- Vercel status checks on the exact head: both reported `success`, but the underlying deployment records for `dezzta-chart` and `dezzta-chart-ws-poc` are `CANCELED` with `ignored build step`. Treat these as ignored preview deployments, not as successful builds or production deployment evidence.
- No new application build, APK artifact, public WSS endpoint, Firebase owner-project E2E, Redis host, or physical Android acceptance was produced in this continuation.
- Documentation source correction is read back from GitHub: upstream Python ASGI has basic WebSocket frame tests, but the generic WebSocket entrypoint bypasses the backend app lifespan; the backend lifespan starts the shared Redis guard and optional publisher/replica/operations workers.
