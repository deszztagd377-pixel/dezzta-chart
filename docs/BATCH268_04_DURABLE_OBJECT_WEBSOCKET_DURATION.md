# 268.04 — Durable Object WebSocket Duration Risk

**GREEN — official billing behavior verified; no production DO socket deployed.**

A Durable Object needs a request to establish a WebSocket. Incoming WebSocket messages count toward compute request usage using a 20:1 ratio; outgoing WebSocket messages and protocol pings are not charged as DO requests. A connected WebSocket can keep an Object active and accrue duration unless the hibernation API allows it to hibernate. This is a material quota risk for long-lived real-time sessions.

Reference: https://developers.cloudflare.com/durable-objects/platform/pricing/ (checked 8 Dec 2026).
