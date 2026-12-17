# Stage 1 — Batch 280 multi-work WSS reconciliation

Date: 12 December 2026
Branch: `work/cloudflare-native-backend`
Audited source HEAD: `68275723f91584d49dd0579eae6aaf959b2d1760`
PR #66: OPEN, DRAFT, unmerged.

## Scope and method

Read-only multi-track audit of exact-head CI, deployed Cloudflare Worker topology, source routing, WSS protocol handling, BIQUOTE adapter boundaries, OHLCV ingestion prerequisites, and zero-cost controls. No runtime code, Worker setting, DNS record, secret, D1 row, provider approval, Server Master state, deployment, or billing setting was changed.

## Exact-head CI

At the audited HEAD `68275723f91584d49dd0579eae6aaf959b2d1760`:
- Automated Tests run 48980137244 — completed SUCCESS.
- Automated Tests run 48980131778 — completed SUCCESS.
- Android APK Build (zero-cost CI) run 48980131765 — completed SUCCESS.

These results validate repository automation/build only. They do not prove public HTTP 101, real provider frames, phone-side delivery, lifecycle, or production quota headroom.

## Cloudflare live topology

Live Cloudflare architecture reads at 13:45 UTC show:
- Public WSS Worker `dezzta-chart-public-wss` has its `PRODUCTION_ORIGIN` Service Binding to `dezzta-chart-wss-origin`.
- Origin has `FASTAPI_BACKEND` Service Binding to `dezzta-chart-native-backend`.
- Native Backend has D1, `BiquoteQuoteHub`, and `OhlcvHub` bindings.
- Public WSS `workers.dev` hostname `dezzta-chart-public-wss.deszztagd377.workers.dev` is disabled. Origin and Native Backend workers.dev hostnames are also disabled.
- No custom domain is configured for the Public WSS Worker.

The deployed service-binding topology is installed. It is not evidence of observed production traffic or a successful external WebSocket upgrade.

## DNS / hostname conclusion

A privately owned domain and custom DNS record are not prerequisites when using the Cloudflare `workers.dev` hostname. The current hostname is intentionally disabled by the Stage 6 release boundary. Therefore DNS is not the present blocker; public reachability is intentionally withheld until the controlled APK test window. Do not enable the public hostname early merely to obtain a handshake result.

## Source and protocol audit

- `cloudflare/public-wss/worker.mjs` delegates to the canonical production ingress implementation.
- Production ingress validates route/method/query inputs, rejects credentials in query strings, forwards through the Service Binding, and only returns a WebSocket response when upstream status is 101 and a WebSocket object exists.
- Origin validates the same WSS upgrade boundary and refuses a false upgrade when the backend returns ordinary HTTP.
- Native Backend implements `/ws/market-data` and routes the accepted connection to `OhlcvHub`; it fails closed if OHLCV Server Master is OFF or required data-plane bindings are absent.
- The OHLCV hub has explicit ticket, entitlement, ACK lease, connection-capacity and daily-usage guard paths in source. Runtime acceptance still requires live end-to-end evidence.

## Provider and ingest boundary

- BIQUOTE adapter source is present and validates SignalR handshake and ReceiveTick quote payloads. Its contract is indicative bid/ask quote data; the adapter explicitly does not claim OHLCV or traded volume.
- BIQUOTE source approval remains false. Do not treat adapter source code as proof of provider approval or real live frames.
- OHLCV ingest endpoint requires source approval, verified provider terms, a configured ingest secret and a real sender/producer counterpart. The counterpart must be identified before paired secret provisioning.
- Native Worker still lacks `WEBSOCKET_OWNER_UID`; its secret inventory was empty in the previous live account reconciliation.
- Live D1 catalogue, OHLCV provider mappings and entitlements were empty in the prior read-only inspection. Both Server Master controls were OFF.
- No Binance integration or Binance symbol mappings were found in the specific source files inspected for this batch. No exchange-provider integration was added or activated.

## ZERO COST and mutation record

No paid resource, trial, deployment, public hostname activation, DNS purchase, secret creation, provider approval, D1 seed, Server Master change, or billing change was performed. Account-wide billing entitlements remain unverified; do not infer free-plan status from Worker `usage_model=standard`.

## Stage and Gate status

- Stage 1 remains IN PROGRESS.
- Stage 1 score remains 30/40 provisional; no acceptance point awarded by this batch.
- Gate 10 remains 0/10 LOCKED.
- Stages 2–6 remain gated.
- Server Master ON/OFF implementation remains owner-confirmed successful and was not repeated or reclassified as missing.
- WSS is NOT 100% production-accepted. The public hostname is disabled, external HTTP 101 is unverified, live provider frames are unverified, and APK physical-device delivery/lifecycle/soak evidence is absent.

## Ordered remaining work

1. Resolve owner UID using the authenticated Firebase owner workflow; never guess it or request private credentials in chat.
2. Identify a permitted real data producer and verify its terms before any ingest secret or source approval is configured.
3. Keep providers and both Server Master controls OFF until catalogue, mappings, entitlement, identity and ingest gates are evidenced.
4. At the authorized Stage 6 test window, enable only the intended public ingress and test TLS plus external HTTP 101; then test authenticated data delivery on the APK and switch OFF again.
5. Complete revocation, Android lifecycle, reconnect, multi-client and measured quota/headroom acceptance.
6. Reconcile the formal Stage 1 matrix and Gate 10 only against direct evidence.

No Stage 2 transition or WSS 100% claim is made.
