# Batch 273-05 — Node ingress contract results

The CI step `Test Cloudflare production WebSocket ingress proxy contract` completed.

- `worker.node-test.mjs`: 14 tests passed, 0 failed, 0 skipped.
- `wrangler.node-test.mjs`: 3 tests passed, 0 failed, 0 skipped.

The new series-key test verifies the frontend-compatible bounds and exact rejection payload. Existing coverage continues to verify explicit routes/methods, owner-control forwarding, bounded POST bodies, upgrade requirements, HTTPS origin validation, loop prevention, credential-query rejection, upstream handshake passthrough, and private-by-default ingress configuration.

These Node tests validate the Worker contract in Node. Runtime-level behavior is covered separately by the Miniflare/workerd suite.
