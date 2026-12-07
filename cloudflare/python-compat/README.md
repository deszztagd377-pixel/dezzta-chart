# DEZZTA CHART — Cloudflare Python Workers compatibility proof

This directory is an isolated, non-production runtime probe for the owner-approved Cloudflare Native / Zero-Origin architecture.

## Scope

- FastAPI on Cloudflare Python Workers through the official ASGI adapter.
- HTTP health response.
- WebSocket HTTP 101 upgrade and text echo.
- Explicit synthetic-only provenance.
- A 1 KiB inbound text-message bound and deterministic close code.

## Safety boundary

- No production secrets, Firebase credentials, provider keys, user data or real market data.
- No Durable Object binding, account resource creation, deployment, DNS change or paid service.
- Wrangler has workers_dev and preview URLs disabled.
- Run only with pywrangler dev in a local test runtime.
- This proof does not establish production authentication, Durable Object persistence, hibernation, reconnect/replay, provider compatibility, public WSS or Android E2E.

## Run locally

From this directory, with Python 3.13, Node 22 and uv installed:

1. uv lock
2. uv sync --locked
3. uv run pywrangler dev --ip 127.0.0.1 --port 8787

In a second terminal, run: node test-runtime.mjs

A pass proves only the isolated FastAPI/ASGI transport contract in the local Cloudflare runtime.
