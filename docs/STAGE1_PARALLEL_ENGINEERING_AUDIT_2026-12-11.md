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
