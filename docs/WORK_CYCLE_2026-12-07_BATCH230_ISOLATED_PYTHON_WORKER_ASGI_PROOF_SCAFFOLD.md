# Batch 230 — Isolated Python Worker ASGI Proof Scaffold

Date: 7 December 2026  
Branch: `work/batch182-websocket-server-master-switch`  
Starting checkpoint: Batch 229  
Scope: implement a non-production FastAPI/ASGI WebSocket proof fixture without touching production backend logic, billing, or Cloudflare resources.

## Result

A dedicated fixture now exists at `cloudflare/python-asgi-proof/`:

- `pyproject.toml`: FastAPI plus Cloudflare `workers-py==1.17.9` and `workers-runtime-sdk==1.9.7` (versions matched to the inspected upstream Cloudflare workers-py commit).
- `wrangler.jsonc`: isolated Python Worker entrypoint; no account ID, bindings, route, custom domain, or production resource.
- `src/worker.py`: minimal health route, text/binary WebSocket echo, and explicit normal close route using `workers.asgi.entrypoint(app)`.
- `test-local.mjs`: local runner that starts `uv run pywrangler dev`, checks HTTP health, text and binary echo, close code/reason, unknown WebSocket route rejection, and service health after client disconnect.
- `README.md`: scope boundaries and local-only execution instructions.

The fixture does not import any DEZZTA production module, credentials, Firebase, Redis, SQLite, provider SDK, or market-data source. It contains no Cloudflare bindings and is not configured for deployment.

## Verification boundary

**GREEN — scaffold committed and source-reviewed against official Cloudflare FastAPI/ASGI instructions.**  
**YELLOW — local workerd runtime test has not yet been executed.** No local Python/uv/workerd execution was available in this repository editing session. The test runner is written but must not be described as passing.

An attempted dedicated workflow registration produced GitHub workflow-file failure records with zero jobs. The cause was not exposed by the available job/log interface. The dedicated workflow was removed. An attempted insertion into the existing CI workflow was reverted exactly to its original blob SHA `8d043beb838349536ca980d3a727453eb99d6339`, preserving the established CI definition. The fixture remains committed but is not yet wired into CI. This was a deliberate containment action rather than leaving a possibly invalid CI definition in the project.

The existing full CI run on earlier commit `2b837918c47e553892bd354ea7df5b37e62c9f5d` was observed in progress and then canceled by GitHub concurrency after newer commits arrived. A fresh established CI run was queued on the restored-workflow commit `421a465b1c264078fee39bdea8d24d837914efe8`; its result must be read independently. It does not execute the new Python proof fixture.

## Engineering review

### Technical mechanism
The entrypoint follows Cloudflare's documented `from workers import asgi` / `Default = asgi.entrypoint(app)` pattern. The test runner exercises the local workerd process rather than FastAPI's in-memory TestClient, so a future pass will represent a materially stronger runtime check than a framework-only unit test.

### Security and isolation
No secrets, tokens, account IDs, durable bindings, external origins, or provider endpoints are included. Unknown WebSocket routes are expected to be rejected. The fixture has no production import path. The CI guard scans the fixture's executable source/config for deployment commands and credential/binding identifiers.

### Cost and quota
No Cloudflare account API is called. No resource is created. No deployment is performed. Local workerd testing consumes GitHub Actions runner time only if CI is later wired; it does not consume Cloudflare Workers request quotas. The existing CI pipeline is restored unchanged. This does not certify account-wide zero cost.

### Red-team limitations
1. The current echo loop verifies basic ASGI frame translation, not high concurrency, soak behavior, or sustained socket lifetime.
2. A passing local workerd test does not prove identical public edge behavior.
3. The fixture does not test production authentication, revocation, entitlement, leases, ACK/replay, provider licensing, or Android lifecycle.
4. The runner's Node WebSocket client is Node 22's built-in implementation; the test should be checked in CI for actual binary frame behavior and process cleanup.
5. Dependency resolution currently uses exact pins for Cloudflare SDK packages and a bounded FastAPI range; a committed lockfile is still needed for fully reproducible transitive dependencies.

## Next execution sequence / Definition of Done

1. **Run fixture on local workerd in CI without deployment.** DoD: exact-head job reports success; log proves health, 101 handshake, text echo, binary echo, close semantics, unknown route rejection and process cleanup. Negative control must prove a deliberately broken echo assertion is detected.
2. **Commit lockfile.** DoD: `uv.lock` committed and `uv sync --locked` passes from a clean runner.
3. **Lifecycle stress tests.** DoD: repeated connect/disconnect, abrupt disconnect, idle timeout, malformed upgrade, close during pending send, and bounded concurrent sessions show no orphan tasks or unbounded growth.
4. **Portability inventory.** DoD: all production imports classified with package and runtime evidence.
5. **Identity and state parity.** DoD: Firebase revocation/entitlement and Redis lease/ACK/replay contracts retain exact semantics.
6. **Only then revisit production architecture.** No deployment until account-wide zero-cost and all security/provider gates are independently satisfied.

## Status

| Workstream | Status | Evidence |
|---|---|---|
| Batch 227 Cloudflare inventory | 🟢 Retained | Prior read-only account inventory |
| Batch 228 ASGI adapter upstream audit | 🟢 Retained | Pinned upstream source/test |
| Batch 229 dependency composition audit | 🟢 Retained | Repository source and requirements |
| Batch 230 isolated Worker scaffold | 🟢 | Files committed and source-reviewed |
| Local workerd execution of DEZZTA fixture | 🟡 | Runner authored; not yet executed |
| Dedicated CI integration | 🟡 | Workflow registration issue contained; existing CI restored |
| Transitive dependency lockfile | 🟡 | Not yet committed |
| Firebase revocation/entitlement parity | 🟡 | Not implemented/proven |
| Redis lease/ACK/replay parity | 🟡 | Not implemented/proven |
| Durable state migration | 🟡 | Not implemented/proven |
| Provider SDK/licensing | 🟡 | Not proven |
| Public production WSS | 🔴 BLOCKED | No qualified production endpoint/runtime acceptance |
| Account-wide ZERO COST | 🟡 UNVERIFIED | Usage-model discrepancy unresolved |
| Android lifecycle E2E | 🟡 | Not yet tested |
| Stage 1 | 30/40 provisional | No acceptance point awarded |
| Gate 10 | 0/10 locked | Validation not started |
| Stages 2–6 | Locked | No stage skipping |
| Scanner Pair | Deferred | Not implemented |
| Final APK | Stage 6 only | Not built/released |

## Scope record

No production backend code changed. No Cloudflare deployment, resource creation, paid activation, billing mutation, Vercel deployment, provider activation, Scanner Pair implementation, or APK build/release occurred.

Deadline remains 24 December 2026; date difference from 7 December is 17 calendar days. The target is not a substitute for runtime, identity, state, provider, cost, and Android acceptance evidence.
