# Batch 100 — Exact-head CI, Android artifact and Stage 1 boundary audit
**Date:** 28 November 2026  
**Application source/test SHA:** `1353c592b434b7c9128fbb65bd2ad3cb164adbf0`  
**Branch:** `work/batch95-websocket-ack-protocol`  
**PR:** [#13](https://github.com/deszztagd377-pixel/dezzta-chart/pull/13)

## Executive result

The exact application source/test SHA has five terminal-success GitHub Actions workflows: Automated Tests, CodeQL (Python and JavaScript/TypeScript), OCI ARM64 readiness, full Git-history secret audit, and Android debug APK build. No workflow or job from these five runs remains in progress.

This validates the CI-tested source at this SHA. It does **not** mean Stage 1 is accepted or that production WebSocket ACK is enabled.

## Run evidence

| Workflow | Run | Terminal state |
|---|---:|---|
| Automated Tests | [46148557705](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46148557705) | completed / success |
| CodeQL | [46148557737](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46148557737) | completed / success |
| OCI ARM64 | [46148557805](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46148557805) | completed / success |
| Secret History Audit | [46148557704](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46148557704) | completed / success |
| Android Debug APK | [46148557746](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46148557746) | completed / success |

### Automated test details

- Frontend unit tests: 35 test files passed.
- Backend pytest: 1,501 passed, 1 skipped, 6 warnings.
- Skipped test: `tests/test_shared_guard_tls_integration.py`, because its isolated Redis TLS fixture was not configured in that individual test. The dedicated Redis TLS CA/hostname enforcement step in the same CI workflow completed successfully.
- Synthetic Cloudflare Worker/workerd and Durable Object runtime suites passed.
- Frontend build, dependency audits, SQLite backup/restore tests, backend container build/smoke, persistent-volume and Redis guard checks, and container scan completed successfully.

### Android APK details

- Artifact name: `dezzta-chart-android-debug-apk`.
- Artifact ID: `15264713091`; archive size: 3,889,221 bytes; expires 5 December 2026 13:16:26 UTC.
- Application ID: `com.dezzta.chart`; versionCode 1; versionName 1.0.
- APK SHA-256: `7058a8418418236862fb20af8322f4bd8ffd34dd53f2d05bd6d9a1aadce04d8e`; `sha256sum --check` passed.
- APK signature verification reported v1=true and v2=true.
- The workflow's optional preview-release publication step was skipped by design.

This artifact is a frontend-only **debug APK**. It is not the final integrated application, not a production release-signed APK, and not device-accepted. Do not label it as final.

## Production and acceptance gaps

1. Stage 1 is still 30/40 (75%) provisional; Gate 10 is 0/10 formally closed.
2. Owner-controlled criteria 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39 remain open pending real evidence.
3. Production FastAPI WebSocket ACK is disabled. ACK ledger and SQLite receipt modules are not wired into the FastAPI WebSocket route; ACK protocol v1 is not advertised.
4. Production ACK needs authenticated stable consumer identity, lease/fencing validation, durable receipt commit, restart/replay reconciliation, slow-consumer and retention coordination, public WSS/TLS, and browser/Android E2E.
5. Synthetic Worker proof is not production deployment or provider-ingress acceptance.
6. Two Vercel status contexts remain quota-limited with the `build-rate-limit` URL. These are not failures in the five GitHub Actions workflows. No paid plan or upgrade is allowed.
7. PR #13 is 180 commits ahead and 16 behind its base; GitHub reports it non-mergeable. No merge or force-push is safe until divergence is reconciled.

## Stage control and scope

Stage 2 remains unauthorized until Stage 1 reaches 40/40 and the owner explicitly approves. During Stage 1, indicator work is limited to foundational architecture/integration; no Footprint, Volume Profile or Heatmap feature development. The latest source commit reverts unverified indicator pane changes.

**Deadline:** 24 December 2026; 26 calendar days remained on 28 November.  
**Cost:** zero-cost controls preserved.  
**Repository safety:** main untouched; no deployment, billing change, paid service or new Cloudflare resource.

