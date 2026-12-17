# Stage 1 parallel engineering audit — 11 December 2026

Branch: `work/cloudflare-native-backend`
Audited source checkpoint: `83f3c28863839c9864cb1c1a5ad84717d598ea7e`
Related PR: [#66 — Cloudflare-native backend foundation](https://github.com/deszztagd377-pixel/dezzta-chart/pull/66)

This record is Stage 1 engineering evidence only. It does not add a project stage, authorize Stage 2, award acceptance points, approve BIQUOTE, or authorize deployment.

## 1. Exact-head verification

- PR #66 remains OPEN, DRAFT and unmerged.
- Exact-head Automated Tests PR run [48794356056](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48794356056) completed SUCCESS.
- The CI job ran the Cloudflare-native quote-hub parser contract, D1 backend contract, frontend tests/typecheck/build, isolated workerd/ASGI WebSocket checks and backend tests.
- Five container image build/smoke/scan/report steps were skipped by the Standalone branch condition. This run is not evidence that those container steps passed.
- Android debug APK workflow [48794342206](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48794342206) completed SUCCESS. It generated a temporary Capacitor 7 wrapper and assembled a debug APK. The release-publication step was skipped. No physical-device install, lifecycle or network-handover acceptance is claimed.
- No Vercel deployment, Cloudflare deployment, public WSS cutover, production D1 seeding, secret mutation or provider activation occurred.

## 2. WebSocket architecture finding — multi-symbol is not yet proven on Cloudflare

The existing FastAPI adapter `backend/app/providers/biquote_signalr.py` maintains one SignalR socket and synchronizes a set of demanded symbols using batched `Subscribe` and `Unsubscribe` invocations. It is explicitly a reference-counted multi-symbol adapter.

The Cloudflare implementation in `cloudflare/native-backend/quote-hub.mjs` is materially narrower:

- One Durable Object instance is routed per canonical instrument.
- Each instance holds one `rawSymbol` and one `quoteIdentity`.
- It subscribes upstream with a one-element symbol array.
- D1 migration `0002_server_master.sql` rebuilds `active_quote_hubs` as a global singleton row (`id = 1`) with one `canonical_id`.
- A second different canonical instrument is rejected by the global lease.

Therefore the current Cloudflare branch does **not** demonstrate 150+ simultaneous active quote instruments. A 150+ catalogue target is not equivalent to 150+ simultaneous live subscriptions. The current one-symbol Cloudflare path must not replace the already-multiplexed FastAPI adapter on the assumption of feature parity.

The provider's ability to accept an array of symbols is evidenced by the existing FastAPI adapter's protocol implementation, but the provider's contractual/operational maximum symbols, message rate, connection quota and plan-specific limits have not been verified. Do not invent a capacity number.

### Required design before changing the Cloudflare data plane

1. Obtain authoritative BIQUOTE limits and confirm the permitted subscription pattern and reconnect behavior.
2. Select either one multiplexed Durable Object or bounded symbol-shard Durable Objects. The choice must include explicit maximum active symbols per hub, maximum hubs, per-user entitlement fanout, upstream connection count, and request/CPU/GB-s limits.
3. Keep one canonical identity and entitlement check per instrument. A shared upstream connection must never imply shared user authorization.
4. Track subscriptions by canonical ID and raw provider symbol; route every incoming tick only to matching authorized sockets.
5. Add acknowledged subscribe/unsubscribe state, reconnect resubscription, duplicate-symbol reference counting, lease expiry, and Server Master OFF drain tests.
6. Add actual Miniflare/workerd tests for the native `BiquoteQuoteHub` class. Current `quote-hub.node-test.mjs` tests frame/tick parsing only; it does not instantiate the Durable Object or prove upstream lifecycle, fanout, D1 lease concurrency or restart recovery.
7. Do not seed production D1 or activate the provider until owner approval and verified provider limits exist.

## 3. Real-data boundary

The repository has a real upstream BIQUOTE SignalR smoke result on an earlier exact source checkpoint, but that proves upstream tick receipt only. It does not prove authenticated Cloudflare WSS, React chart delivery, Android delivery, or production permission to activate the source.

Production source approval remains OFF. The Cloudflare D1 catalogue, provider mappings and entitlements remain unseeded. No synthetic quote, OHLC candle, last price or volume may be substituted and labelled as live. BIQUOTE indicative bid/ask/mid must remain distinct from exchange-traded OHLCV.

## 4. Standalone APK storage workstream

The existing chart-facing `MarketDataSeriesStore` is an in-memory snapshot cache. Durable local OHLCV history is not yet integrated. The recorded candidate `@capacitor-community/sqlite@7.0.3` is a design selection for a compatibility spike only; it is not installed or accepted.

Next Stage 1 proof must pin the exact plugin/toolchain and lockfile, build the temporary Capacitor Android wrapper, verify app-private database storage, migrations, atomic rollback, indexed range reads, idempotent candle revisions, process-death/restart persistence, corruption recovery and SQLCipher key handling. Physical-device latency/size/memory measurements remain required. The APK CI success above does not satisfy these storage checks.

No React component should call SQLite directly. Keep the in-memory chart snapshot contract and introduce a separate durable repository only after the compatibility spike passes. Cached data must never be labelled live.

## 5. Scanner boundary

Scanner implementation is intentionally deferred as requested. No Scanner feature was changed, no Scanner completion percentage was assigned, and no new Scanner implementation was created. Historical repository search in this audit did not establish the claimed 50% checkpoint; that is not a basis to recreate or declare Scanner complete. Resume only after the original checkpoint/source is located and the WebSocket acceptance gate is met.

## 6. Stage governance

The existing six-stage project structure is unchanged. Stage 1 remains active at 30/40 provisional; Gate 10 remains 0/10 and locked. Outstanding Stage 1 criteria remain 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39. Stages 2–6 remain gated. This audit awards no point and does not create or rename a stage.

## 7. Immediate engineering order

1. Add native Durable Object runtime tests before any multi-symbol refactor.
2. Resolve BIQUOTE subscription/capacity terms and the Cloudflare hub topology from authoritative evidence.
3. Implement the selected multi-symbol lifecycle with concurrency, authorization, fanout, reconnect and Server Master OFF tests.
4. Run exact-head CI; retain Standalone APK build evidence separately from physical-device acceptance.
5. Run the pinned SQLite compatibility spike and physical Android persistence checks.
6. Reconcile every Stage 1 red criterion against its acceptance matrix. Do not advance or mark any stage complete until its required evidence exists.

Cost and safety controls remain unchanged: no paid resources, no deployment, no provider activation, no production data seeding, no main-branch mutation, and no stage skipping.


## Exact-head verification and provider protocol update — 11 December 2026, 15:10 UTC

Source HEAD: `6f32a1f34e2330da25feacd03b68944f42b2df1a`.

### CI evidence

- Automated Tests PR run [48809231687](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48809231687): terminal SUCCESS. The job completed its native Durable Object runtime tests, frontend tests/typecheck/build, isolated workerd and FastAPI WebSocket contract tests, Redis TLS CA/hostname tests, backend tests, dependency audit and secret scan. Five backend-container build/smoke/scan/report steps are intentionally skipped by the Standalone branch condition; they are not counted as passed.
- Android APK run [48809215660](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48809215660): terminal SUCCESS. It built the exact source SHA, verified package identity `com.dezzta.chart`, verified APK signature and checksum, and wrote source provenance.
- APK artifact [16537100097](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48809215660/artifacts/16537100097), archive SHA-256 `a24e6cf4ab9d28ebf38651f1a1eafacdc61521f7682ac18eba1686719b0a9c5c`. The APK file SHA-256 recorded in the workflow log is `5819087d6e22afd54b2228d56fbf2b855057d1f56cc4094cf47655fec6020be4`. This remains a debug artifact, not a release-signed or physical-device-accepted APK. Artifact retention expires 18 December 2026.
- The native D1 migration reset defect is resolved: the exact-head runtime tests now pass. This closes that test defect only; it does not close Stage 1 criteria or production acceptance.

### Authoritative BIQUOTE protocol facts

Official documentation checked 11 December 2026:
- SignalR `Subscribe(string[] symbols)`, `Unsubscribe(string[] symbols)`, and `GetSubscriptions()` are documented. A single upstream connection can therefore request multiple symbols; the current Cloudflare one-symbol-per-DO design is narrower than the provider protocol. <https://api.biquote.io/docs/>
- The provider says the SignalR stream is currently not metered, but its documentation does **not** publish a maximum symbols-per-connection, maximum simultaneous connections, message-rate ceiling, or service-level guarantee. “Not metered” is not a capacity guarantee. <https://api.biquote.io/docs/> <https://api.biquote.io/terms.html>
- Provider documentation says tick updates are sampled, can be several seconds apart for quiet symbols, have no sequence numbers, and older updates may be dropped under load. Reconnect requires resubscription and history backfill. This must be reflected in stale/gap state; a socket reconnect alone is not proof of a gap-free feed. <https://api.biquote.io/docs/>
- Provider documentation lists roughly 1,700 catalogue instruments but about 280 with quotes at any time. Neither number is a contractual maximum for concurrent subscriptions. <https://api.biquote.io/docs/>
- FX/CFD tick `last` and `volume` are documented as zero; use bid/ask/mid for the indicative quote path and do not manufacture traded volume or footprint prints. <https://api.biquote.io/docs/>

### Engineering consequence / next implementation boundary

The provider protocol supports batched symbol subscriptions, so the next Cloudflare design must replace the global one-canonical-ID lease with a bounded multiplexed subscription registry. Each canonical instrument still needs independent ticket consumption, entitlement, raw-symbol mapping, subscriber membership, tick routing, and cleanup. The implementation must handle duplicate demand, acknowledged subscribe/unsubscribe, reconnect resubscription, gap/backfill markers, stale-symbol eviction, Server Master OFF drain, D1 lease fencing, DO restart/hibernation and concurrent updates.

Do not assign a 150-symbol production capacity number yet. First implement and test the bounded registry and deterministic fanout, then measure Cloudflare CPU/storage/socket lifecycle under load. Obtain a provider support/terms confirmation for operational caps before enabling production streams. BIQUOTE source approval remains OFF; no D1 catalogue or entitlement rows were seeded; no production ingress or endpoint cutover occurred.

### Standalone APK boundary

The exact-head APK build passed packaging/signature/checksum checks and the temporary SQLite plugin discovery/Gradle registration check. It still does not execute SQLite database operations. The plugin is not a committed runtime dependency; app-private DB creation, schema migration, transaction rollback, indexed reads, process-death persistence, corruption recovery, key handling and physical-device performance remain open. Do not count the debug APK build as local-history storage acceptance.

### Governance unchanged

The six-stage roadmap is unchanged. Stage 1 remains provisional 30/40; Gate 10 remains 0/10 locked; criteria 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39 remain open. No stage score is increased by CI success alone. Stage 2–6 are not declared complete. Scanner remains deferred and unscored. Deadline remains 24 December 2026.


## Latest execution checkpoint — 11 December 2026, 15:30 UTC

Current source HEAD: `ea2d7fb65891637dec77cbaebfd4a8b82b4d9054`.

### Regression failure and correction

- Automated Tests run [48812387357](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48812387357) exposed one failing regression test: `test_concurrent_real_catalogue_symbols_are_batched_on_one_signalr_connection`; 1,815 other backend tests passed.
- The failure was in the test transport fixture, not evidence of a provider outage: its handshake response used the literal text `\\x1e` rather than the SignalR record-separator control character. The fixture now returns `"{}" + chr(0x1e)` so the handshake parser receives the actual frame delimiter.
- Correction commit: `ea2d7fb65891637dec77cbaebfd4a8b82b4d9054`.
- Exact-head Automated Tests run [48813559058](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48813559058): backend test step reached SUCCESS; the overall workflow was still running dependency audit and final enforcement steps at the time of this checkpoint. Do not label the full workflow successful until terminal status is SUCCESS.

### Android retry and dependency resolution

- Exact-head APK run [48813559080](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48813559080) initially failed during Gradle dependency resolution: multiple existing Android Gradle Plugin transitive artifacts (including Google AutoValue, Error Prone, Dagger, Gson, SLF4J and Kotlin stdlib) could not be found at the configured Google Maven / Maven Central endpoints.
- No dependency versions or repository URLs were changed based on this single failure. The failed APK job was re-run to distinguish transient repository/network resolution from a deterministic configuration defect. At checkpoint time the rerun was still executing `assembleDebug`.
- Previous exact-head APK artifact is not carried forward as proof for this new commit. A fresh artifact and SHA-256 are required from a successful run on this exact source HEAD.

### Architecture and storage review

- The Cloudflare route still resolves each canonical instrument to a separate Durable Object, while D1 `active_quote_hubs` enforces a single global canonical instrument lease. This is an explicit blocker for Cloudflare multi-symbol fanout; no capacity claim or production activation is made.
- The existing FastAPI SignalR adapter already batches demanded symbols and has independent per-symbol leases. It remains intact; the Cloudflare implementation must not replace it until parity and load tests pass.
- The Android workflow still installs SQLite 7.0.3 only as a temporary compatibility spike, restores package manifests before Gradle assembly, and does not execute database operations. No durable SQLite repository or local OHLCV persistence has been integrated.
- PR #66 remains OPEN and DRAFT. No merge, deployment, D1 seeding, secret change, provider activation or public WSS cutover occurred.
- Six-stage roadmap unchanged; Stage 1 provisional 30/40 and Gate 10 0/10 remain unchanged. Scanner remains deferred and unscored.


## Cloudflare Durable Object outbound-WebSocket lifecycle — 11 December 2026

Official Cloudflare documentation reviewed for the native quote hub:

- Hibernation is available for WebSockets accepted by the Durable Object. Outbound WebSockets are not hibernatable.
- An active outbound WebSocket prevents Durable Object eviction for at most 15 minutes per connection. After that interval, the connection may remain open, but normal eviction rules resume.
- A Durable Object shutdown terminates its accepted client WebSocket connections. Cloudflare does not provide a reliable shutdown hook; state must be persisted incrementally and restart behavior must be designed explicitly.

Sources:
- https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/
- https://developers.cloudflare.com/changelog/post/2026-06-19-outbound-connections-keep-dos-alive/

Engineering consequences for this project:

1. Do not assume the upstream BIQUOTE SignalR connection can hibernate with the Durable Object.
2. A long-lived upstream connection can keep a DO non-hibernateable and billable; the 15-minute outbound-connection protection is not a guarantee of indefinite in-memory execution.
3. On DO shutdown, client WebSockets may be terminated. Clients must reconnect, reauthenticate with fresh single-use tickets, and restore subscriptions from durable state.
4. The new lease fencing token protects conditional cleanup, but it does not by itself recover an abandoned lease after an unannounced shutdown. A bounded lease-expiry/renewal design and restart tests are still required.
5. Add tests for abrupt DO restart, client reconnect, provider resubscribe, per-symbol gap/backfill state, stale lease takeover, and ensuring a stale owner cannot delete a renewed lease.
6. Do not implement periodic timers merely to force the DO to stay awake. Use explicit lifecycle, alarm, and lease semantics with measured cost.

This finding is an architecture constraint, not a production acceptance claim. It does not change the six-stage order or Stage 1 score.
