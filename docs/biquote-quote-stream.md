# BIQUOTE indicative quote stream

## Runtime activation

BIQUOTE is opt-in. The application does not open the upstream SignalR connection unless the deployment explicitly sets:

```text
BIQUOTE_QUOTE_SOURCE_APPROVED=true
```

This flag is an operator attestation that the current BIQUOTE terms, permitted in-app display, and zero-cost operating assumptions have been reviewed. It is not a provider credential and does not bypass the shared Redis requirement. Production still requires the existing shared Redis-backed ticket, capacity, pair-demand, and Server Master controls.

When enabled, the app creates the real `BiquoteQuoteRuntime` using the shared Redis client and canonical instrument registry. The runtime uses the BIQUOTE SignalR adapter; it does not use synthetic quote fixtures. The exclusive source-owner lease is named separately from the OHLCV publisher lease. A replica that does not acquire the source lease remains a quote gateway and must not open another upstream SignalR connection.

If source shutdown cannot be confirmed, the ownership claim is deliberately retained. This prevents another replica from starting a duplicate upstream session. Manual operational recovery may be required after an unclean host failure.

## Operator catalogue bootstrap

A new production SQLite registry is empty by default. The quote catalogue endpoint intentionally returns no instruments until a trusted operator registers canonical identities, active BIQUOTE symbol mappings, and per-account entitlements.

The operator-only bootstrap command fetches BIQUOTE's public Forex catalogue over HTTPS, filters to six-letter Forex pairs, persists canonical UUIDs and `INDICATIVE` mappings, and grants access only to the Firebase UID explicitly supplied by the operator. It does not start SignalR, expose an entitlement endpoint, or create sample prices.

Run it from the `backend` directory after the persistent volume is mounted:

```bash
PYTHONPATH=. python scripts/bootstrap_biquote_instruments.py \
  --subject FIREBASE_UID \
  --symbols EURUSD \
  --database /data/dezzta-chart.sqlite3
```

The Firebase UID must come from the authenticated account's verified identity. Do not pass an ID token, password, or service-account key to this command. The command is idempotent for the same registry, subject, and symbol. It defaults to EURUSD and accepts only symbols present in BIQUOTE's recent Forex catalogue. Run it as a trusted operator, never from a public request handler.

## Real upstream smoke test

The repository includes a one-shot probe that uses the same `BiquoteSignalRAdapter` as the application. It opens a real WSS connection, subscribes to one provider symbol, waits for a real `ReceiveTick`, prints the provider timestamp and receive timestamp, then releases the subscription and closes the socket. It does not use fixtures, generated values, or a polling loop.

Run it from the backend directory on a host that can resolve and reach `biquote.io`:

```bash
PYTHONPATH=. python scripts/probe_biquote_live.py --symbol EURUSD --timeout 60
```

Exit code `0` means a provider tick was received. Exit code `2` means no tick arrived before timeout; this can happen when the market is closed or the symbol is not updating. Exit code `3` means connection or subscription failed. A successful subscription acknowledgement alone is not a successful smoke test.

The probe is an operational check, not a replacement for the full authenticated application E2E. The production gate still requires a tick to traverse SignalR -> Redis snapshot/PubSub -> authenticated `/ws/biquote-quotes` -> browser UI.

## User-facing flow

1. The authenticated client calls `GET /v1/biquote/instruments`. The server returns only active canonical FX instruments for which the user has entitlement and exactly one active BIQUOTE `INDICATIVE` provider mapping.
2. The client selects a canonical instrument. Selection alone does not create upstream demand.
3. Pair ON requests a short-lived `biquote-quote` ticket from `POST /v1/auth/websocket-ticket`.
4. The client connects to `/ws/biquote-quotes` using the one-use ticket and canonical quote identity.
5. The route revalidates the canonical instrument, active provider mapping, entitlement, Origin, Server Master, shared connection capacity, and distributed pair demand before streaming.
6. The source supervisor reads the shared pair-demand registry and subscribes to BIQUOTE only while Server Master is ON.
7. The client renews its subject- and identity-bound ticket before expiry. Pair OFF, disconnect, entitlement revocation, Server Master OFF, or lease loss stops delivery and releases demand.

## Event contract

The socket emits `market_data.quote.tick` with:

- `provider: biquote`
- `dataset: INDICATIVE`
- `quoteType: indicative`
- `canonicalInstrumentId`, `venue`, and `symbol`
- Decimal-string `bid`, `ask`, and `mid`
- Provider timestamp in seconds, local receive timestamp in nanoseconds, and `deliveryMode` (`snapshot` or `live`) so a cached reconnect quote is never mislabeled as a fresh upstream tick

The quote event is not OHLCV. It does not contain traded `last`, traded `volume`, order-book depth, or a fabricated provider numeric ID. The FX panel displays bid/ask/mid directly; it does not convert quote ticks into synthetic candles.

## Operational verification still required

The implementation and unit tests establish the application path, but they do not prove a live upstream tick. Before declaring the feature live, verify in the target deployment:

- `BIQUOTE_QUOTE_SOURCE_APPROVED=true` is set only after terms review.
- Exactly one replica owns `production-biquote-quote-source`.
- Server Master OFF produces no upstream subscription; ON plus Pair ON creates one.
- A real BIQUOTE tick reaches Redis snapshot/PubSub and the authenticated browser socket.
- Pair OFF and socket disconnect remove demand; Server Master OFF drains all pairs.
- The browser displays the provider timestamp and indicative quote values without any traded-volume label.

Do not expose a public raw BIQUOTE feed or republish its data outside the permitted application display.

## Chart fallback policy

Synthetic OHLC fixtures are disabled by default and cannot be enabled in production. They are available only in development when `VITE_ENABLE_DEMO_MARKET_DATA=true` is explicitly set. Without validated backend bars, the candlestick chart stays empty and reports that no verified data is available. The BIQUOTE panel never substitutes sample prices for an upstream quote.
