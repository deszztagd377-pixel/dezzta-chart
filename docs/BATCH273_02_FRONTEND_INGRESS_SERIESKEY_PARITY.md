# Batch 273-02 — Frontend and ingress seriesKey parity

The frontend WebSocket URL builder in `src/services/ohlcvWebSocketClient.ts` accepts an optional `seriesKey` only when it matches:

```regex
^[A-Za-z0-9._:-]{1,128}$
```

The production-ingress Worker now enforces the same effective contract before forwarding to the origin:

- Minimum length: 1 character when supplied.
- Maximum length: 128 characters.
- Allowed characters: ASCII letters, digits, period, underscore, colon, and hyphen.
- The parameter remains optional for routes/clients that do not supply a series key.

This is an ingress-side control, not a replacement for backend canonical-series authorization. The backend remains responsible for canonical identity and ticket binding.
