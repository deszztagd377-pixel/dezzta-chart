# Batch 231 — Python Worker runtime proof toolchain correction and CI integration

Date: 7 December 2026
Branch: work/batch182-websocket-server-master-switch
Parent: 8f9c68b6f1ed7f56a5365d32de51adb3bff42a4a

## Scope

Advance Batch 230's isolated Cloudflare Python ASGI proof from an unexecuted scaffold to an executable local-workerd test wired into the existing repository CI. This batch does not change production ingress or backend behavior.

## Evidence-led corrections

1. Cloudflare's official Python package documentation specifies uv run pywrangler dev for local execution and documents FastAPI through Default = asgi.entrypoint(app): https://developers.cloudflare.com/workers/languages/python/packages/ and https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
2. Upstream Cloudflare workers-py release notes identify workers-py 1.17.9 and workers-runtime-sdk 1.9.6 as released versions. The proposed workers-runtime-sdk 1.9.7 pin was ahead of latest release evidence and is corrected to 1.9.6: https://github.com/cloudflare/workers-py/releases
3. workers-py 1.17.9 upstream CLI metadata requires uv >=0.13.4. The proposed CI installer pin uv 0.9.15 did not satisfy that requirement. The established CI job now installs exact uv 0.13.4.
4. The standalone workflow file was removed after GitHub recorded workflow-file failures without test jobs. This batch wires the proof into established .github/workflows/ci.yml instead of adding another workflow.

## Runtime test contract

The CI step resolves dependencies and starts pywrangler dev only on 127.0.0.1. The Node 22 runner checks HTTP health and exact JSON, WebSocket text and binary echo, server close code/reason, unknown WebSocket route rejection, post-disconnect health, bounded startup/test/shutdown timeouts.

The proof does not invoke pywrangler deploy, wrangler deploy, Cloudflare APIs, account bindings, secrets, production backend imports, Firebase, Redis, SQLite, or market-data providers.

## Definition of done

- Source and configuration changes committed to the active project branch.
- Exact-head established CI completes successfully.
- Local-workerd test step reports every contract assertion as PASS.
- CI is inspected at step level; an overall green badge alone is insufficient.

## Status

- GREEN: upstream package/toolchain requirements reconciled and corrected in repository.
- GREEN: proof runner integrated into established CI without a separate workflow.
- YELLOW: exact-head runtime execution and test-step result pending.
- NOT ACCEPTED: public production WSS, origin, real data provider, identity parity, durable state/replay/ACK parity, Android lifecycle, soak/recovery, account-wide zero cost.
- No deployment, account/billing mutation, paid service activation, Vercel deployment, provider activation, Scanner Pair, Stage 2 work, or APK release.

## Official references

- Cloudflare FastAPI: https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
- Cloudflare Python packages / Pywrangler: https://developers.cloudflare.com/workers/languages/python/packages/
- Cloudflare workers-py releases: https://github.com/cloudflare/workers-py/releases
- Cloudflare Python Workers execution model: https://developers.cloudflare.com/workers/languages/python/how-python-workers-work/
