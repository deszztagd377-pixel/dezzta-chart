# DEZZTA isolated Cloudflare Python ASGI/WebSocket proof

**Non-production fixture.** This directory is isolated from production ingress, credentials, provider adapters, Redis, Firebase, databases, and all Cloudflare bindings.

## Local verification

Requirements: Python 3.13+, uv, Node.js 22+.

```sh
cd cloudflare/python-asgi-proof
uv sync
node test-local.mjs
```

The runner starts `pywrangler dev` in local workerd. It checks HTTP health, WebSocket text and binary echo, isolation across concurrent sessions, reconnect after a clean client disconnect, server close code/reason, rejection of an unknown WebSocket route, and health after client disconnect. It never invokes `pywrangler deploy` or a Cloudflare account API.

A pass proves only this isolated ASGI fixture on local workerd. It does not prove production deployment eligibility, backend portability, identity or durable-state parity, provider licensing, quota headroom, account-wide zero cost, or Android lifecycle behavior. Do not add production imports or secrets. Do not deploy this fixture.
