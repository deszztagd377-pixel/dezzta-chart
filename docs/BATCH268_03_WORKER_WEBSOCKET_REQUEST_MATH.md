# 268.03 — Worker WebSocket Request Billing

**GREEN — official billing semantics verified; production traffic unmeasured.**

A WebSocket connection to a Worker is charged as one initial Worker request. WebSocket messages routed through a Worker do not count as Worker requests. The Worker Free request budget is 100,000/day. This is a quota ceiling, not a promise of sufficient throughput or latency for DEZZTA production.

Reference: https://developers.cloudflare.com/workers/platform/pricing/ (checked 8 Dec 2026).
