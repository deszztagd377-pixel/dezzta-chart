# Gate 10 — current Cloudflare production acceptance dossier

**Evidence refresh:** 25 December 2026 (repository and CI); D1 production read-back remains dated 24 December 2026  
**Target branch at audit:** `work/cloudflare-native-backend`  
**Target commit:** `db8dbb4e948bf5d2d0d5ff92ff827c7ba5213914`  
**Gate status:** 🟡 OPEN — **0/10 formally accepted**  
**Stage boundary:** Gate 10 remains inside Stage 1. This dossier does not create a stage or award completion credit.

## Evidence rules

- 🟢 GREEN means the exact production acceptance condition has been demonstrated with reproducible evidence. CI success alone is insufficient.
- 🟡 PARTIAL means repository/deployment evidence exists, but the required owner/runtime/device acceptance is still missing.
- 🔴 BLOCKED means a required prerequisite or proof is absent, or the legacy criterion definition conflicts with the deployed architecture.
- OFF controls are the safe default. Never turn a provider on merely to make a gate appear green.
- Do not use synthetic fixtures as production events, and do not infer a live feed from HTTP readiness.

## Current production facts

1. Deployed path is public WSS Worker → Origin Worker via service binding → native backend; D1 and Durable Objects provide the current persistence/coordination layer.
2. Public `/health` and `/ready` probes returned HTTP 200. These endpoints do not establish a WebSocket 101 upgrade or a market-data event.
3. Latest read-only D1 production read-back on 24 December 2026 returned: `instruments=0`, `spot_provider_mappings=0`, `spot_instrument_shards=0`, and `provider_symbol_mappings=0`. No catalogue rows were written by this audit.
4. The same D1 read-back returned `enabled=0` for each of `spot_market_data_control`, `ctrader_market_data_control`, `websocket_server_control`, and `ohlcv_server_control`. No feed control was changed.
5. PR `#398` was merged into the target branch as commit `0f84cf77aa23ba35b720e3bb72b6523f2be14f1a`. Its Automated Tests run `51701466082` completed successfully. On that commit, Production WSS Smoke run `51703201220` and Android APK Build run `51703201195` also completed successfully. The WSS smoke job passed readiness/fail-closed checks, but **Probe deployed public WSS ingress** and **Enforce persisted Global OFF after live smoke** were skipped; this is not authenticated live WSS acceptance. The Android debug APK build succeeded; physical-device E2E has not run.
6. The latest recorded real Binance public-feed benchmark is run `51701466082`, using the direct public Binance Spot endpoint plus REST depth snapshot (not Cloudflare-to-APK). Its 68.771-second measurement recorded 1,360 frames, 740 aggregate-trade events, 29 kline events, 591 depth events, and 584 applied depth updates. Depth synchronization reported `ready`, with 0 sequence gaps, 0 duplicate/replayed events, and 0 out-of-order events. Interarrival latency was p50 18.426 ms, p95 100.529 ms, p99 101.666 ms, and max 104.291 ms. These are CI-runner direct-feed measurements; Cloudflare ingestion/downstream and Android device latency were explicitly not measured. Exchange timestamp minus local receive time is not true one-way network latency.
7. cTrader read-only adapter and lifecycle tests exist, but the production cTrader symbol mapping count remains zero and no authenticated live depth event has been observed. PR #409 (OFF-latch runtime regression), #411 (active-branch secret-history audit trigger), and #412 (alert incident-journal retry/recovery) are merged into the target branch with their required CI checks successful. PR #410 adds fail-closed handling and tests for symlinked frontend secret-scan inputs; its Automated Tests job is still running, while its Android build succeeded. These code-level changes do not constitute live cTrader depth, host secret rotation, or Android E2E evidence and do not change any criterion's acceptance status.

## Ten Gate 10 criteria

| Criterion | Status | Repository/deployment evidence | Missing acceptance evidence |
|---:|:---:|---|---|
| 8 — owner secret hygiene | 🟡 PARTIAL | Owner UID binding and source-level secret boundaries exist. | Host-level secret injection, permissions, runtime/log/artifact leakage proof, and rotation evidence. |
| 20 — identity, authorization, revocation | 🟡 PARTIAL | Firebase configuration and authorization/revocation code paths exist. | Authenticated app sign-in, entitlement enforcement, revocation, and token-expiry E2E on the approved zero-cost deployment. |
| 25 — current persistence/coordination contract | 🔴 BLOCKED | Current deployed architecture is D1 + Durable Objects. Historical Redis/TLS/ACL evidence is not evidence for this architecture. | Reconcile criterion 25 against the deployed D1/DO contract; prove required ordering, idempotency, durable state, recovery, and fail-closed behavior. Do not introduce Redis to satisfy a stale document. |
| 30 — backup and restore | 🔴 BLOCKED | D1/DO persistence is deployed; no current production restore drill is evidenced. | Owner-controlled backup/export, restore to an isolated target, integrity/read-after-restore checks, and signed/custodied result. The legacy SQLite runbook is not a D1 restore result. |
| 31 — encrypted off-host backup and key custody | 🔴 BLOCKED | No current off-host encrypted backup and separate key-custody evidence is recorded. | Prove encrypted off-host copy, independently controlled key, retention, access restriction, and a successful restore drill without exposing key material. |
| 34 — D1/DO persistence and recovery | 🟡 PARTIAL | D1 and Durable Objects are deployed and queried; production controls are readable. | Persistence across restart/eviction, recovery/failover behavior, and restored-state integrity evidence. |
| 35 — Worker health and transport security | 🟡 PARTIAL | Public health/readiness returned HTTP 200; service-binding architecture exists. | Production TLS/certificate acceptance, runtime origin checks, and health/readiness behavior under provider/backend failure. |
| 36 — public WSS ingress and lifecycle | 🟡 PARTIAL | Public WSS Worker and Origin service binding exist; strict smoke defaults require authenticated Binance and Global OFF when dispatched. | Authenticated 101, real Binance event through the deployed Worker, pair-switch unsubscribe, app-exit close, persisted OFF, and Android WebView E2E. |
| 38 — monitoring and observability | 🟡 PARTIAL | Native backend logs/traces are enabled; public/origin Worker logs/traces remain disabled. | Zero-cost operational telemetry, retention/access controls, owner-visible monitoring, and verified incident correlation without enabling billable services. |
| 39 — alert delivery and recovery | 🟡 PARTIAL | Alert/recovery code and regression tests exist. | Actual no-cost alert delivery, human acknowledgement, escalation, resolution, and recovery-drill evidence. |

**Formal score: 0/10 accepted.** Partial source/deployment evidence is not a closed criterion. No green status is assigned in this dossier.

## Five parallel workstreams inside Gate 10

These are concurrent work packages within the existing Gate 10, not additional stages.

1. **Identity and secret boundary — criteria 8 + 20.** Validate owner-bound secrets, sign-in, entitlement, token expiry, and revocation. No credential values belong in GitHub issues, logs, or this dossier.
2. **D1/DO architecture and durable state — criteria 25 + 34.** Replace obsolete Redis assumptions with the actual D1/DO contract and verify ordering, idempotency, restart/eviction recovery, and fail-closed behavior.
3. **Backup and disaster recovery — criteria 30 + 31.** Design and execute the D1/DO-compatible backup, off-host encryption, key custody, and restore evidence. Do not run the old SQLite drill against an unrelated database.
4. **WSS ingress and runtime security — criteria 35 + 36.** Prove TLS, authenticated upgrade, actual provider event, single-pair lifecycle, app-exit shutdown, and persisted Global OFF.
5. **Operations and incident response — criteria 38 + 39.** Establish bounded zero-cost observability, access/retention controls, real alert delivery, acknowledgement, escalation, and recovery.

Parallel work is allowed only where files/contracts do not overlap. Production activation remains deliberate and owner-controlled. A missing owner-side proof does not justify inventing a success or bypassing authentication.

## Closure sequence within the existing Stage 1

1. Reconcile criterion 25 to D1/DO and complete the owner-side persistence/backup design.
2. Complete owner-controlled proof for criteria 8, 20, 25, 30, 31, 34, 35, 36, 38, and 39; mark each green only when its acceptance evidence exists.
3. Close Gate 10 (10/10 accepted).
4. Run Android E2E after Gate 10: real authenticated market-data path, selected-pair-only stream, pair-switch unsubscribe, app-exit shutdown, manual OFF persistence, chart/data rendering, and controls.
5. Close Stage 1 only after the E2E evidence passes. Then proceed through Stages 2–6 in their existing order.

No synthetic market data, CI-only green claims, new stages, or changes to the selected-pair/OFF lifecycle are permitted.
