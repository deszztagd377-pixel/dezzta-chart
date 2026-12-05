# DEZZTA CHART — Stage Status Batch 147: Production ingress deployment manifest

**Cut-off:** 1 December 2026, 12:15 UTC  
**Delivery target:** 24 December 2026 — 23 calendar days remaining  
**Repository:** `deszztagd377-pixel/dezzta-chart`  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**PR:** [#18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18) — OPEN, unmerged  
**Code commit:** `797d0b4e17e03ac9df512890d9eed9e1b0510dcd`  
**CI run:** [#46643537050](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46643537050) — SUCCESS, terminal, 45/45 job steps

---

## 1. Delivered in this batch

Added a dedicated Wrangler deployment manifest for the existing production ingress Worker:

- `cloudflare/production-ingress/wrangler.jsonc`
- `cloudflare/production-ingress/wrangler.node-test.mjs`
- CI now executes the new manifest test alongside the existing ingress contract tests.

The manifest:
- names the Worker `dezzta-chart-production-ingress`;
- targets the existing `worker.mjs`;
- enables `workers.dev` so a custom domain purchase is not required;
- disables preview URLs;
- enables bounded Worker logs and traces;
- contains no inline variables, credentials, origin URL, or Durable Object binding.

The origin remains an environment secret named `PRODUCTION_ORIGIN_URL`. It is intentionally not committed. The Worker remains fail-closed while that secret is absent or invalid.

No production Worker was deployed in this batch. This is a deployable manifest and CI-validated configuration, not a claim that a public application WSS endpoint is live.

## 2. Exact-head CI validation

Run: [46643537050](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46643537050)  
Commit: `797d0b4e17e03ac9df512890d9eed9e1b0510dcd`  
Terminal result: **SUCCESS**  
Job: `Test and Build`  
Job steps: **45/45 completed successfully**

Relevant executed checks:
- Cloudflare production WebSocket ingress proxy contract — SUCCESS.
- Wrangler manifest test — **3/3 passed**.
- Existing ingress Node contract tests — **8/8 passed**.
- Synthetic Worker pinned workerd runtime — SUCCESS.
- Durable Object hibernation and isolation suite — SUCCESS.
- FastAPI backend test suite — SUCCESS.
- Redis TLS/hostname enforcement fixture — SUCCESS.
- Backend container build and shared-Redis/persistent-volume smoke test — SUCCESS.
- Frontend unit tests and production build — SUCCESS.
- Dependency and container security checks — SUCCESS.
- Final cleanup, including container shutdown — SUCCESS.

The workerd ingress suite already exercises a real local Worker runtime handshake and bidirectional frames through a service-bound synthetic origin fixture. It does not establish public Cloudflare-to-production-FastAPI connectivity.

## 3. Five separate engineering workstreams reconciled

| Workstream | Evidence | Current acceptance |
|---|---|---|
| A. FastAPI protocol and identity | Real `/ws/market-data` and `/v1/auth/websocket-ticket` routes; Firebase Admin verification and entitlement checks in source | 🟢🟡 Public production identity E2E remains pending |
| B. Cloudflare ingress | Proxy source, HTTPS-origin validation, explicit route allowlist, credential-query rejection, header filtering, fail-closed response | 🟢🟡 Worker manifest tested; no production deployment |
| C. Runtime transport | 8 ingress contract tests and local workerd handshake/frame fixture | 🟢🟡 Local runtime proven; public origin not proven |
| D. Shared persistence and quota | Redis TLS/ACL enforcement tests, SQLite/outbox benchmarks, synthetic DO replay/hibernation suite | 🟢🟡 Production Redis and provider-event persistence not activated |
| E. Android and operations | Client reconnect/heartbeat/replay source tests and Android APK CI tooling | 🟢🟡 Physical-device network/lifecycle acceptance remains pending |

These workstreams are different engineering dimensions. Their source and CI results must not be added together and represented as production acceptance.

## 4. Deployment and zero-cost protection

### Vercel

Project-level `previewDeploymentsDisabled: true` update requests were accepted for:
- `dezzta-chart`
- `dezzta-chart-ws-poc`

Deployment history queried after each project update returned **0 new deployment records** for both projects. The project read endpoint did not echo the preview-disable field, so the setting itself is recorded as an accepted update request; the zero-new-deployment observation is independently verified.

No Vercel deployment was initiated by this batch. No app-repo `main` changes were made.

### Cloudflare

The latest account inventory read showed:
- 2 existing Worker scripts;
- 0 Durable Object namespaces;
- 0 DNS zones;
- 0 named Tunnels.

The existing scripts are the runner relay and synthetic WSS lifetime probe. Neither is the DEZZTA production market-data ingress.

The new manifest is not yet deployed. No paid Cloudflare resource, namespace, DNS zone, Tunnel, route, or secret was created.

## 5. Production acceptance boundary

The following remain necessary before production WSS can be marked complete:

1. A reachable HTTPS origin running the DEZZTA FastAPI service.
2. Production Redis with TLS, ACL credentials, and shared durable state.
3. Real Firebase project validation, including revocation and entitlement behavior.
4. The Cloudflare secret `PRODUCTION_ORIGIN_URL` set to the verified origin.
5. Deployment of the ingress Worker to Cloudflare Free `workers.dev`.
6. Public WSS handshake, authenticated ticket consumption, subscription, replay, reconnect, and close-handshake tests.
7. Android device acceptance on the owner's phone.

The repository contains a Docker Compose + Cloudflare Tunnel deployment shape, but a Tunnel is an ingress path to an existing origin; it does not create or host the FastAPI origin. No owner-operated production origin was found in the inspected repository or Cloudflare inventory.

Provider access and production data activation remain disabled by design. The user’s requirement to activate live market data only at Stage 6 is preserved.

## 6. Stage and gate accounting

| Area | Status | Evidence/accounting |
|---|---|---|
| Production ingress manifest | 🟢 | Exact-head CI and 3/3 manifest tests pass |
| Local ingress transport | 🟢 | Contract tests and workerd synthetic-origin handshake/frame fixture pass |
| Public production WSS | 🟢🟡 | Requires verified origin, secrets, deployment, and public E2E |
| Stage 1 | 🟢🟡 | 30/40 provisional (75%); this batch adds no Stage 1 acceptance points |
| Gate 10 | 🔵 Locked | 0/10 validated; cannot open before Stage 1 reaches 40/40 and owner authorization |
| Stages 2–6 | 🔵 Locked | No stage skipping; no indicator development in this batch |
| APK final release | 🔵 Stage 6 only | No final APK release |

Stage 1 acceptance criteria still open: **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39**.

## 7. Governance

- PR #18 remains OPEN and unmerged.
- App repository `main` remains untouched.
- No Vercel deployment was initiated.
- No Cloudflare production resource was created or deployed.
- The cancelled 10-minute interval automation remains cancelled.
- No indicator implementation or Scanner Pair implementation was started.
- Final APK release remains reserved for Stage 6.
- ZERO COST remains a hard constraint; no paid upgrade or paid fallback is authorized.

**Next engineering sequence:** establish and verify the backend origin; provision production secrets only after its identity and TLS are confirmed; deploy the Worker on Free `workers.dev`; then perform public WSS and Android acceptance. Gate 10 remains locked until Stage 1 is accepted at 40/40.
