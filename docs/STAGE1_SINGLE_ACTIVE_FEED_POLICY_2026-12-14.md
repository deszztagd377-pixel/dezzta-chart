# Stage 1 — Single Active Market Feed and Daily Quota Policy

Date: 2026-12-14

## Purpose

Keep the application read-only and prevent multiple independent market streams from running at the same time. The frontend prevents this app instance from intentionally running more than one provider stream at a time. Switching the active chart/provider must close the previous stream.

## Frontend stream ownership

- Main chart stream is controlled by the main pair's explicit stream toggle.
- BIQUOTE streaming is active only while the chart tab is active, no Spot chart is selected, and the main chart stream is OFF.
- Binance Spot streaming is allowed only when the Spot instrument selected in the panel is the same canonical instrument currently opened in the main chart.
- When a panel becomes inactive, its WebSocket effect is cleaned up. BIQUOTE and Spot local toggles are reset when their eligibility is lost; the main-chart stream remains controlled by its explicit toggle.
- Opening a Spot chart deactivates the BIQUOTE panel and the non-Spot chart. Returning to the non-Spot chart deactivates the Spot stream.
- Global OFF remains the server-side stop gate; local panel state cannot override it.

The pure eligibility helpers are covered by `src/services/marketStreamEligibility.test.ts`. This is a frontend single-instance gate, not a server-side global lease across separate devices, tabs, or clients.

## Binance Spot daily guard

The Spot Durable Object keeps persistent UTC-day reservations in its SQLite storage:

- Maximum 40,000 estimated DO request units per shard per UTC day.
- Maximum four hours of active runtime per shard per UTC day.
- Incoming frames are reserved in 1,000-frame blocks using the documented 20:1 incoming WebSocket message ratio as the local accounting model.
- Active runtime is reserved in five-minute windows, split at UTC midnight.
- Storage errors or exhausted reservations fail closed.
- Daily-budget and per-minute safety stops persist a manual-restart latch; alarm cleanup may retry closing a socket but cannot automatically reconnect a latched feed.

## Benchmark evidence and limits

The latest reduced-stream real Binance public-feed benchmark (PR #76 exact-head CI run 49720558266) measured 1,538 frames in 60.012 seconds (25.628 frames/second): 915 aggregate trades, 593 depth updates, and 30 klines. The separate high-volume bookTicker stream was disabled; best bid/ask and spread were derived from the synchronized depth book. Depth reached READY after one REST snapshot, applied 582 updates, recorded zero sequence gaps, and produced 583 depth-derived top-of-book samples. Interarrival latency was p50 5.982 ms, p95 100.516 ms, and p99 101.393 ms on the GitHub runner.

Using the benchmark's conservative 20:1 incoming-WebSocket-message accounting assumption:
- Estimated request use was 76.89 DO request units/minute.
- Continuous 24-hour extrapolation is approximately 110,715 request units.
- The 40,000 request-unit per-shard cap would be reached after approximately 8.67 hours at this measured rate.
- The separate four-hour runtime cap would stop the stream first; four hours at this rate projects approximately 18,454 request units.

These are workload estimates, not observed Cloudflare account billing. The benchmark connects directly to Binance from the GitHub runner; it does not prove the Cloudflare-to-Android path. This is an application-level per-shard guard, not an account-wide Cloudflare billing meter. The frontend gate also does not prevent a separate client or tab from opening another shard. The exact billing classification of messages received on an outbound provider WebSocket still requires reconciliation against account usage. Other account resources can consume the same Free allowances.

## Safety boundary

- Public Binance Spot market data only; no API key, account, order, trade execution, or user-data endpoints.
- No payment, checkout, subscription, trial, auto-upgrade, billing method, or paid integration code.
- No production deployment, secret change, provider approval flag change, or D1 control change is part of this PR.
