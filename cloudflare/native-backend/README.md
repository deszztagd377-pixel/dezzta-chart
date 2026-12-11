# Cloudflare-native backend foundation

This Worker is a separate, isolated deployment target. It does not replace the
existing production-ingress/origin Workers and does not redirect browser or
Android traffic.

## Current scope

- Health endpoint: `GET /health`.
- D1 schema readiness: `GET /ready`.
- Canonical instrument metadata: `GET /v1/biquote/instruments`.
- The BIQUOTE WebSocket route deliberately fails closed until Firebase ticket
  verification and the real provider-backed Durable Object are implemented.
- No synthetic quotes, fabricated OHLCV, public raw feed, or entitlement bypass.

## D1

Apply `schema.sql` as the initial migration. The schema separates canonical
instrument identity, provider symbol mappings, per-subject entitlements and
single-use WebSocket tickets. Canonical identity and provider mappings must be
immutable; corrections require explicit operator review.

## Deployment gates

1. Provision D1 and bind its exact database ID in `wrangler.jsonc`.
2. Apply and read back the schema.
3. Add Firebase ID-token signature/issuer/audience/expiry/revocation verification.
4. Add entitlement-bound, hashed, one-time WebSocket ticket issuance/consumption.
5. Implement the BIQUOTE SignalR client and per-series Durable Object using
   real provider messages only; preserve demand-driven subscription and close
   upstream when demand reaches zero.
6. Verify provider terms approval and no-cost quota headroom before enabling
   the source.
7. Run exact-commit CI and real Cloudflare HTTP/WSS tests before frontend or
   Android endpoint cutover.

A successful Worker deployment or health check is not production acceptance.
