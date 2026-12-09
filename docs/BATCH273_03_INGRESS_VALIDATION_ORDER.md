# Batch 273-03 — Ingress validation order

The production Worker applies request checks before origin forwarding.

1. Validate the configured origin and reject unavailable/unsafe origin configuration.
2. Parse the incoming URL and block an ingress loop.
3. Enforce the explicit route and method allowlists.
4. Reject credential-bearing query keys.
5. Reject query keys that are not allowed for the route.
6. Reject duplicate query parameters.
7. If `seriesKey` is present on `/ws/market-data`, enforce the 1–128 character allowlisted format.
8. Require `Upgrade: websocket` for the WebSocket route.
9. Strip non-allowlisted request headers before forwarding.

Invalid `seriesKey` input returns HTTP 400 with `invalid_series_key`; it is not forwarded to the origin.
