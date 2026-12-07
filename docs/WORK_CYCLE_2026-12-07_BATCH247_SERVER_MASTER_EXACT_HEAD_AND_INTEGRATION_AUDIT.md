# Batch 247 — Exact-HEAD Server-Master Source Audit and Integration Safety

**Date:** 7 December 2026  
**Branch:** `work/batch182-websocket-server-master-switch`  
**PR:** #20 — OPEN / DRAFT / unmerged  
**Audited HEAD:** `45ba6101acbbbfad63801388a3ca2a08d8bf2424`  
**Parent PR:** #18 — OPEN / unmerged; HEAD `16c41817a2af3a2602560ba394bc82a987973d8d`

## 1. Scope and non-regression rule

This batch does not repeat the already completed Batch 246 server-derived ACK identity correction. It verifies that correction is present on the current PR #20 HEAD, audits the current owner-control and lifecycle source, rechecks exact-HEAD CI, and records the current integration graph.

No merge, rebase, force-push, deployment, Cloudflare resource mutation, billing mutation, provider activation, Vercel deployment, Scanner Pair implementation, or APK release was performed.

## 2. Exact-head CI evidence

- Exact HEAD: `45ba6101acbbbfad63801388a3ca2a08d8bf2424`.
- Push workflow: [#47779221597](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47779221597).
- Terminal result: **SUCCESS**.
- Job: `Test and Build`; terminal result: **SUCCESS**.
- All 53 reported job steps completed successfully.
- Coverage includes reachable-history Gitleaks scan and positive control, frontend dependency audit/tests/build/secret scans, Cloudflare ingress contract tests, synthetic Worker/DO/workerd tests, local Python ASGI/WebSocket contract tests, isolated FastAPI WebSocket POC, Redis TLS fixture, backend tests, synthetic SQLite benchmarks, backend dependency audit, container build/smoke/scan and final enforcement.

**Evidence boundary:** this is exact-HEAD repository CI and isolated fixture/container evidence. It does not establish public WSS HTTP 101, a live market-data provider, production Firebase identity/revocation, production Redis durability, Android device E2E, or quota headroom.

The exact-SHA query for the `pull_request` event returned no workflow run; the successful evidence is the exact-SHA **push** workflow above. Do not mislabel it as a pull-request-event run.

## 3. Five-lane source audit

### Lane 1 — Scope, dependencies and state boundaries

- Production mode requires a Redis-backed shared WebSocket control store; process-local control is rejected at startup.
- Production configuration requires both `OPERATOR_INCIDENT_TOKEN` and `WEBSOCKET_SERVER_OWNER_UID`.
- The owner UID is server configuration, not a client payload or APK secret.
- Owner control uses Firebase identity verification, then compares the verified principal subject against the configured owner UID using `hmac.compare_digest`.
- The WebSocket Server Master is distinct from second-timeframe permission and per-client connection lifecycle.
- The provider lifecycle watchdog polls remote shared state every 10 seconds; a local owner write wakes its own process immediately.
- The UI correctly labels the value as a desired state, not confirmation that every replica/provider has converged.

### Lane 2 — Mechanism, security, cost and operations

- Owner API: `GET/POST /v1/owner/websocket/server`.
- The owner API verifies Firebase tokens with the identity verifier, maps invalid identity to 401, unavailable verifier/control store to 503, and non-owner to 403.
- The ingress Worker allowlists only GET/POST for the owner route, rejects query parameters on that route, bounds POST bodies to 16 KiB, and forwards Authorization only in the HTTPS header allowlist.
- Redis state initialization uses HSETNX so process startup does not overwrite an existing owner decision. State writes increment a revision atomically through Lua.
- No deployment was made; the source-level Worker contract still requires a real configured HTTPS origin before forwarding can work.
- No resource or provider was activated. The production live feed remains blocked by the existing ZERO MONEY policy and unresolved permanently-free CME-compatible feed/origin requirements.

### Lane 3 — Premortem: five principal failure modes

| Failure mode | Root cause | Early warning | Prevention | Fallback |
|---|---|---|---|---|
| Owner cannot operate switch | Missing owner UID or Firebase verifier unavailable | 503 from owner API | Validate production env and real Firebase identity before release | Keep gateway OFF |
| Unauthorized owner control | Identity subject mismatch or token verification bypass | 401/403 audit results | Server-side Firebase verification and constant-time UID comparison | Deny control request |
| Split-brain server state | Redis unavailable or malformed shared hash | State read exception / malformed fields | Shared Redis required in production; fail closed | Close sockets and stop provider |
| OFF appears complete too early | Desired state is stored before all replicas finish shutdown | UI shows OFF while provider stop is pending | Preserve UI disclosure; add target-runtime convergence proof before claiming OFF complete | Keep live mode disabled |
| Cost exceeds free allowance | Provider/host/Redis/DO runtime usage not measured | Missing account-level usage evidence | No deployment until complete quota model and free eligibility are proven | Non-live/historical mode |

### Lane 4 — Red-team review

- **No false production-green claim:** exact CI is green, production acceptance remains open.
- **No false shutdown claim:** owner API returns desired state; it does not wait for every remote replica's provider shutdown acknowledgement.
- **No false free-tier claim:** source and CI cannot prove account-wide billing state or permanently-free provider rights.
- **No merge-by-assumption:** PR #20 remains divergent from the current PR #18 HEAD.
- **No second-timeframe conflation:** its feature flag and allowlist remain separate from the server master control.

### Lane 5 — Integration and acceptance sequence

1. Reconcile PR #18 and #20 history and overlapping files without force-pushing or discarding either branch's unique work.
2. Run exact-head CI on the resulting integration SHA.
3. Verify production Firebase owner identity and revocation against the actual project.
4. Verify a reachable HTTPS origin and public WSS handshake without activating live market data.
5. Verify real provider compatibility, data rights, reconnect/backpressure and quota under the existing zero-cost policy.
6. Verify Redis TLS/ACL, persistence, cross-process state and recovery.
7. Verify OFF convergence with multiple backend replicas and confirmed upstream close.
8. Run physical Android lifecycle/network-handover E2E.
9. Only after all production evidence is accepted, close WebSocket Production and authorize Gate 10.

## 4. Integration graph — current exact metadata

- PR #18: OPEN, unmerged, mergeable=true; base `work/batch133-b-e-acceptance-separation`; HEAD `16c41817a2af3a2602560ba394bc82a987973d8d`.
- PR #20: OPEN, DRAFT, unmerged, mergeable=false; base `work/batch134-websocket-evidence-reconciliation`; HEAD `45ba6101acbbbfad63801388a3ca2a08d8bf2424`.
- Comparing PR #18 HEAD to PR #20 HEAD reports a diverged graph: PR #20 is 223 commits ahead and 21 commits behind, with overlapping edits in backend main/config/provider/shared guard/tests and Cloudflare ingress.
- PR #20's Batch 246 correction is present on its current source: the authenticated ACK consumer namespace is assigned server-side after identity verification, rather than selected by client-supplied `consumerId`.
- The 21-commit ancestry gap and overlapping runtime files make an automatic merge/rebase unsafe without a conflict-aware integration branch and post-integration tests.

## 5. Status and decision

| Workstream | Status | Evidence |
|---|---|---|
| PR #20 exact-HEAD repository CI | **GREEN** | Run #47779221597, 53/53 steps |
| Server Master owner-auth source contract | **GREEN — source/test scope** | Firebase verification + configured owner UID comparison |
| Server Master shared-state source contract | **GREEN — source/test scope** | Redis HSETNX + atomic revision Lua |
| Batch 246 server-derived ACK identity parity | **GREEN — source/test scope** | Current PR #20 source and exact-head CI |
| PR #18/#20 integration | **OPEN** | 223 ahead / 21 behind; mergeable=false |
| Public production WSS | **OPEN** | No public handshake evidence |
| Real production market-data provider | **OPEN** | No live feed acceptance; ZERO MONEY restriction |
| Production Firebase/Redis/Android E2E | **OPEN** | Target-environment proof absent |
| WebSocket Production acceptance | **OPEN** | Production criteria not met |
| Gate 10 | **LOCKED** | Must follow WebSocket acceptance |
| Stages 2–6 / final APK | **LOCKED** | Stage 1 gate not accepted |

## 6. Cost and deployment guardrail

- No Cloudflare deployment/invocation or resource creation.
- No Workers Paid activation or billing mutation.
- No Vercel deployment.
- No provider activation.
- No APK release.
- The documentation-only commit is placed on the existing PR #20 branch. The branch has explicit Vercel deployment suppression; CI ignores `docs/**` and Markdown-only changes. This commit is not represented as a new code-test run.

## 7. Selected strategy and Plan B trigger

**Selected strategy:** conflict-aware integration of PR #18 into a dedicated Stage 1 integration branch, followed by selective reconciliation of PR #20 changes and exact-SHA CI. Do not update/merge the dependent PR automatically while GitHub reports `mergeable=false`.

**Plan B trigger:** if conflict-aware integration cannot preserve the unique server-control and ACK changes without broad runtime regressions, keep PR #20 draft and split the owner-control feature into a smaller dependent change. If a verified zero-cost origin/provider/auth/persistence path is unavailable, keep live WSS OFF and retain non-live mode; do not upgrade, substitute a paid provider, or deploy speculatively.

## 8. References

- PR #18: https://github.com/deszztagd377-pixel/dezzta-chart/pull/18
- PR #20: https://github.com/deszztagd377-pixel/dezzta-chart/pull/20
- Exact-head CI: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47779221597
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Durable Object WebSockets: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
