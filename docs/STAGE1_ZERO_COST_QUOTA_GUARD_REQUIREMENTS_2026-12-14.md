# Stage 1 — Zero-cost quota exposure and guard requirements

Date: 14 December 2026  
Audited code base: `61c53e82b6b89c267a45b4866c2ba24ce3128944` (`work/cloudflare-native-backend`)  
Scope: read-only quota analysis and acceptance criteria. This document does not change runtime code, Worker variables, D1 controls, provider approvals, billing, or deployment.

## 1. Current Binance upstream fuse is not a daily quota guard

The current `cloudflare/native-backend/binance-spot-upstream.mjs` defines:

- `MAX_MESSAGES_PER_MINUTE = 1,200`
- One upstream symbol per stream instance.
- A per-minute counter that stops the upstream only after the current minute exceeds the threshold.
- A reconnect/rotation alarm every 14 minutes.

The per-minute counter resets. It does not persist or enforce a daily budget.

At the configured maximum, the theoretical ceiling is:

- 1,200 incoming frames/minute × 1,440 minutes/day = **1,728,000 frames/day**.
- If the Durable Objects 20:1 incoming-WebSocket-message billing ratio applies to this outbound-provider-WebSocket event path, that is **86,400 request units/day** before ordinary DO requests, alarms, or any other DO traffic.

Cloudflare's Durable Objects Free limits are 100,000 requests/day and 13,000 GB-s/day. Under that conservative message-accounting model, only about 13,600 request units/day remain for all other DO traffic. This is too little headroom to certify account-wide Free-tier safety.

**Important qualification:** Cloudflare documents the 20:1 ratio for incoming WebSocket messages. The Binance connection in this code is an outbound WebSocket initiated by the Durable Object. The exact billing classification for this specific outbound-client event path has not been verified from account telemetry. The calculation above is therefore a conservative exposure model, not a claim about measured billable usage.

## 2. Persistent outbound WebSocket duration is a separate exposure

The upstream uses a standard outbound WebSocket client connection and event listeners. Cloudflare documents that outgoing WebSockets cannot use the Durable Object WebSocket Hibernation API. An active, non-hibernatable connection can keep the object active and incur duration.

At the documented 128 MB allocation, a continuously active object for 24 hours represents approximately:

`0.125 GB × 86,400 seconds = 10,800 GB-s/day`

Against the published 13,000 GB-s/day Free allowance, that leaves approximately 2,200 GB-s/day for other Durable Object instances, assuming the allocation and full-day activity model. This is another reason the current minute fuse cannot be called a zero-cost guarantee.

Official references:
- Durable Objects pricing and 20:1 message accounting: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Durable Objects WebSocket behavior, including outbound WebSockets and hibernation: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/
- Workers pricing and Free plan limits: https://developers.cloudflare.com/workers/platform/pricing/

## 3. What a safe application-level guard must do

A future implementation must not be described as an account-wide billing guarantee. It must, at minimum:

1. Persist usage counters across object restarts; in-memory counters alone are insufficient.
2. Account conservatively for incoming provider frames, DO requests, alarms, and the non-hibernatable active duration of the upstream connection.
3. Reserve explicit headroom for other Workers and Durable Objects on the same account; do not allocate the full Free quota to this feed.
4. Stop the upstream before its application budget is exhausted, close the provider socket, clear restart intent, and require a deliberate owner action before restarting after a budget stop.
5. Fail closed if usage state cannot be read or persisted. Never fall back to a paid plan, billing method, trial, or automatic upgrade.
6. Expose measured counters and stop reasons without exposing credentials or account secrets.
7. Test day rollover, object restart, storage failure, alarm failure, stop confirmation, and repeated manual restart attempts.
8. Keep a separate account-level reconciliation of Workers and Durable Objects usage. An application-local counter cannot observe unrelated scripts, other DO classes, or other products in the account.

A guard that counts only upstream frames is a partial safeguard. A per-minute fuse is overload protection, not a daily quota guard. A configured spending limit is not a substitute for verified account plan and usage data.

## 4. Other Stage 1 gates remain independent

- Binance source authenticity is not permission to relay or display data to multiple app clients. Keep `BINANCE_SPOT_SOURCE_APPROVED` and `BINANCE_SPOT_PROVIDER_TERMS_VERIFIED` false until the applicable terms or written permission cover the intended model.
- Keep `BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED` false until account-level plan, subscriptions, usage, invoices, and product entitlements are evidenced.
- OHLCV source and terms approvals remain false until a real producer and its delivery/display/retention rights are verified.
- Android production WSS acceptance still requires a real device handshake, authenticated data delivery, OFF/drain, reconnect, and phone lifecycle evidence.

## Status

**Quota guard: RED — not implemented or production-verified.** The current per-minute fuse does not satisfy the requirements above.

**Billing certainty: RED — account-level billing data remains unavailable to the connected read-only audit.** No billing write action was attempted.

**Production state: unchanged.** No provider flag, D1 control, secret, hostname, Worker setting, billing configuration, or deployment was changed by this document.
