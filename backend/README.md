# DEZZTA CHART Backend

Python backend foundation for the React/TypeScript application.

## Requirements

- Python 3.10 or newer.
- No Databento account or API key is required to run the health/status/catalog scaffold.

## Local setup

From the repository root:

```bash
cd backend
python -m venv .venv
```

Activate the virtual environment, then install dependencies:

```bash
pip install -r requirements-dev.txt
```

Copy `.env.example` to `.env` for local configuration. The authenticated
OHLCV WebSocket and REST snapshot routes require a verified Firebase ID token
and an active per-instrument entitlement. The frontend obtains the ID token from
its authentication provider; do not put a static WebSocket token or provider
secret in the browser bundle. Keep provider switches off and leave
`DATABENTO_API_KEY` empty unless a separate provider-access review has been
completed. Never commit `.env` or share secrets.

Start the service:

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

## HTTP endpoints

- `GET http://127.0.0.1:8000/health`
- `GET http://127.0.0.1:8000/v1/market-data/status`
- `GET http://127.0.0.1:8000/v1/instruments`
- `GET http://127.0.0.1:8000/v1/instruments?root=ES` (also NQ and GC)

The instrument endpoint currently returns the supported product roots and an
empty contract list. It will only list expiry-specific outright futures after
validated provider instrument definitions are supplied. It does not invent
contract months, choose a front month, or apply an automatic rollover rule.
Spread instruments and unsupported roots are excluded.

## Definition adapter

`app/databento_definitions.py` converts Databento DBN-like instrument
definition record objects into plain Python mappings. It preserves provider
numeric units and record order, and validates required attributes. It is a
pure adapter: it does not create a Databento client, connect to a feed, read
credentials, or download provider data.

The mappings can be passed to `InstrumentCatalog.replace_definitions()`
after a trusted definition source has been separately configured and reviewed.

## Instrument definition lifecycle

The in-memory catalog supports two distinct update paths:

- `replace_definitions(rows)` replaces a complete authoritative snapshot; contracts omitted from that snapshot are removed.
- `upsert_definition(row)` inserts or updates one contract using the provider event timestamp.
- `delete_definition(publisher_id, instrument_id, event_ts_ns)` applies a timestamped deletion and retains a tombstone.

Incremental events are ordered by `ts_event`: older updates cannot overwrite newer definitions, older deletes cannot remove newer definitions, and delayed updates cannot resurrect a deleted contract. Contract identity is scoped by dataset, publisher ID, and instrument ID. These lifecycle methods are currently in-memory only; no provider event consumer or persistent store is connected.

## WebSocket

Local development: `ws://127.0.0.1:8000/ws/market-data`  
Production: `wss://<public-host>/ws/market-data` (only after HTTPS/TLS and reverse-proxy acceptance).

Production clients authenticate in two steps. First, obtain a Firebase
Authentication ID token from the configured client authentication provider and
exchange it over HTTPS:

```http
POST /v1/auth/websocket-ticket
Authorization: Bearer FIREBASE_ID_TOKEN
```

The backend verifies the Firebase token with Firebase Admin (including the
configured revocation check) and returns a purpose-bound, short-lived,
single-use WebSocket ticket. The current ticket TTL is 90 seconds. The ticket
store consumes the ticket once; production deployments must use the shared
Redis-backed guard/ticket store rather than the process-local in-memory
fallback.

Then connect to the WebSocket endpoint and send the ticket as the first frame:

```json
{"type":"auth","ticket":"ONE_TIME_WEBSOCKET_TICKET"}
```

Production durable consumer ACK is an opt-in capability. It is disabled by
default and is advertised only when `WEBSOCKET_CONSUMER_ACK_ENABLED=true`,
the shared Redis guard is available, and the authenticated client supplies a
stable installation identifier. The web client stores that non-secret
identifier in browser local storage; if persistent storage is unavailable, it
does not negotiate ACK and ordinary OHLCV streaming remains available.

When enabled, each account/installation/exact-series tuple obtains an
exclusive Redis lease. Only after winning that lease does the backend allocate
a monotonic fencing token in the configured SQLite database. The route records
each successfully sent event in a bounded connection ledger, verifies the
sequence and SHA-256 digest on ACK, checks lease ownership, commits the durable
receipt, and only then sends `market_data.acknowledged`. Duplicate ACKs for
the same durable event are idempotent. Lease loss, stale fences, malformed
ACKs, or receipt-storage errors fail closed.

**Storage topology requirement:** the SQLite file configured by
`INSTRUMENT_REGISTRY_DB_PATH` must be durable and shared by every backend
process that can own the same account/installation/series receipt. A local
SQLite file copied independently to multiple hosts is not a cluster-wide
receipt database. Keep ACK disabled for multi-host deployments until the
owner has verified a single-writer/shared-volume topology or moved receipts
to a cluster-wide durable store. Redis TLS/ACL, persistent-volume restore,
public WSS, real Firebase identity/entitlement, and browser/Android E2E
acceptance remain separate release gates. CI route tests use isolated test
Redis and SQLite; they do not prove a public production endpoint.

The shared Redis ACL must permit the exact ACK lease key pattern
`~dezzta:{ohlcv-ack-*}:lease` for `SET`, `GET`, `EVAL`, `PEXPIRE`, and
`DEL`; keep all other key namespaces denied. CI verifies this against a real
TLS-only Redis server with an ephemeral least-privilege ACL user.

The backend consumes the ticket and derives the account subject from the
stored verified identity; the client cannot choose the account subject. Direct
Firebase-token authentication in the WebSocket frame is retained only as a
non-production compatibility path and is rejected when `APP_ENV=production`.

Never put Firebase ID tokens, WebSocket tickets, Redis credentials, or signing
secrets in URL query parameters, browser bundles, logs, or source control. The
ticket lifecycle and its repository failure matrix are implemented and covered
by CI. Production release remains blocked on real Firebase-project signed-token
and entitlement E2E, owner-host shared Redis/TLS/ACL and ticket-store operation,
public HTTPS/WSS deployment verification, and browser/Android WebView acceptance.

After authentication, the server sends a status message. The client must then send
one version 1 subscription with the exact verified series identity:

```json
{
  "type": "market_data.subscribe",
  "version": 1,
  "series": {
    "dataset": "GLBX.MDP3",
    "publisherId": 1,
    "instrumentId": 123,
    "rawSymbol": "ESZ6",
    "timeframe": "1s",
    "bucketPolicy": "UTC_LEGACY",
    "calendarId": "",
    "calendarVersion": ""
  }
}
```

The server responds with a `market_data.ohlcv.snapshot` envelope containing
`streamId` and `watermark`, followed by ordered
`market_data.ohlcv.update` events. The outer event sequence is scoped to the
subscription and is distinct from the local bar revision sequence.

Snapshot query and subscription registration occur synchronously on the same
asyncio event loop, with no await between them. This creates an atomic
snapshot/watermark boundary relative to the single-writer ingestion loop.
Accepted base and derived bar revisions are fanned out only to exact matching
series subscriptions. Bucket identity is part of the exact series key: omitted
`bucketPolicy` defaults to `UTC_LEGACY`; `UTC_FIXED_V1` is a separate UTC-aligned
intraday series. Calendar identifiers are currently rejected because no
calendar-based policy is enabled. REST snapshots accept the corresponding
`bucket_policy`, `calendar_id`, and `calendar_version` query parameters.

Each client has a bounded queue. If it fills, the server closes that connection
with code 1013; the client must reconnect and request a new snapshot. Updates
are never silently skipped to keep a slow client connected. This is in-memory
delivery only: server restart, process loss, and reconnect require a fresh
snapshot. No provider connection or live feed is implied by a successful
WebSocket subscription.

## Authenticated gateway snapshot installation

Production gateway startup requires an owner-pinned Ed25519 public-key
allow-list in `OHLCV_SNAPSHOT_TRUSTED_KEYS_JSON`. The authoritative source
host signs the snapshot manifest after the canonical content digest is
computed. The signature binds source ID, generation ID, high-water cursor,
retention floor, bar-retention policy, row count, snapshot format version,
and SHA-256 digest. The gateway verifies the signature before committing the
immutable receipt and before constructing a Redis client.

Generate the keypair on the authoritative source host, outside the repository
and container build context:

```bash
python scripts/generate_snapshot_signing_key.py --directory /etc/dezzta/snapshot-signing-keys
```

The private PEM is created with owner-only permissions (0600) and is never
printed. Configure `OHLCV_SNAPSHOT_SIGNING_KEY_FILE` and
`OHLCV_SNAPSHOT_SIGNING_KEY_ID` only on the source host. A snapshot export
callback loads the key using
`load_snapshot_signing_key_from_environment()`, then passes the returned
`signing_key` and `signing_key_id` to `export_global_snapshot()`.

Configure the gateway with the matching public key in
`OHLCV_SNAPSHOT_TRUSTED_KEYS_JSON`, for example:

```json
{"0123456789abcdef":"BASE64_RAW_ED25519_PUBLIC_KEY"}
```

Multiple key IDs may be present during planned rotation. Add the new public
key to every gateway before switching the source signer; remove the old key
from active trust only after all required gateways accept the new key. Keep
historical public keys in owner-controlled audit storage. A compromised key
must be removed from active trust immediately and requires a newly signed
snapshot. Never copy private key material into this repository or expose it
in logs, receipts, tickets, browser bundles, or chat.

Development snapshots may remain content-only. Production gateway startup
rejects missing, unsigned, unknown-key, altered, or invalidly signed snapshots
before Redis client creation. CI uses ephemeral test keys; it does not
provision owner-host keys or prove a real owner-host transfer. Gate 25 remains
open until source-host private-key custody, gateway public-key configuration,
and real transfer acceptance are independently verified.

## Tests

```bash
pip install -r requirements-dev.txt
pytest
```

## Current limitations

- Optional Databento SDK source adapters and a bounded OHLCV ingestion/provider lifecycle are present, but no production provider key or session is configured or verified for this project.
- Provider live and historical features remain disabled by default. Enabling them requires a separate review of account entitlements, exchange licensing, explicit symbols, historical query costs, and operational limits.
- Provider instrument definitions are not automatically refreshed on a schedule. The in-memory catalog is empty until trusted definitions are loaded.
- The authenticated WebSocket supports exact-series OHLCV snapshots and bounded updates. Subscription identity includes bucket policy and calendar identity; the currently enabled policies are `UTC_LEGACY` and `UTC_FIXED_V1`, while calendar-based CME session aggregation remains disabled. Order-book/MBO events are not implemented.
- The default application mode remains source-SQLite/provider-backed and does not silently activate the Redis relay. An opt-in relay path is implemented with a durable SQLite source outbox/checkpoint, a Redis Streams publisher, generation-scoped gateway consumer groups, durable replica snapshots/checkpoints, bounded replay, and apply-before-ACK behavior. The publisher and gateway runtime factories require explicit owner injection and verified global-snapshot evidence; production activation is intentionally fail-closed until authenticated snapshot transfer and owner-host Redis TLS/ACL configuration are supplied.
- Repository CI includes two independent ASGI gateway processes with separate SQLite replicas and Redis consumers, actual WebSocket fan-out, cursor replay, controlled Redis TCP-path interruption/recovery, and coordinated snapshot-generation replacement. These are CI integration scenarios, not proof of public WSS, production Redis server failover, production snapshot distribution, or Android WebView acceptance.
- Normalized OHLCV bars and coverage intervals are persisted in SQLite, and bounded explicit historical gap recovery is implemented. The in-memory pipeline/catalog and WebSocket queues remain process-local; cross-process delivery is provided only by the explicitly configured Redis relay. Provider definitions are not automatically refreshed on a schedule.
- With default settings, the status endpoint correctly reports the provider as disconnected; this is not evidence of a working external feed.
- Review CORS, TLS, hosting access controls, and WebSocket authentication before public deployment.

## Consistent SQLite backups

The backend includes `app.sqlite_backup.create_consistent_sqlite_backup()`
for creating a transactionally consistent local snapshot of a file-backed
SQLite database. It uses SQLite's Online Backup API, validates the completed
snapshot with `PRAGMA integrity_check`, writes to a temporary file in the
destination directory, and atomically replaces the destination only after the
backup passes validation. The temporary snapshot is restricted to owner-only
permissions where the filesystem supports POSIX modes.

Example from the `backend/` directory:

```python
from app.sqlite_backup import create_consistent_sqlite_backup

create_consistent_sqlite_backup(
    "/data/dezzta-chart.sqlite3",
    "/data/backups/dezzta-chart-2026-11-08.sqlite3",
)
```

This helper provides a local consistent snapshot only. It does **not** encrypt,
upload, schedule, retain, or restore off-host backups. Production backup
operations still require an independently managed encryption/key process,
off-host storage, retention policy, and a tested restore drill. Do not treat a
copy of a live SQLite database file (or a Fly Volume snapshot alone) as a
substitute for this Online Backup API workflow and a verified recovery plan.

## Container deployment

A portable, non-root backend image is defined in `backend/Dockerfile`. It reads the
platform-provided `PORT`, exposes `/health` for liveness checks, and keeps provider
features off unless explicitly configured. See [`docs/BACKEND_DEPLOYMENT.md`](../docs/BACKEND_DEPLOYMENT.md)
for container build, smoke-test, CORS, and safe deployment guidance.


## Phase 2 — Databento OHLCV ingestion

Everything is **off by default**; without `DATABENTO_API_KEY` the backend starts normally and
`GET /v1/market-data/status` reports `ohlcv.state = "disconnected"`.

Environment variables: `DATABENTO_API_KEY`, `DATABENTO_DATASET`, `DATABENTO_LIVE_ENABLED`,
`DATABENTO_LIVE_SYMBOLS` (explicit contracts), `DATABENTO_HISTORICAL_ENABLED`,
`DATABENTO_DEFINITION_SYMBOLS`, `DATABENTO_HISTORICAL_MAX_SPAN_HOURS`,
`DATABENTO_HISTORICAL_WINDOW_MINUTES`, `INSTRUMENT_ROOTS`, `OHLCV_QUEUE_MAX`, `OHLCV_MAX_RESPONSE_BARS`.

Modules: `symbology.py` (identity/validity), `databento_ohlcv.py` (record -> bar), `aggregation.py`,
`coverage.py`, `ingest.py` (bounded single writer), `provider.py` (lifecycle, backfill),
`databento_sources.py` (SDK wrappers, UNVERIFIED, lazily imported).

Tests need no network and no API key. Async tests use `asyncio.run`, so no extra pytest plugin is needed.
Historical queries can cost money on the provider side: keep spans small.

Live ingestion also requires point-in-time instrument definitions. Set
`DATABENTO_HISTORICAL_ENABLED=true` and explicitly configure
`DATABENTO_DEFINITION_SYMBOLS` (for example `ES.FUT`) so startup can resolve
provider instrument IDs before accepting OHLCV records. This definitions request
is an explicit provider-data operation; keep the configured symbol scope narrow.
Live OHLCV observations do not establish continuous time coverage because
Databento omits intervals without trades. Only successful historical query
windows mark per-instrument coverage as complete.


## Persistent canonical instrument registry

The backend now initializes a file-backed SQLite registry at
\`INSTRUMENT_REGISTRY_DB_PATH\` (default:
\`./data/instrument_registry.sqlite3\`). The internal registry stores immutable
canonical instrument records and provider-scoped, point-in-time mappings.
It is intentionally not exposed through public write endpoints before Firebase
authentication and per-instrument entitlements are implemented.

For deployment, mount a persistent volume at the configured database path.
An ephemeral container filesystem will lose its database when the instance is
replaced. This adapter is intended for a single backend instance; review
\`docs/PERSISTENT_INSTRUMENT_REGISTRY.md\` before production deployment.


## Android / Termux compatibility

Termux is an Android/Bionic environment and is not equivalent to the Linux container used by CI. For native Termux use, install platform-native Python dependencies through the official Termux package repository where available. In particular, the backend requires `cryptography>=50,<51`; the official Termux `python-cryptography` package recipe currently declares version 50.0.2 and includes Android-specific Rust/Python linking configuration.

Prefer the Termux-maintained `python-cryptography` package over attempting a generic PyPI source build on-device. Verify that the installed package version satisfies the backend requirement and that the exact interpreter used to run the project can import `cryptography`. A standard isolated virtual environment does not automatically expose packages installed into Termux's system Python; if using a virtual environment, its system-site-package visibility must be configured intentionally. Do not relax the encryption dependency or replace AES-GCM with a weaker or custom implementation to work around installation issues.

The native SQLite backup helper can be tested independently of encryption, but a successful SQLite snapshot/restore does not certify encrypted backup support. See [Android/Termux readiness](../docs/ANDROID_TERMUX_STATUS.md) for the current device evidence and acceptance gates.
