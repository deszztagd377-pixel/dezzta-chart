# Batch 273-06 — Workerd service-bound origin fixture proof

The Miniflare suite now verifies the maximum accepted key through an actual service-bound origin Worker.

- A 128-character allowed key passes ingress validation and reaches the origin fixture.
- The fixture returns its explicit HTTP 404 body, `Unexpected upstream route`, because that fixture intentionally recognizes only its dedicated synthetic test key.
- The explicit origin response distinguishes successful forwarding from an ingress-side 400 rejection.
- Invalid values are rejected by the ingress before the origin fixture is called.

The same CI suite also passes the separate service-bound WebSocket handshake and bidirectional-frame test.

This is local workerd/service-binding evidence using synthetic fixtures. It is not proof of a public WSS hostname, external TLS chain, or production-origin HTTP 101.
