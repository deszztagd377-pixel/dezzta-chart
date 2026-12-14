# Stage 1 — Remaining false gates: evidence and work plan

Date: 14 December 2026  
Audited source base: `eef548c17c044412f26c37d5a0efe8892ddcc501` (PR #71 head)  
Scope: documentation-only reconciliation of controls that remain false or externally unverified. No green implementation, CI result, Worker setting, provider flag, secret, D1 row, hostname, deployment, or billing configuration is changed.

## 1. Explicitly false in the deployed Native Backend

The live Worker settings read on 14 December show these controls as `false`:

| Control | Live value | What must be evidenced before it can become true |
|---|---:|---|
| `BINANCE_SPOT_SOURCE_APPROVED` | false | A documented, permitted use of the live Spot market-data source for the app's intended display/relay model. |
| `BINANCE_SPOT_PROVIDER_TERMS_VERIFIED` | false | The applicable live API/market-data terms, including whether server-side fan-out to app clients is permitted. |
| `BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED` | false | Account-level plan, subscription, billing history/usage and relevant product entitlement evidence proving no paid plan or charge exposure. |
| `OHLCV_SOURCE_APPROVED` | false | An identified real producer/provider and evidence that it is authorized for the intended OHLCV dataset and delivery path. |
| `OHLCV_PROVIDER_TERMS_VERIFIED` | false | Applicable provider terms covering display, retention, replay and delivery to app clients. |

The OHLCV path also has no verified producer/ingest counterpart in the current acceptance record. The ingest secret must not be created before the producer and terms are identified. The source-approval and terms flags are not substitutes for each other.

The repository's `cloudflare/native-backend/wrangler.jsonc` keeps all five flags false. The runtime independently checks the Binance flags before listing Spot instruments, issuing Spot tickets, accepting the Spot ingest path, and activating the data plane. The OHLCV owner-control and ingest paths likewise fail closed until source, terms and ingest prerequisites are present.

## 2. Binance live market-data terms — research result

The Binance Public Data repository's maintainer clarification dated 7 December 2026 distinguishes live REST/WebSocket market data from Binance Vision historical archives: live REST/WebSocket use is governed by the applicable API terms and Binance Terms of Use, including the API Market Data Terms of Use. The Vision Dataset Terms must not be used as a substitute for the live-feed terms.

References:
- Binance API Market Data Terms: https://www.binance.com/en/about-legal/terms-market-data
- Binance Terms of Use (Indonesia): https://www.binance.com/id/about-legal/terms
- Binance Public Data maintainer clarification, issue #502, comment dated 7 December 2026: https://github.com/binance/binance-public-data/issues/502#issuecomment-3631020040

**Official endpoint/source authenticity is now verified separately from redistribution permission.** Binance's official Developer Docs page "Market Data Only URLs" states that these URLs require no authentication and serve public market data. It explicitly lists `data-api.binance.vision` REST endpoints including `GET /api/v3/depth`, `aggTrades`, and `klines`, and `data-stream.binance.vision` for public WebSocket market streams. The page was last modified 11 December 2026. These are the exact endpoint families used by the real-feed benchmark. This confirms the benchmark is using Binance-documented public Spot market-data endpoints; it does not grant permission for DEZZTA CHART to relay the data to multiple independent users.

The 7 December maintainer reply in issue #502 discusses the separate Binance Vision historical archive dataset and should not be used to override the official Market Data Only endpoint documentation for `data-api.binance.vision`. The official Spot Exchange Terms page itself points to Product Terms of Use but does not, in the text accessible in this audit, settle the app's multi-client relay/display rights.

Additional official references:
- Binance Market Data Only URLs (REST and WebSocket hosts; last modified 11 December 2026): https://developers.binance.com/en/docs/products/spot/faqs/market_data_only
- Binance General REST API Information (identifies `data-api.binance.vision` as the base endpoint for public market-data-only APIs): https://developers.binance.com/en/docs/products/spot/rest-api
- Binance Spot Exchange Terms of Use: https://developers.binance.com/en/docs/products/spot/PROD-TERMS-OF-USE

The public API Market Data page was reachable, but its substantive terms text was not extractable in this audit. The current evidence therefore confirms **source authenticity**, but does **not** establish permission to relay/display live data to multiple independent app users. Keep `BINANCE_SPOT_SOURCE_APPROVED` and `BINANCE_SPOT_PROVIDER_TERMS_VERIFIED` false: the former is defined for the app's intended display/relay model, not merely whether the upstream endpoint is genuine. Obtain a written answer or definitive applicable clause before either flag changes.

This is a rights/terms gate, not a code defect. Do not change the flags to true merely because public endpoints respond or the adapter tests pass.

## 3. Cloudflare zero-cost gate — research and account evidence

Live Worker settings returned `usage_model=standard` for the three deployed Workers. That field alone does not prove the account's subscription tier. Cloudflare's per-script GET Usage Model API is marked deprecated and its response schema makes `usage_model` optional with a default of `standard`; it reports a script's usage model, not the account's subscription/invoice state. Cloudflare's pricing page describes Standard as the usage model available to Workers Paid customers, but that does not turn a per-script default value into account-level billing proof.

Additional reference:
- Cloudflare GET Worker Script Usage Model API (deprecated; `standard` is the response default): https://developers.cloudflare.com/api/workers/legacy/scripts/usage-model/methods/get/

A second read-only attempt checked the account spend-policy and billable-usage routes. The spend-policy route returned HTTP 403 with an authentication/scope error; the billable-usage and billable-usage-info routes also returned HTTP 403 despite the current OpenAPI listing no explicit token permission for them. An older unpaid-invoice route returned 404 (no route). These results do not expose account plan, invoice, usage, or spend-policy values and do not justify inferring that they are absent. No write endpoint was called.

Cloudflare's current published limits/pricing relevant to the deployed architecture:
- Workers Free: 100,000 requests per day and 10 ms CPU per invocation.
- Durable Objects Free: 100,000 requests per day, 13,000 GB-s duration per day, 5 million SQLite row reads per day, 100,000 row writes per day, and 5 GB total stored data.
- On the Free plan, exceeding a Durable Objects free-tier dimension causes further operations of that type to fail; it does not authorize a paid overage under the Free plan.
- WebSocket messages are counted under Durable Objects request accounting at the documented 20:1 ratio. An accepted WebSocket can incur duration while the object is active and not eligible for hibernation; the WebSocket Hibernation API is therefore material to sustained connections.
- Workers and Durable Objects have separate spending controls. Cloudflare states that a spending limit is not a guaranteed invoice cap: metering/enforcement delays can permit excess spend, stored-data charges can continue while Durable Objects are paused, and the Workers limit excludes the Paid subscription fee and other products.

References:
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Spending limits and exclusions: https://developers.cloudflare.com/billing/manage/spend-management/

A read-only account billing reconciliation was attempted for subscriptions, billing profile, usage, spend policies and billing history. Each account-level billing endpoint returned HTTP 403 because the connected Cloudflare authorization lacks `Billing Read` (`billing:read`). Therefore the actual account plan, product subscriptions, current-period usage, invoices and spend-policy state remain unverified. No billing write endpoint was called.

Conclusion: the zero-cost flag must remain false. Published Free quotas describe the plan; they do not prove this account is on that plan or establish future quota headroom. A spending limit must not be treated as a hard zero-invoice guarantee.

## 4. Items deliberately not changed

- PR #71's green exact-head CI and its source files were not edited.
- Existing Binance adapter, parser, sequence engine, and benchmark implementation were not modified.
- Existing owner authentication/secret state was not changed.
- Server Master and Spot global control remain OFF.
- Public ingress activation remains within the previously defined controlled test/release window.
- No cTrader adapter work is started; its prerequisite (Binance production acceptance) is not yet met.
- No provider flag, ingest secret, catalogue mapping, entitlement, billing plan, spend policy, or deployment is changed.

## 5. Next work, ordered by what can actually be completed

1. **Provider-rights evidence:** obtain the exact applicable live API Market Data terms and a written answer for the intended app display/fan-out/retention model. Until then, Binance source and terms remain OFF.
2. **Billing evidence:** obtain read-only `Billing Read` access for account subscriptions, billing profile, usage, invoices and spend policies, or inspect those same screens directly in the Cloudflare dashboard. Do not grant Billing Write for this audit. If read access cannot be granted, record the gate as externally blocked rather than infer a plan.
3. **OHLCV producer:** identify a real provider/producer and its dataset, delivery endpoint, permitted use, rate limits, retention and client-display rights. Only after that may the ingest contract and secret provisioning be completed.
4. **Production transport and Android acceptance:** keep the public route in its controlled state until the authorized test window; then test actual TLS/HTTP 101, authenticated delivery, OFF/drain, reconnect and phone lifecycle. The owner will perform the physical-phone checks when the test build is ready.
5. **Gate roll-up:** update Stage 1/Gate 10 only from the resulting direct evidence. No score or status is advanced by this document.

## Status

This change records the exact false gates and why they remain false. It does not claim Binance or OHLCV provider approval, account-wide ZERO COST, production WSS acceptance, Gate 10 completion, or Stage 2 readiness.
