# Standalone local-history storage decision record

Date: 2026-12-11
Branch: `work/cloudflare-native-backend`
Baseline: `66e7122eabd1e8fce1fab1fc343f4d80e4e99795`
Scope: Stage 1 storage-engine selection and compatibility gate.
Status: CANDIDATE SELECTED FOR SPIKE; NOT YET APPROVED FOR PRODUCTION INTEGRATION.
Cost: ZERO COST.

## Requirement

The APK must keep validated historical market series across chart navigation, app restarts and network loss, while the live WSS connection remains independent. The existing in-memory `MarketDataSeriesStore` is a React-facing snapshot cache, not a durable database. Do not turn it into a database or replace it with localStorage.

The storage layer must support:
- Android app-private persistent storage.
- Atomic batch writes and indexed range reads.
- Idempotent upsert of candle revisions by exact series identity and timestamp.
- Schema migrations and corruption detection/recovery.
- Bounded retention and storage-pressure reporting.
- Provenance: provider, dataset, canonical instrument, venue, interval, calendar/session, provider timestamp, receive timestamp and schema version.
- The same repository contract for local history and remote downloads.
- No synthetic production candles and no fake trade volume.

## Candidate comparison

### Candidate A — `@capacitor-community/sqlite@7.0.3`

Evidence:
- Version 7.0.3 declares peer dependency `@capacitor/core >=7.0.0`, matching the current generated Capacitor 7.4.3 wrapper.
- Package license is MIT.
- Android uses a native SQLite database in the app-private `data/data/<package>/databases` directory.
- Web support uses the same SQLite API through `jeep-sqlite` and IndexedDB-backed storage.
- The API documents explicit SQL transactions and parameterized `run` / `query` operations.
- Upstream documentation warns that SQLCipher is bundled even for unencrypted databases and may create encryption-export reporting obligations.

Sources:
- https://github.com/capacitor-community/sqlite/tree/v7.0.3
- https://github.com/capacitor-community/sqlite/blob/v7.0.3/package.json
- https://github.com/capacitor-community/sqlite/blob/v7.0.3/docs/API.md
- https://github.com/capacitor-community/sqlite/blob/v7.0.3/docs/Web-Usage.md

Assessment:
- Best current candidate for one repository API spanning Android native storage and browser preview.
- Requires exact build validation with the existing Capacitor 7.4.3 temporary wrapper, Gradle 8/JDK 21 and Android SDK 35.
- Must test plugin initialization, first database open, transaction rollback, concurrent readers, process death, app restart and database corruption.
- Must resolve whether SQLCipher encryption is enabled, how the encryption secret is stored/recovered, and whether distribution compliance is acceptable before shipping.
- Do not install the plugin as a floating/latest dependency. Pin exact versions and commit the lockfile.

### Candidate B — Browser IndexedDB directly

Assessment:
- No native plugin or SQL dependency.
- Supports transactional storage and indexed range queries.
- Capacitor documentation notes that WebView storage can be evicted under device storage pressure; Android exposes a persisted-storage API, but support and persistence grants must be measured on the exact Android WebView target.
- Suitable as a fallback/cache only if persistence behavior is demonstrated and the app can recover by re-downloading data.
- Not selected as the primary native store for this requirement.

Source:
- https://capacitorjs.com/docs/v8/guides/storage
- https://capacitorjs.com/docs/android

### Candidate C — Capacitor Preferences / localStorage

Rejected for OHLCV history:
- Designed for small key/value preferences, not large, indexed or transactional market history.
- Keep it for UI preferences only.

Source:
- https://capacitorjs.com/docs/apis/preferences

## Decision

Proceed with a zero-cost compatibility spike for Candidate A, exact version `@capacitor-community/sqlite@7.0.3`, before production integration. This is a candidate selection, not an assertion that the plugin is already integrated or validated.

The spike must not change existing chart contracts or add a competing storage implementation. If the plugin fails compatibility, encryption compliance or process-restart tests, stop and compare a small custom Android SQLite bridge against direct IndexedDB with persistence request. Do not silently downgrade durability requirements.

## Proposed repository boundary

Keep the existing chart-facing `MarketDataSeriesStore` in-memory and transport-agnostic. Add a separate asynchronous durable repository interface for operations such as:
- initialize / migrate;
- read a validated series range;
- atomically upsert a batch;
- read series metadata and freshness;
- enforce bounded retention;
- run integrity and recovery checks.

Remote provider adapters and local repository reads must both produce the existing validated series shape. The chart and indicator consumers should continue to receive immutable snapshots through the existing series store. This avoids coupling React components directly to SQLite.

Do not introduce a new `local` source/status literal until all source/status consumers, UI labels and stale-data rules are audited. Cached data must never be labelled live. A cached snapshot can be available while the live connection is offline; freshness and transport state must remain separate.

## Required compatibility spike acceptance

1. Exact pinned Capacitor 7.4.3 + SQLite plugin 7.0.3 install and lockfile reproducibility.
2. Temporary Android wrapper generation, `cap sync`, Gradle build and APK signature checks.
3. Database creation in app-private storage; no external/shared storage permissions.
4. Schema migration from empty database and from previous schema version.
5. Atomic multi-bar insert/update; simulated failure rolls back all rows.
6. Parameterized time-range query returns sorted bars with correct inclusive/exclusive boundaries.
7. Duplicate timestamp updates are deterministic and idempotent.
8. Kill/relaunch app; data survives process death.
9. Simulate interrupted write and corrupted database; recover without inventing data.
10. Measure cold-open latency, batch-write latency, range-read latency, database size and memory use on a physical Android device.
11. Verify SQLCipher key storage and recovery; no key or provider secret in APK source/assets/logs.
12. Verify browser preview works through the plugin's web store or is explicitly isolated behind the same repository interface.

## Governance

This is Stage 1 work only. It does not create a new stage, close any of the ten red Stage 1 criteria, change the provisional 30/40 score, close Gate 10, or authorize Stage 2. No market-data provider is activated and no real D1 rows are seeded by this decision.
