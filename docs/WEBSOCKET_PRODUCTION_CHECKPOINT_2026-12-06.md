# WebSocket Production — verified checkpoint (2026-12-06)

Branch: `phase-2/market-data-foundation`
Inspected head: `16f707bf803e5757fdc7a2e100db7639e65b5f3b`
Scope: Stage 1 only. This document records observed evidence and the next controlled actions; it does not declare Production readiness or Gate 10 approval.

## Executive result

- Git history secret scan: PASS on the inspected head.
- CodeQL JavaScript/TypeScript: PASS on the inspected head.
- CodeQL Python: PASS on the inspected head.
- OCI ARM64 build and smoke test: PASS on the inspected head.
- Automated Tests workflow: NOT PASS. It stopped at dependency audits; the local workerd runtime test did not execute.
- Node-only synthetic Worker suite: 38/38 PASS. This is not a substitute for workerd/SQLite runtime evidence.
- Durable Object runtime suite, frontend unit suite, frontend build, and later backend steps: skipped after the job stopped.
- Production WebSocket endpoint, real exchange feed, live authentication integration, deployed billing posture, and Android device lifecycle: not proven.
- Gate 10: NOT VALIDATED. Stage 2: NOT STARTED. Scanner implementation: NOT STARTED.

## 1. Exact CI evidence

Workflow run IDs for inspected commit:
- Automated Tests: `47598389053`, job `145920712337`, conclusion `failure`.
- Full Git History Secret Audit: `47598389058`, job `145920712132`, conclusion `success`.
- OCI ARM64: `47598389046`, job `145920769251`, conclusion `success`.
- CodeQL: `47598389076`, jobs `145920769654` (JavaScript/TypeScript) and `145920769890` (Python), both conclusion `success`.

The failing job log reports:
- `websocket-driver <=0.8.2`: Critical advisories, including malformed handshake, crafted-message, and memory exhaustion issues.
- `ws 8.0.0 - 8.22.2`: High advisory GHSA-37g9-w4hg-h9qr.
- The runtime test command installs pinned Miniflare, runs a temporary dependency audit, and exits before `node --test cloudflare/proof/worker.miniflare-test.mjs`.
- The temporary test dependency audit independently reports the same two affected package families.
- The later Durable Object, frontend, build, and backend steps are skipped as a consequence.

The earlier diagnosis that the runtime test itself was the first failure was incomplete. The direct blocker is the dependency audit before runtime execution.

## 2. Dependency remediation target

Current lockfile versions observed:
- `ws@8.22.2`
- `websocket-driver@0.7.5`
- `jsdom@26.1.0` requests `ws ^8.18.0`.
- `faye-websocket@0.11.4` requests `websocket-driver >=0.5.1`.

Verified patch targets from current advisory/package metadata:
- `ws@8.23.0` fixes GHSA-37g9-w4hg-h9qr.
- `websocket-driver@0.8.3` is the current npm latest shown in package metadata and is beyond the affected ranges reported by the CI audit (<=0.8.2). Version 0.8.3 also includes fixes for later advisories reported against versions before 0.8.3.

Do not hand-edit lockfile version strings or invent integrity hashes. Regenerate the lockfile with npm's resolver, then verify:
1. `npm ci`
2. `npm ls ws websocket-driver --all`
3. `npm audit --audit-level=high`
4. Confirm every resolved instance, including nested Miniflare instances, is patched.
5. Run the full CI workflow again and inspect each job's actual purpose/result.

Preferred remediation path is a normal, non-force lockfile refresh within the declared dependency ranges. Avoid broad `--force`, disabling audit, or advisory allowlists.

## 3. Cloudflare proof boundary and billing guard

Observed `cloudflare/wrangler.jsonc`:
- Worker name: `dezzta-chart-synthetic-proof`.
- `workers_dev: false`; `preview_urls: false`.
- `PROOF_MODE: synthetic-only`.
- Allowed origins are localhost development origins only.
- Durable Object binding `SERIES_COORDINATOR`, SQLite migration `v1`.

Observed Worker source:
- It refuses to run unless `PROOF_MODE === synthetic-only`.
- It checks the request Origin against the allowlist when Origin is present.
- It labels its market data as synthetic and reports providerConnected/liveProviderEnabled false.
- Origin is a browser-origin policy, not authentication: non-browser clients can forge an Origin header. Server-side ticket validation remains mandatory for production.

No deployment was performed as part of this checkpoint. No Workers Paid activation, provider subscription, production endpoint exposure, or alert system was introduced.

Cloudflare's current Workers limits documentation lists Workers Free at 100,000 requests/day, 10 ms CPU/invocation and 128 MB memory. These limits are not a guarantee of perpetual zero cost, and Durable Objects/storage/other products must be assessed separately before any production deployment. The safe current choice is to keep the proof Worker unexposed and keep runtime switches OFF.

## 4. Independent application switches

Observed source:
- `WEBSOCKET_SERVER_ENABLED_STORAGE_KEY` and `SECONDS_TIMEFRAME_ENABLED_STORAGE_KEY` are separate keys.
- Both application preferences default to `false`.
- Settings presents two independent controls.
- Turning Seconds Timeframes OFF resets a selected seconds interval to `1d`.
- The selector only enables a timeframe when its sample data is available; current sample dataset is daily-only.
- The chart receives the WebSocket Server preference independently.

These source facts are not yet full behavioral proof: Settings/selector tests and lifecycle tests must run after dependency remediation. In particular, verify all four switch combinations and confirm OFF releases active chart stream ownership.

## 5. Five-lane review

### Lane A — scope and dependencies
Production requires more than a working socket: production endpoint, authenticated short-lived ticket validation, real market feed, durable sequence/replay/ACK behavior, mobile lifecycle, abuse controls, dependency security, and cost limits. Synthetic fixtures prove protocol behavior only.

### Lane B — implementation options
1. Keep proof Worker isolated and fix dependencies first — lowest cost and risk; recommended.
2. Deploy a production Worker now — rejected because there is no verified real upstream feed, live Firebase Admin integration, production secrets/billing evidence, or end-to-end proof.
3. Replace Cloudflare immediately — rejected because it adds migration work and does not remove the need for real feed/auth/cost evidence.

### Lane C — five principal pre-mortem risks
1. Vulnerable transitive packages remain in root or temporary dependency trees. Signal: npm audit still reports high/critical. Prevention: resolver-generated lockfile plus audit of all installed instances. Fallback: pin compatible patched transitive versions only after peer/range verification.
2. Synthetic data is mistaken for live market data. Signal: UI status omits synthetic provenance. Prevention: permanent provenance and no production endpoint binding to proof Worker. Fallback: disable WebSocket switch and show demo state.
3. Origin is treated as authentication. Signal: production accepts Origin-only requests. Prevention: server-side Firebase token verification and short-lived, one-use ticket validation. Fallback: reject all ticket issuance and keep service off.
4. Replay/ACK race or stale socket lease corrupts series state. Signal: cursor gaps, duplicate delivery, stale owner ACK. Prevention: real workerd/SQLite concurrency tests, fencing tokens, replay limits and resnapshot. Fallback: close stream and require a fresh snapshot.
5. Usage/billing expands unexpectedly. Signal: unbounded connections, seconds intervals, or public endpoint exposure. Prevention: default-OFF switches, strict per-user/per-series caps, no alerts, no paid plan, no deployment before billing review. Fallback: disable endpoint and revoke access.

### Lane D — red-team findings
- A passing Node mock suite is not equivalent to workerd execution.
- A local synthetic DO test is not a live Cloudflare deployment.
- Origin allowlisting does not authenticate arbitrary clients.
- Firebase client ID tokens must not be sent in a WebSocket URL/frame; the client currently requests a ticket over HTTPS and validates its shape, but server-side production verification is not established by that client file.
- A client reconnect implementation does not prove upstream feed freshness or correctness.
- Cloudflare free limits do not establish a guaranteed lifetime zero-cost service.
- A CI pass cannot establish Android WebView/app lifecycle correctness without device-level evidence.

### Lane E — ordered execution and definition of done
1. Regenerate package lock with patched `ws` and `websocket-driver`. DoD: clean `npm ci`, no HIGH/CRITICAL advisories in root or temporary Miniflare tree.
2. Re-run full CI. DoD: workerd runtime test actually executes; Durable Object SQLite, frontend tests/build, backend tests, and security scans all complete.
3. Validate switch matrix. DoD: all four combinations of WebSocket ON/OFF and Seconds ON/OFF behave independently; defaults are OFF; OFF tears down the stream lease.
4. Validate protocol under real workerd. DoD: auth rejection, Origin rejection, malformed frames, handshake timeout, heartbeat timeout, replay, cursor-ahead, duplicate/gap sequence, ACK fencing, reconnect, DO restart/hibernation and storage failure all have executed tests.
5. Complete production server integration only when upstream feed, Firebase Admin validation, secrets, rate caps, observability and zero-paid billing posture are demonstrably available.
6. Validate Android package/lifecycle on target device. DoD: install/run, background/foreground, network loss/recovery, switch OFF/ON, and stale-data labeling all pass.
7. Gate 10 review only after Steps 1–6 have evidence. Stage 2 only after Gate 10 passes.

## 6. Decision and trigger for Plan B

Winning strategy: keep Cloudflare proof isolated; repair the dependency graph first; run real workerd tests; then prove switch/lifecycle/protocol behavior; only afterward assess whether a production Cloudflare deployment can remain within verified free limits.

Plan B trigger: if the resolver cannot produce a clean patched dependency graph without breaking compatibility, isolate/replace the affected test dependency path rather than suppressing advisories. If a real upstream feed or server-side Firebase validation cannot be provided at zero cost, production activation remains OFF; do not disguise synthetic data as live.

## Status at this checkpoint

- 🟢 Git history secret audit — verified PASS.
- 🟢 CodeQL JS/TS — verified PASS.
- 🟢 CodeQL Python — verified PASS.
- 🟢 OCI ARM64 build/smoke test — verified PASS.
- 🟢 Node-only synthetic Worker tests — 38/38 PASS.
- 🟡 Cloudflare runtime/DO behavior — not executed; blocked before workerd test.
- 🟡 Independent switch implementation — source present; full behavioral test pending.
- 🟡 Android lifecycle — source hooks present; device validation pending.
- 🔴 Dependency security gate — confirmed HIGH/CRITICAL advisories in resolved package trees.
- 🔴 Production WebSocket — no live upstream/provider/server deployment evidence; not production-ready.
- ⛔ Gate 10 — not validated.
- ⛔ Stage 2 and scanner — not started.

This checkpoint does not authorize deployment or paid-plan activation.
