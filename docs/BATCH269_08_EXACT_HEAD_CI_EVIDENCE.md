# Batch 269.08 — Exact-Head CI Evidence

Date: 8 December 2026
Exact source HEAD: d6df8fa57c2e6242d690296e435bf75e0e7fef36
Workflow: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48055512858

## Terminal result
- Workflow conclusion: SUCCESS.
- Workflow steps: 52/52 successful.
- Backend suite: 1,655 passed, 1 skipped, 12 warnings, 80.02 seconds.
- Atomic snapshot tests: malformed revision, empty registry, populated registry, and real Redis Lua fixture passed.
- Frontend unit tests and build: successful.
- Local Cloudflare workerd/ASGI/WebSocket contract tests: successful.
- Backend container build and smoke test: successful.

## Audit evidence
- npm audit: 0 vulnerabilities.
- pip-audit: no known vulnerabilities found.
- Gitleaks redacted metadata artifact: empty finding array.
- Trivy: 0 HIGH/CRITICAL vulnerabilities in the scanned Alpine 3.24.4 OS packages and Python package metadata.

## Scope limitation
CI success is exact source/test evidence. It does not prove a public production WSS endpoint, live permitted market-data frames, production Firebase revocation, Android lifecycle acceptance, or account-wide zero billing.
