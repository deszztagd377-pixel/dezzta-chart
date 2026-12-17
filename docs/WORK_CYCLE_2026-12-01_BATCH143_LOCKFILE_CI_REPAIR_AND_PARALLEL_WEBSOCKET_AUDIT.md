# Work Cycle 143 — Lockfile CI Repair and Parallel WebSocket Audit

Date: 1 December 2026  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch134-websocket-evidence-reconciliation`  
Validated source HEAD: `71959a6f75f82dfb115ffeb76a3369f251dd70a7`  
PR: [#18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18) — OPEN, unmerged  
Workflow: [DEZZTA CHART - Automated Tests #46610902144](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46610902144)

## 1. Terminal CI evidence

- Exact source HEAD: `71959a6f75f82dfb115ffeb76a3369f251dd70a7`.
- Workflow terminal result: **SUCCESS**.
- Test and Build job: **45/45 steps successful**, zero failed workflow steps, zero skipped workflow steps.
- Backend suite: **1,530 passed, 1 skipped, 6 warnings** in 69.17 seconds.
- The one general-suite skip is the Redis TLS integration test whose fixture is isolated to a dedicated workflow step; that dedicated CA/hostname/ACL integration step separately reported **1 passed**.
- Frontend dependency audit reported **No known vulnerabilities found**.
- Frontend source and bundle credential scans passed.
- Container build, persistent Redis ACL/AOF restart smoke, SQLite integrity/restart checks, fail-closed outage behavior, non-root execution, and HTTP rate-limit checks passed.
- Cloudflare production-ingress proxy contract, synthetic Worker proof, pinned local workerd runtime, Durable Object hibernation/isolation, and FastAPI WebSocket POC steps passed in this run.
- Trivy image scan step completed successfully. This entry does not claim zero vulnerabilities without a separately parsed report.

## 2. CI failure root cause and repair

The previous exact HEAD `ba63227a4a07854a5813176b54cbda7b42068adf` stopped at the pinned local workerd runtime step. The log showed the temporary Miniflare install requesting `rollup@4.69.2`, which returned registry HTTP 404. The checked-in lockfile instead pins Rollup `4.68.0`.

Root cause: the Miniflare test command passed `--package-lock=false`, so npm ignored the repository lockfile and re-resolved the whole project dependency graph during the temporary install.

Repair: `package.json` now uses `--package-lock=true` for the temporary Miniflare install while retaining `--no-save`, the pinned Miniflare version, the audit reporter, and the same workerd tests. This makes the temporary install honor the repository's existing dependency resolution without adding Miniflare to the project manifest.

Exact validation: run #46610902144 completed on the repaired HEAD with the workerd runtime test, Durable Object tests, frontend suite/build, backend suite, security checks and container smoke all passing.

## 3. Six distinct parallel review lanes

### Lane A — CI and dependency reproducibility
- Repaired the lockfile bypass in the local workerd test installation.
- Verified the exact resulting HEAD through terminal CI.
- No dependency version in the application manifest was upgraded as part of this repair.

### Lane B — Cloudflare ingress and transport
- Production ingress Worker is a reverse proxy requiring `PRODUCTION_ORIGIN_URL`; it is not itself the application origin.
- Local workerd tests now prove the Worker contract, including a proxied WebSocket handshake and bidirectional frame echo through a service-bound origin fixture.
- The isolated proof Worker remains explicitly synthetic-only and is not wired to the production FastAPI app, Firebase, or a market-data provider.
- Connected-account inventory in the preceding read-only audit showed no DNS zone and no named Tunnel. No Cloudflare production resource was created or changed in this work cycle.

### Lane C — Backend identity and entitlement
- FastAPI source contains Firebase Admin ID-token verification and SQLite-backed user-to-canonical-instrument entitlement checks.
- These are repository implementation facts, not proof against the owner's real Firebase project.
- Real token signature, project audience, expiry, revocation and entitlement grant/revoke E2E remain owner-environment acceptance items.

### Lane D — Ticket, Redis, ACK and replay durability
- The FastAPI source includes shared Redis security guard, ticket, lease, durable receipt, replay and publisher/consumer paths.
- The default in-memory ticket store is explicitly development/test only.
- The OHLCV Redis runtime configuration states that its publisher/replica adapter is not wired into application startup pending snapshot transport and owner-controlled ACL credentials.
- CI Redis TLS/ACL/AOF fixtures are green but do not prove the owner's long-running host, credentials, restart recovery or disaster recovery.

### Lane E — Frontend WebSocket and lifecycle
- The client enforces HTTPS/WSS in production, uses a short-lived ticket, validates stream identity/cursors, and implements heartbeat, renewal, replay/snapshot and lifecycle handling.
- Deterministic unit tests do not prove real browser transport, Android WebView suspension, force-stop/relaunch or Wi-Fi/mobile handover.
- No live market-data provider is connected or claimed.

### Lane F — Android release and one-phone constraints
- Android workflow is manual-dispatch and produces a frontend-only debug APK with provenance and signature/checksum checks.
- It does not package or supervise FastAPI and Redis.
- No final APK was built or released in this cycle. Physical-device/backend lifecycle acceptance remains open.
- No PC or laptop action is required for the current repository work; no user-side terminal command was requested.

## 4. WebSocket and project-stage boundary

The workerd and POC test scopes are accepted as **synthetic/local runtime evidence only**. They do not close production WebSocket acceptance.

Production WSS still requires an owner-controlled reachable runtime/topology, real Firebase and entitlement E2E, a shared durable ticket/lease/receipt path, public trusted HTTPS/WSS ingress, real client lifecycle tests, provider/data-source acceptance, and owner-side quota/backup/restore/operations evidence.

Stage accounting is unchanged:
- Stage 1: **30/40 provisional (75%)**.
- Open owner-evidence criteria: **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39**.
- Gate 10: **0/10, CLOSED**; no validation started.
- Stages 2–6: gated; Stage 2 has not been authorized.
- Indicator feature development and Scanner Pair remain deferred.
- No score was added for documentation or CI reruns.

## 5. Zero-cost and change controls

- No paid service, domain, market-data provider, Vercel deployment, Cloudflare production deployment, DNS record, Tunnel, or Durable Object namespace was created.
- No production secret was added to source.
- No change was made to app repo `main`.
- PR #18 remains open and unmerged.
- The cancelled 10-minute automation remains cancelled.
- WebSocket ACK activation remains disabled pending target-environment acceptance.
- No final APK release was produced.

## 6. Deadline calculation and delivery risk

From 1 December 2026 to 24 December 2026 there are **23 calendar days** by date difference.

The requested all-stages/APK deadline is a high-risk target, not a guarantee. The critical path is no longer just repository CI: the remaining Stage 1 owner-evidence gates depend on actual host, identity, backup, public WSS and operational acceptance. Repository-only parallel work cannot manufacture those external facts or replace a real-device test. No status is promoted without its acceptance evidence.

## 7. Official Cloudflare references reviewed

- FastAPI on Python Workers / ASGI: https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
- Durable Objects WebSocket hibernation: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- Workers WebSocket runtime: https://developers.cloudflare.com/workers/runtime-apis/websockets/
- Workers Free limits: https://developers.cloudflare.com/workers/platform/limits/
- Durable Objects pricing and Free-plan SQLite availability: https://developers.cloudflare.com/workers/platform/pricing/
