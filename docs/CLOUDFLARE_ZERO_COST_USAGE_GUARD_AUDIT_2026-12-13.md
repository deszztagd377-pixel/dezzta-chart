# Cloudflare ZERO-COST Usage Guard Audit — 13 December 2026

**Repository:** `deszztagd377-pixel/dezzta-chart`  
**Branch:** `work/cloudflare-native-backend`  
**Audited HEAD:** `3765b3d192da49b75b718910fd10f3c7f9caf508`  
**Scope:** read-only source/configuration and provider-limit audit. No runtime code, production setting, billing setting, secret, DNS, deployment, or Server Master state was changed.

## Executive finding

The project has an owner-controlled Server Master ON/OFF control, but the audited source does **not** currently implement an independent daily usage-budget guard that automatically switches the shared service OFF before a Cloudflare Free quota is exhausted.

Do not describe the existing manual switch as an automatic quota guard. These are separate controls:

1. **Owner Server Master:** manual shared ON/OFF authority; owner-only.
2. **Daily Usage Guard:** proposed independent fail-closed policy, requiring reliable usage measurements and a conservative reserve below provider limits.

The user reports that the Cloudflare dashboard currently shows Workers Free active. This audit did not independently verify the account subscription: Cloudflare Billing API reads for subscriptions, usage and spending policies previously returned HTTP 403 because the connected authorization lacks `billing:read`. Account-wide billing status therefore remains unverified by API.

## Exact source findings

### Server Master

At the audited HEAD, `cloudflare/native-backend/worker.mjs` implements the owner check and writes the shared `websocket_server_control` state. On OFF, it calls Quote Hub `/internal/stop`. It does not read daily account usage or enforce a quota threshold before ON or during operation.

The existing owner-only switch must not be reimplemented. The next safety work should extend the architecture without weakening owner authorization or changing the live control.

### Durable Object persistence cost

At `cloudflare/native-backend/quote-hub.mjs`, `publishTick()` persists an accepted latest quote into the Durable Object SQLite `latest_quotes` table for each matching canonical identity. The SQL UPSERT only writes when the provider timestamp is not older than the stored timestamp. A stale tick can therefore be rejected without a write.

A theoretical planning scenario, **not a claim about observed provider cadence**:

- 1 accepted persisted update/second for one canonical identity = 86,400 attempted updates/day.
- 2 identities at that rate = 172,800 attempted updates/day.
- If every update changes a row, the second scenario exceeds a 100,000 rows-written/day Free allowance for that metered database scope.

Actual rows written depend on provider cadence, timestamp changes, identities mapped to each raw symbol, and whether the conditional UPSERT writes a row. Measure before enabling sustained traffic. Do not infer actual usage from the theoretical scenario.

## Official Cloudflare limits checked 13 Dec 2026

Cloudflare's current documentation states:

- Workers Free: 100,000 requests/day.
- Durable Objects Free: 100,000 requests/day and 13,000 GB-s/day.
- SQLite-backed Durable Objects Free: 5 million rows read/day, 100,000 rows written/day, and 5 GB storage.
- D1 Free: 5 million rows read/day, 100,000 rows written/day, and 5 GB total storage.
- Free daily allowances reset at 00:00 UTC (07:00 WIB).

On the Free plan, exceeding a daily free allowance causes further operations of that type to fail; it is not converted into paid overage by that Free-plan behavior. This protects against an overage charge for those Free-plan meters, but can cause service degradation or interruption. It does not prove that every product in the Cloudflare account is on a Free plan.

Sources:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/durable-objects/platform/limits/
- https://developers.cloudflare.com/d1/platform/pricing/

## Why a naive in-app counter is unsafe

A counter stored in D1 or Durable Object SQLite and incremented for every request/tick creates additional metered reads/writes. It can consume the same limited quota it is meant to protect. An in-memory counter alone can be lost on isolate restart, object eviction, or hibernation and can undercount. A delayed or incomplete analytics sample can also understate usage.

Therefore, do not add per-event D1 accounting or rely only on in-memory counters as the authoritative account-wide meter.

## Required design before implementing an automatic guard

1. Define the exact meter scope for every relevant product: Workers requests, Durable Objects requests/duration, DO SQLite rows read/written/storage, and D1 rows read/written/storage. Do not collapse them into one guessed percentage.
2. Obtain a reliable, read-only source for current daily usage and reset time. Validate its freshness, coverage across all project Workers/DOs, and update delay. The current Cloudflare connection lacks Billing Read; do not place an account-wide API token in the public APK.
3. Use a conservative reserve below each Free limit, based on observed baseline and measurement lag. Threshold values must be derived from measurements, not guessed.
4. If a metric is missing, stale, incomplete, or over threshold, fail closed: block new Server Master activation and request owner-authorized shutdown. Keep the persisted Server Master state OFF; do not auto-enable at reset.
5. Keep manual owner OFF authoritative at all times. Automatic protection may turn service OFF but must never turn it ON.
6. Avoid recording every market-data event in D1 just to count usage. Batch/aggregate telemetry only after proving its own storage cost and restart/hibernation correctness.
7. Test threshold boundaries, reset rollover at 00:00 UTC, stale metrics, provider/API outage, DO restart/hibernation, repeated OFF, owner authorization, and shutdown failure. A failed shutdown must be surfaced as unconfirmed, not reported as successful.
8. Keep Workers Paid disabled. If the account is ever on a Paid plan, Free-quota behavior is no longer a billing guarantee; account-level spending limits and all separate product charges must be checked by an authorized account owner.

## Current decision

- Manual owner Server Master: existing implementation retained; no state change made.
- Automatic daily usage guard: **NOT IMPLEMENTED / NOT ACCEPTED**.
- Cloudflare dashboard Free status: user-reported; account Billing API verification unavailable.
- Account-wide ZERO COST: **UNVERIFIED**.
- No deployment, DNS change, secret mutation, billing mutation, provider activation, or Server Master toggle was performed.
