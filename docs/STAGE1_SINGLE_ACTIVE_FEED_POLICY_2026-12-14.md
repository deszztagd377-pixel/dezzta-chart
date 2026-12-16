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

The latest real Binance public-feed benchmark (GitHub Actions run 49720573037) measured 12,185 frames in 60.014 seconds (203.035 frames/second): 878 aggregate trades, 10,682 bookTicker events, 30 klines, and 595 depth updates. The synchronized depth book reached READY after one REST snapshot, applied 589 updates, recorded zero sequence gaps, and produced 590 depth-derived top-of-book samples. Interarrival latency was p50 0.11 ms, p95 32.998 ms, and p99 88.935 ms on the GitHub runner.

Using the benchmark's conservative 20:1 incoming-WebSocket-message accounting assumption:
- Estimated request use was 609.11 DO request units/minute.
- Continuous 24-hour extrapolation is approximately 877,114 request units.
- The 40,000 request-unit per-shard cap would therefore be reached after approximately 65.7 minutes at this measured peak rate, before the separate four-hour runtime cap.

These are workload estimates, not observed Cloudflare account billing. The benchmark connects directly to Binance from the GitHub runner; it does not prove the Cloudflare-to-Android path. This is an application-level per-shard guard, not an account-wide Cloudflare billing meter. The frontend gate also does not prevent a separate client or tab from opening another shard. The exact billing classification of messages received on an outbound provider WebSocket still requires reconciliation against account usage. Other account resources can consume the same Free allowances.

## Safety boundary

- Public Binance Spot market data only; no API key, account, order, trade execution, or user-data endpoints.
- No payment, checkout, subscription, trial, auto-upgrade, billing method, or paid integration code.
- No production deployment, secret change, provider approval flag change, or D1 control change is part of this PR.
