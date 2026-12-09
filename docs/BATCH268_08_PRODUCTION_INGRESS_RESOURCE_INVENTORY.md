# 268.08 — Production Ingress Resource Inventory

**GREEN — checked source binding inventory; account inventory unverified.**

The production ingress Wrangler file declares no Durable Object, KV, D1, R2, Queue, Cron, or Service binding. The Worker code validates and forwards a narrow HTTP/WebSocket route set to a configured HTTPS origin. The production Worker is not deployed in this work cycle. Local Durable Object CI tests belong to the isolated proof/runtime project and are not evidence that a production namespace exists.
