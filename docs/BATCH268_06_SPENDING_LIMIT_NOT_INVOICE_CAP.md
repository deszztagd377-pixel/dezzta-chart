# 268.06 — Spending Limit Is Not an Absolute Invoice Cap

**GREEN — official billing caveat verified.**

Cloudflare documents that a Durable Objects spending limit blocks selected new operations after the threshold, but already-running requests can continue to accrue duration, open WebSocket messages are not blocked, and existing stored data can continue to incur charges. Cloudflare explicitly warns that the limit does not guarantee a maximum invoice amount. Therefore a spend cap is not a substitute for remaining on the Free plan and avoiding paid resource activation.

Reference: https://developers.cloudflare.com/durable-objects/platform/spend-management/ (checked 8 Dec 2026).
