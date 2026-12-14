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
- Maximum five hours of active runtime per shard per UTC day.
- Incoming frames are reserved in 1,000-frame blocks using the documented 20:1 incoming WebSocket message ratio as the local accounting model.
- Active runtime is reserved in five-minute windows, split at UTC midnight.
- Storage errors or exhausted reservations fail closed.
- Daily-budget and per-minute safety stops persist a manual-restart latch; alarm cleanup may retry closing a socket but cannot automatically reconnect a latched feed.

## Benchmark evidence and limits

The live Binance public-feed benchmark measured 2,293 frames in 60 seconds, 38.209 frames/second, 114.63 estimated request units/minute, and zero sequence gaps during the measured window.

At that measured rate:
- Five active hours project to approximately 34,389 estimated request units.
- Continuous 24-hour operation projects to approximately 165,063 estimated request units.

This is an application-level per-shard guard, not an account-wide Cloudflare billing meter. The frontend gate also does not prevent a separate client or tab from opening another shard. The exact billing classification of messages received on an outbound provider WebSocket still requires reconciliation against account usage. Other account resources can consume the same Free allowances.

## Safety boundary

- Public Binance Spot market data only; no API key, account, order, trade execution, or user-data endpoints.
- No payment, checkout, subscription, trial, auto-upgrade, billing method, or paid integration code.
- No production deployment, secret change, provider approval flag change, or D1 control change is part of this PR.
