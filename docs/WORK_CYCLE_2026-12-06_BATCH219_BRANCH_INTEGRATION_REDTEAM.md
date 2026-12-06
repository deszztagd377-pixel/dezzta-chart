# Batch 219 — WebSocket bounded-send integration red-team and branch-lineage audit
Date: 6 December 2026
Target branch: `phase-2/market-data-foundation`
Inspected target head: `68f1d2b75ae29026ecfd65cb4a99b6aac4e2990e`
Scope: source-only audit and integration decision. No runtime source, account, billing, deployment, or APK changes.

## Executive decision

The next code-level WebSocket gap is now isolated and measurable: the target branch's `backend/app/main.py` contains **17 direct `websocket.send_json(...)` call sites and no connection-lease send helper**. The Batch 202/203 work branch contains the bounded-send helper and only **two direct calls**, both inside the helper's bounded/fallback implementation. Its dedicated delayed-pong regression checks that a blocked send is terminated at the lease boundary.

The implementation is valuable, but the source branch is not safe to merge wholesale. Compared with the target branch head, the Batch 202 branch is **699 commits ahead and 70 behind**; the Batch 182 switch branch is 631 ahead / 70 behind; the Batch 134 evidence branch is 505 ahead / 70 behind. These are divergent histories, not small linear feature branches. The winning strategy is a **minimal, dependency-audited port of the bounded-send slice onto a fresh branch based on the target head**, followed by exact-head tests. Do not merge, rebase, force-push, or retarget the stacked branches.

## 1. Scope, variables and dependencies

### Target branch source facts

- Target branch head from GitHub compare: `68f1d2b75ae29026ecfd65cb4a99b6aac4e2990e`.
- Target `backend/app/main.py` blob: `9e28f84c126445933fbcb48d4607ce55ca7f7bb3`, 118,111 characters.
- Direct WebSocket sends: 17.
- Connection-lease helper references: 0.
- Target `backend/app/config.py` already contains `websocket_lease_seconds` (default 45 seconds).
- Target `backend/app/shared_guard.py` already exposes `renew_websocket(connection_id, account_subject)`.
- Therefore the bounded-send slice has existing primitives; it does not require adding a new billing service, database, Cloudflare resource, or provider.

### Candidate implementation facts

- Candidate branch: `work/batch202-fastapi-redis-server-time-lease`.
- Candidate `backend/app/main.py` blob: `599dcc3cdfff9c34e8ff27353bc49f4b82e83d2b`, 145,202 characters.
- Direct `websocket.send_json` calls: 2, both internal to the helper's bounded and no-shared-guard paths.
- Lease helper references: 29.
- The candidate starts the lease clock immediately after account-scoped admission, before snapshot/replay work.
- It refreshes leases using a deterministic per-connection interval, checks remaining lease time before each send, and applies `asyncio.wait_for` to the send.
- A blocked send closes with code 1013 instead of holding a connection beyond its capacity lease.
- Candidate test `test_production_websocket_live_send_is_bounded_by_connection_lease` delays a pong for five seconds against a three-second lease and expects a 1013 disconnect.

### Dependency boundary

The bounded-send helper depends on:
1. `asyncio` (already imported on target);
2. `hashlib` (already imported on target) and `math` for finite-value validation in the refresh-interval helper;
3. the existing `Settings.websocket_lease_seconds`;
4. the existing shared-guard acquire/renew/release contract;
5. the existing WebSocket route's `connection_id` and authenticated `principal.subject`.

Do not copy the candidate's entire `main.py`: it also contains unrelated changes accumulated across the divergent stack (owner control, canonical ticket identity, ACK, origin and other work). Port only the helper, its refresh-interval utility, the direct-send call-site conversions, and the focused regression test after reviewing each dependency.

## 2. Four-angle research and option matrix

| Option | Pros | Cons | Risk / 25 | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| A. Merge Batch 202/203 branch wholesale | Preserves the candidate's complete tested stack | 699 ahead / 70 behind; includes unrelated changes and conflict surface | 24 | Very high | Not appropriate for the current target branch |
| B. Port only bounded-send helper + call sites + regression test | Small semantic change; existing lease primitives already exist; easy to review | Requires careful call-site conversion and exact-head CI | 7 | Medium | **Selected** |
| C. Keep direct sends and only document the gap | No source regression risk | Leaves lease-expiry race and slow-send window in production path | 19 | Low | Temporary fallback only if exact source validation cannot be completed safely |

### Technical mechanism

The lease is a time-bounded admission to an account's connection capacity. A send that blocks beyond the remaining lease can outlive the capacity ownership assumption. The safe ordering is: acquire account lease → start monotonic deadline → refresh before the safety margin → bound every send by remaining lease → close on timeout or failed renewal. The helper must not use wall-clock time for local elapsed-duration decisions.

### Security / abuse surface

- A slow or non-reading client must not hold a shared connection slot indefinitely.
- Redis renewal failure must fail closed; no fallback to an unbounded send.
- Every application-originated frame (status, snapshot, replay, replay boundary, pong, ACK result, auth-renewed, live event) must use the same send path.
- The only direct send calls permitted after integration are the internal `websocket.send_json` calls inside the bounded helper itself.
- Do not expose lease tokens, account identifiers or internal Redis state to the client.

### Cost / resource limits

- The helper reuses the existing Redis shared-guard connection lease. It introduces no new Cloudflare Worker/DO, Vercel deployment, external provider, paid dependency or database.
- Additional work is bounded to lease renewal calls already required by the connection-capacity policy.
- The renewal schedule must remain below half the lease TTL under maximum deterministic jitter. For TTL (T), base interval (T/3), and maximum jitter no greater than (T/9), the maximum interval is (4T/9 < T/2).
- A 45-second TTL yields a base interval of 15 seconds and maximum interval 20 seconds; the existing 1-second safety margin keeps sends inside the lease deadline.
- This is a code-path cost estimate, not a measurement of production Redis usage. No deployment or account billing action is justified by this change.

### Real-world operations

The target branch already has a three-second test lease configuration and renewal-failure tests. The integration must preserve those tests, add the delayed-send regression, and avoid changing default runtime activation. The server master switch and second-timeframe switch remain independent and default OFF where currently specified. Consumer ACK remains disabled until its separate production acceptance.

## 3. Premortem — five failure modes

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| A send path bypasses lease | One of 17 direct calls is missed | Static count remains above two or source scan finds a direct send outside helper | One event path can outlive capacity ownership | AST/source assertion enumerates all send sites; only helper internals allowed | Revert the isolated patch and keep master switch OFF |
| Lease refresh is too late | Refresh interval or jitter exceeds safe TTL fraction | Delayed-send test closes after deadline or renewal begins after safety margin | Account connection slot may be double-admitted | Deterministic interval bound test plus fake monotonic clock | Reduce refresh interval and rerun timing tests |
| Redis renewal fails open | Exception path continues to send | Injected Redis failure still produces a frame | Capacity limit bypass | Explicit fail-closed 1013 path and renewal-failure test | Close socket and require reconnect/resnapshot |
| Cancellation leaves a pending send task | `wait_for` cancellation not propagated or transport stalls | Test task remains pending after timeout | Event-loop/socket resource retention | Assert task completion and socket closure after timeout | Close transport; do not retry on the same socket |
| Divergent-stack integration imports unrelated changes | Whole-file cherry-pick/merge | Diff includes owner control, canonical tickets, provider or ACK changes | Stage 1 scope and existing behavior destabilized | Port only the bounded-send slice; review exact changed-file list | Drop integration branch; retain source audit and current target |

## 4. Red-team review and corrections

1. **Potential false conclusion:** the two remaining direct sends in the candidate do not imply two application bypasses. Source context shows they are the helper's bounded send and no-shared-guard fallback. The integration acceptance must distinguish helper internals from route-level sends.
2. **Potential false conclusion:** a passing delayed-pong test alone does not prove every route frame is bounded. Add a source-level assertion that every route send uses the helper.
3. **Potential false conclusion:** a local monotonic deadline does not prove Redis server-time correctness. Batch 202's Redis-time lease work and Batch 203's local send deadline are separate mechanisms; both tests must remain.
4. **Potential false conclusion:** CI green on the candidate SHA does not transfer to the target branch. The port needs new exact-head CI on the target branch ancestry.
5. **Potential false conclusion:** a source-level lease helper does not prove public WSS, live provider data, Firebase production revocation, Android lifecycle, or account-wide zero cost. Those remain separate acceptance gates.

## 5. Ordered execution and strict DoD

### Step 1 — Isolated branch and dependency review
- Create a new integration branch from exact target head `68f1d2b75ae29026ecfd65cb4a99b6aac4e2990e`.
- Copy only the bounded-send helper and refresh utility, not the divergent branch history.
- DoD: changed-file list contains only the WebSocket route, its focused tests, and this batch's evidence; no unrelated owner-control, ticket, provider or indicator work.
- Verification: compare the integration branch against the target head and inspect every changed hunk.

### Step 2 — Convert all send sites
- Convert all 17 route-level direct sends to the lease-aware helper with explicit early return when the helper reports closure.
- DoD: no route-level direct `websocket.send_json` remains; helper internals are the only permitted direct sends.
- Verification: source assertion counts direct calls and checks their lexical scope; run existing route/replay/ACK tests.

### Step 3 — Add timing and fault-injection tests
- Add delayed-pong (5-second delay / 3-second lease), lease-renewal failure, lease expiry before send, and normal-send-before-deadline cases.
- DoD: slow send closes with 1013, no event is sent after lease expiry, renewal failure closes fail-closed, normal traffic is unaffected.
- Verification: exact pytest node IDs plus the complete backend suite.

### Step 4 — Full exact-head validation
- Run Automated Tests, CodeQL, full-history secret audit and OCI ARM64 on the exact integration SHA.
- DoD: all required workflows terminal success; inspect test output and relevant step purposes, not only aggregate CI.
- Verification: record exact SHA, run IDs, backend/frontend test counts, security audit output and container scan report.

### Step 5 — Reconcile production acceptance
- DoD: do not mark production WebSocket green until public WSS 101, real provider frames, Firebase owner-token/revocation, production Redis TLS/ACL, browser/Android reconnect and quota headroom are evidenced.
- Verification: owner-controlled target-runtime acceptance evidence. No deployment is authorized by this document.

## 6. Current project and zero-cost boundary

| Item | Status | Evidence |
|---|---|---|
| Target branch direct-send audit | GREEN | 17 route-level direct sends counted from fetched source blob |
| Candidate bounded-send audit | GREEN | 2 direct calls, both helper internals; 29 helper references |
| Candidate delayed-send regression | GREEN — candidate branch only | Test exists and candidate PR records exact-head CI success |
| Target-branch bounded-send integration | OPEN | Not yet ported |
| Public production WSS/provider | OPEN | No live public endpoint/provider acceptance |
| Account-wide zero-cost certification | OPEN | No claim of unlimited free operation |
| Stage 1 | 30/40 provisional | Existing project ledger; no points added by this audit |
| Gate 10 | 0/10 locked | Must remain locked |
| Stages 2–6 / APK | Locked | Final APK remains Stage 6 |
| Scanner Pair / indicator implementation | Deferred | No work started here |

### Safety

- No Cloudflare resource, DNS, Tunnel, Worker, Durable Object, secret, billing setting or plan was created or changed.
- No Workers Paid activation, paid provider, Vercel deployment or APK release.
- `main` was not changed.
- The target branch's Vercel deployment suppression remains in place.
- No autonomous/background interval or CI wait outside this execution is claimed.

### Primary repository evidence

- Candidate bounded-send PR #23: https://github.com/deszztagd377-pixel/dezzta-chart/pull/23
- Candidate owner-controlled WebSocket Server Master PR #20: https://github.com/deszztagd377-pixel/dezzta-chart/pull/20
- Candidate evidence reconciliation PR #18: https://github.com/deszztagd377-pixel/dezzta-chart/pull/18
- Exact candidate test commit: `b89487c6f93897d9361e8f396f73baa55dad7b3b`
- Candidate exact PR workflow: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47593615224

**Decision:** proceed with Option B only. The branch divergence is too large for a wholesale merge; the bounded-send change is sufficiently isolated to port, but it is not complete on the target branch until the target-ancestry implementation and exact-head validation are done.
