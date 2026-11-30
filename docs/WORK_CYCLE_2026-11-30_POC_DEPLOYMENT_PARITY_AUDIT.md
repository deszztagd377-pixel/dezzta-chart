# Work cycle — 30 November 2026: POC deployment parity and Cloudflare ingress audit

## Scope and safety boundary

Repository: `deszztagd377-pixel/dezzta-chart`  
Working branch: `work/production-wss-edge-proxy`  
Audit date: 30 November 2026  
Deadline: 24 December 2026 (24 calendar days remain).

This audit covers five separate workstreams: POC CI contract evidence, Vercel deployment/source parity, Vercel project root-directory configuration, Cloudflare live-resource inventory, and Stage 1 acceptance dependencies.

No market-direction prediction, pair-ranking scanner, liquidity signal, indicator implementation, production provider activation, or market-data ingestion was added. This work is limited to neutral transport and chart infrastructure.

## 1. Exact-head CI evidence

The latest recorded exact-head workflow run is GitHub Actions run [#46412345830](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46412345830), on source/documentation head `a4b3bc8189f21c4587e6d71b7c8c40a7e531b5fa`. The workflow completed successfully with 45/45 workflow steps.

Purpose-specific results recorded in the run dossier:

- Cloudflare production WSS handler tests: 16 passed. These are handler tests with controlled upstream responses; they do not prove a deployed public edge or reachable origin.
- FastAPI synthetic POC contract tests: 10 passed. They cover protected test-page behavior, synthetic-only health, ping/pong and session identity, invalid JSON/binary/oversized frames, rate limiting, idle timeout and the configured function duration.
- Dedicated Redis TLS fixture: 1 passed, including CA/hostname behavior; the workflow separately checked AOF, TLS-only listener and ACL persistence after a container restart.
- Backend suite: 1,522 passed, 1 skipped, 6 warnings. The skipped general-suite case is run separately by the dedicated Redis TLS fixture.
- Frontend build/tests, local workerd checks, Durable Object tests, backend container smoke checks and dependency/image audits completed in CI.

CI proves only the code and temporary test fixtures represented by those jobs. It does not prove the owner's live Firebase project, public WSS, owner-host Redis, live provider, Android lifecycle or production recovery.

## 2. Vercel POC deployment parity

The Vercel POC project is `dezzta-chart-ws-poc` (`prj_yVSD5vtqiPxpSYBGE6hxXDRCIWs2`).

Latest known READY preview deployment:
- Deployment: `dpl_GWwx2RfiJzi2d3K4Non7zNEKQMXy`
- Source branch: `work/production-wss-edge-proxy`
- Source SHA: `9066dccd4e23df53b5f59a9315fde30449d03290`
- URL: https://dezzta-chart-ws-4x3uibsqe-deszztagd377-pixel.vercel.app
- This deployment is older than the latest source/test head and is not exact-head deployment parity.

The POC test configuration in the current working branch declares Fluid Compute and an explicit 300-second function maximum for `index.py`. The contract suite verifies the configuration value, but this is not proof that a deployed session remains connected for 270 seconds.

The prior physical Android observation recorded approximately 62.3 seconds and WebSocket close code 1006. The 270-second runtime probe remains unaccepted until a new physical-device observation records at least 270,000 ms and a normal probe completion.

## 3. Vercel root-directory mismatch — confirmed deployment cause

Three recent POC-project deployments from repository branch `main` were inspected:
- `dpl_BadPoTfwVLCwamoZCWALfVrUu6Wq` at commit `82ea2dc7543b57a8ea478d3392750b6f7319c836`
- `dpl_6C4hdRq58bnje3BBqwwD9FjN5DZr` at commit `07938b5c05b9d36e3b60a2d75c057288ddae95c6`
- `dpl_9vQAfqFDdL1XdsDUFjLgsrN8XPhq` at commit `4d181ccb6e15877631975191c51d86d94bddf37f`

All three have Vercel state `ERROR` with:
- `errorCode: NOW_SANDBOX_WORKER_ROOTDIR_NOT_EXIST`
- `errorMessage: The specified Root Directory "poc/vercel_ws" does not exist. Please update your Project Settings.`
- `errorStep: build-container-init`

A direct GitHub contents lookup confirms `poc/vercel_ws/index.py` and `poc/vercel_ws/vercel.json` are absent from `main`, while they are present on `work/production-wss-edge-proxy`. This is a source-branch/project-root mismatch, not evidence that the POC WebSocket handler itself failed its contract tests.

Do not repeatedly redeploy to test this. The safe configuration correction is to align the dedicated POC project's deployment branch and root directory with the branch that actually contains `poc/vercel_ws`. The Vercel project settings API available in this work session did not expose a supported production-branch update operation, so no project setting was changed. Do not change the root directory to repository root: the POC application is nested and a root change would not make the missing app source appear on `main`.

Vercel's official build documentation explains that the configured Root Directory is the build root and must contain the app source: https://vercel.com/docs/builds/configure-a-build

## 4. Cloudflare live inventory and production Worker state

A fresh read-only Cloudflare API inventory on 30 November 2026 returned:
- DNS zones: 0
- Named Cloudflare Tunnels: 0
- Worker scripts: 1 — `dezzta-chart-runner-relay` (GitHub runner relay, not application WSS ingress)

The application production WSS Worker remains deliberately dormant:
- `workers_dev: false`
- `preview_urls: false`
- `PRODUCTION_INGRESS_ENABLED: "false"`
- no configured `BACKEND_ORIGIN`
- no public route, DNS zone or named Tunnel.

The Worker source implements a real pass-through boundary for the ticket endpoint and WebSocket upgrade. It strips cookies, preserves the required bearer authorization and Origin contract, bounds ticket request bodies, and returns the origin's 101 response only when a WebSocket object is present. It does not authenticate users or generate data; FastAPI remains the authority. The code is not deployed or activated.

Cloudflare currently documents Workers Free limits of 100,000 requests/day, 10 ms CPU per HTTP request and 128 MB memory. Runtime updates may drain existing WebSocket connections after a grace period; clients must reconnect safely. These limits apply to the Worker, not the cost of the complete topology. A zero-cost end-to-end claim remains unproven until the origin, Redis, backups, domain/hostname, monitoring and any data source are all costed.

Official references:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/examples/websockets/
- https://developers.cloudflare.com/network/websockets/

## 5. Acceptance status and critical path

Authoritative Stage 1 checkpoint remains 30/40 provisional (75%). Outstanding owner-controlled criteria remain 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39. No points are awarded by documentation or CI-only evidence.

POC acceptance:
- Contract suite: 10/10 passed.
- Latest recorded deployment state: READY, but source SHA is behind current source/test head.
- Three main-branch POC deployment attempts: blocked by the confirmed Root Directory mismatch.
- 270-second deployed runtime: not proven.
- Physical Android acceptance: not complete.

Production WebSocket acceptance:
- Cloudflare edge source and handler tests exist.
- Public Cloudflare ingress and reachable owner-controlled HTTPS origin: absent.
- Live Firebase signed-ticket/revocation/entitlement E2E: not proven.
- Owner-host Redis TLS/ACL/persistence/recovery: not proven.
- Browser and physical Android E2E against public WSS: not proven.
- Monitoring, retention, alerts, backups and incident drill: not accepted.

Gate 10 remains 0/10 and closed. Stage 2–6 remain unauthorized. Final APK remains unbuilt and unsigned. The agreed stage order is unchanged.

## 6. Actions deliberately not taken

- No Vercel deployment or redeployment was initiated.
- No Vercel project setting was changed.
- No Cloudflare resource was created, modified or activated.
- No paid service, domain, data feed or infrastructure was provisioned.
- No automation interval was re-enabled.
- No scanner, indicator, market-direction signal or liquidity prediction was implemented.

## 7. Immediate next technical sequence

1. Correct the dedicated Vercel POC project's deployment-branch/root-directory alignment without repeated deployment attempts.
2. Build once from the exact intended POC source head; inspect the build result and deployment SHA.
3. Run the bounded 270-second probe on Android and retain the complete timestamped result.
4. Reconcile the POC acceptance record only after deployment parity and Android runtime evidence are present.
5. Continue Stage 1 owner-controlled prerequisites; do not open Gate 10 early.

No claim of POC 100%, Production WebSocket 100%, Stage 1 40/40, Gate 10 completion, zero-cost production, or final APK readiness is made by this audit.
