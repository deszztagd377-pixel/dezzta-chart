# Batch 226 — PR branch reconciliation and exact-head acceptance

Date: 7 December 2026  
Working branch: `work/batch182-websocket-server-master-switch`  
PR #20: OPEN / DRAFT; GitHub mergeability: CLEAN  
Exact source/test-head CI: [Run 47720244707](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47720244707) — SUCCESS, 48/48 job steps  
Stage 1: 30/40 provisional (75%); Gate 10: 0/10, locked  
Deadline: 24 December 2026 — 17 calendar days remain by date difference

## Executive result

Batch 226 reconciles PR #20 with the latest PR #18 evidence branch without force-pushing, changing `main`, deploying resources, or activating a paid product.

The branch comparison before reconciliation showed PR #20 at 147 commits ahead and 23 behind PR #18. The changed-file intersection was limited to `.github/workflows/ci.yml` and `.gitleaks.toml`. A merge commit was created with both branch heads as parents. Ten non-overlapping files from PR #18 were carried into the merge tree; the two overlapping configuration files were reconciled while preserving the PR #20 security checks and the PR #18 Durable Object proof additions.

After reconciliation, GitHub reported PR #20 as `mergeable=true`, `mergeable_state=clean`, and the branch comparison showed 148 commits ahead / 0 behind its current PR #18 base. The branch remains a draft and has not been merged into `main`.

The first integration CI run was red because the imported historical Gitleaks exceptions were placed under an invalid nested TOML table. This was a configuration mistake in the integration patch, not a detected credential. The config was rebuilt from the clean pre-merge PR #20 version and the three narrowly scoped historical exceptions were added as top-level rule-targeted allowlists. The subsequent exact-head run completed successfully: 48/48 steps, no failed steps.

## Lane 01 — Scope, definitions, and dependencies

Three controls remain distinct:

1. **WebSocket Server Master ON/OFF** — owner-controlled global gateway state and provider lifecycle demand.
2. **Seconds Timeframe ON/OFF** — separate subscription/timeframe quota gate; default OFF and no live seconds allowlist is approved.
3. **Per-client connection/subscription lifecycle** — does not replace either global switch.

The Server Master UI now describes the value as a saved command/desired state, not proof that every replica or upstream provider has completed the transition. The 10-second remote reconciliation interval is a configured polling interval, not a guaranteed end-to-end stop SLA.

The imported Cloudflare Durable Object proof remains synthetic-only. Its source explicitly accepts synthetic series and is not connected to the production FastAPI application, Firebase, or a live data source. It creates no recurring provider connection or timer.

Production acceptance still depends on a reachable public WSS origin, authenticated ticket/entitlement parity, a licensed live data source, real provider payloads, Android lifecycle behavior, and production recovery/soak evidence.

## Lane 02 — Architecture, security, cost, and operating options

| Option | Pros | Cons / constraints | Risk / 25 | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| Cloudflare Worker ingress → Tunnel → FastAPI + Redis | Preserves the existing tested backend, auth, ticket, replay, ACK, and provider lifecycle | Current inventory had no qualifying Zone/Tunnel/public origin; Tunnel path also needs an always-on origin host, which is unavailable in the phone-only workflow | 22 | High | Only after a qualifying zero-cost host, public DNS/TLS, and origin reachability are independently proven |
| Cloudflare Worker + SQLite Durable Object WebSocket server | Native edge WebSocket endpoint; hibernation can preserve client sockets while the object is idle | Requires substantial auth/data-path porting; Free quotas are account-wide; outbound provider sockets prevent normal hibernation while active; synthetic proof is not live-source proof | 16 for prototype; 22 for production | Very high | Isolated feasibility proof only until real provider, auth parity, quota headroom, and recovery pass |
| Vercel Hobby / serverless origin | Existing project tooling can build and test frontend/backend artifacts | No demonstrated permanent zero-cost persistent WebSocket origin; owner has explicitly prohibited careless deployments and wants to preserve deployment quota | 22 | Medium | Not selected |

**Selected strategy:** keep FastAPI + Redis as the behavioral reference and Cloudflare as the preferred edge. Keep the Worker + Durable Object branch as a synthetic feasibility proof, not as an assumed production replacement. Do not deploy either architecture until the origin, provider license, auth parity, and account-wide quota budget pass the production gates.

### Cost arithmetic — Cloudflare Free limits

Cloudflare's current Durable Objects pricing documentation lists Free limits of 100,000 requests/day, 13,000 GB-s/day, 5 million SQLite row reads/day, 100,000 row writes/day, and 5 GB total SQLite storage. Exceeding a Free limit causes further operations of that type to fail; the documentation does not describe automatic conversion to Paid. This does not certify the current account's plan or billing state.

For 64 connected clients, assuming one incoming application message per client per interval and the documented 20:1 billing-only ratio for incoming DO WebSocket messages:

| Interval | Raw incoming messages/day | DO request equivalents/day |
|---|---:|---:|
| 1 second | 5,529,600 | 276,480 |
| 10 seconds | 552,960 | 27,648 |
| 30 seconds | 184,320 | 9,216 |
| 60 seconds | 92,160 | 4,608 |

The 1-second case alone exceeds the 100,000/day DO request allowance by 2.76× before handshakes, alarms, RPCs, or other account workloads. This supports keeping Seconds OFF by default and applying explicit admission budgets. These are planning calculations, not observed account usage.

One continuously active 128 MB Durable Object would consume approximately 10,800 GB-s/day (0.125 GB × 86,400 seconds), leaving 2,200 GB-s/day from the 13,000 GB-s allowance. Two such continuously active objects would exceed the daily allowance. Hibernation reduces duration only when the object is eligible; active outbound WebSocket connections prevent normal hibernation while they keep the object alive.

## Lane 03 — Premortem: five principal operational risks

| Risk | Root cause / early signal | Blast radius | Hard prevention | Fallback |
|---|---|---|---|---|
| No public origin | No verified DNS/TLS/101 handshake or origin health | All external WSS clients | Require public hostname, TLS, origin health, and authenticated handshake evidence before enabling | Keep production WSS disabled |
| Provider is not a zero-cost licensed source | No verified perpetual-free license, redistribution rights, or stable live entitlement | No real-time market data; possible policy/cost exposure | Reject trials that convert, hidden usage billing, and unlicensed redistribution | Keep synthetic fixtures isolated; do not call them live |
| Free quota exhaustion | Incoming message/DO request/row-write rates exceed budget | New subscriptions or updates stop until reset | Account-wide budget, per-client/per-series caps, Seconds OFF by default, fail closed | Reduce subscriptions and preserve read-only/offline UI |
| Auth/entitlement drift | Worker/DO identity semantics differ from FastAPI/Firebase | Unauthorized feed or owner controls | Port exact auth/entitlement test vectors and reject unknown/revoked identity | Keep production endpoint inactive |
| Provider stop or replica convergence is unconfirmed | Slow SDK lifecycle, Redis outage, remote polling delay | Data continues or sockets remain after OFF command | Expose desired vs observed state separately; bounded retries and explicit stop acknowledgement | Keep state visibly pending; block re-enable until stop settles |

## Lane 04 — Red-team findings and corrections

- **False production claim risk:** CI exercises isolated fixtures. It cannot prove public DNS, a deployed WSS route, an external provider session, or Android network handover. Corrected by retaining explicit production blockers in this report.
- **False ON/OFF semantics risk:** a Redis desired-state write is not proof that provider shutdown has completed. UI wording is explicit about the command being saved.
- **Branch-drift risk:** a blind rebase would have risked overwriting either branch's work. Corrected with a two-parent merge commit and a 0-behind comparison.
- **Secret-scan regression risk:** imported historical Gitleaks exceptions initially had invalid TOML nesting. Corrected using top-level allowlists scoped to exact commits, paths, and lines. The final run's repository scan and generic-api-key positive control both passed.
- **Quota-estimate risk:** the 20:1 WebSocket ratio is a billing-only request-equivalent rule, not a reduction in actual message volume. The arithmetic is labeled as planning-only and excludes account-wide background traffic.
- **Zero-cost overclaim risk:** no deployment or paid activation was performed, but account-wide billing is not certified. Existing API metadata had a `standard` usage-model signal and Billing Read was unavailable in the earlier inventory. No account-level zero-billing claim is made.

## Lane 05 — Exact-head verification evidence

[Run 47720244707](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47720244707) completed successfully on the reconciled branch head: **48/48 steps, zero failed steps**.

Verified test and audit results:

- Cloudflare production-ingress contract tests: 10 passed.
- Wrangler configuration tests: 3 passed.
- Synthetic Worker proof tests: 43 passed.
- Durable Object runtime suite: 28 passed.
- Frontend unit tests: 36 files / 362 tests passed.
- Backend tests: 1,606 passed, 1 skipped, 6 warnings. The skipped aggregate TLS test states that the isolated fixture is not configured in that invocation; the dedicated Redis TLS fixture separately passed 1 test.
- Frontend `npm audit`: 0 vulnerabilities.
- Backend `pip-audit`: no known vulnerabilities found.
- Gitleaks full reachable-history scan: passed; generic-api-key positive control detected its deliberately synthetic key as expected.
- Frontend source and production bundle secret scans: passed (94 source files and 5 bundle files checked).
- Backend image build, persistent Redis/AOF/ACL smoke test, image scan, and vulnerability report export: completed. The report artifact was uploaded; this document does not claim a zero-finding count because its detailed report summary was not extracted.
- Local workerd, Durable Object, ingress Compose, backend container, and synthetic benchmark steps passed.

**Interpretation:** this is green source/CI and isolated-runtime evidence. It is not public production WSS acceptance.

## Lane 06 — Execution blueprint and definitions of done

1. **Public origin and transport** — DONE only when the actual public DNS name resolves, TLS validates, WSS handshake returns 101, and the origin survives an external health probe. Current status: 🟡.
2. **Authentication and entitlement parity** — DONE only when real Firebase issuer/audience/expiry/revocation and owner authorization pass end-to-end against the actual project. Current status: 🟡.
3. **Provider and licensing** — DONE only when a live provider session supplies valid non-synthetic records and its permanent zero-cost and redistribution terms are verified. Current status: 🟡.
4. **Lifecycle and recovery** — DONE only when Server Master OFF is acknowledged by all active replicas and provider stop, Redis outage/recovery, reconnect, stale leases, and duplicate delivery pass real acceptance. Source tests are green; production proof remains 🟡.
5. **Android lifecycle** — DONE only when a packaged preview (not final APK) proves foreground/background, network change, reconnect, stale-data clearing, and cleanup on the owner device. Current status: 🟡; no device test performed in this batch.
6. **Load and quota** — DONE only when real account-wide usage headroom is measured and a bounded soak passes with Seconds OFF and controlled ON tests. Current status: 🟡.
7. **Stage 1 closeout** — only after all 40 criteria have evidence; then obtain explicit authorization and run Gate 10. Current status: 🔒 Stage 1 is 30/40 provisional; Gate 10 is 0/10 and locked.
8. **Stages 2–6** — remain in order; final APK remains Stage 6 only. Scanner Pair remains deferred until WebSocket Production is 100%, and then must remain educational (volume, liquidity, footprint, limitations), not a trading signal.

## Status matrix

| Work item | Status | Evidence |
|---|---|---|
| PR #18 → PR #20 branch ancestry reconciliation | 🟢 | Two-parent merge; PR #20 now 0 commits behind current base |
| PR #20 mergeability | 🟢 | GitHub `mergeable_state=clean` |
| Exact-head CI and source tests | 🟢 | Run 47720244707, 48/48 |
| Gitleaks repository scan + positive control | 🟢 | Both final steps passed |
| Frontend/backend dependency audits | 🟢 | npm 0 vulnerabilities; pip-audit no known vulnerabilities |
| Synthetic Cloudflare Worker / DO proof | 🟢 | Local suites passed; synthetic only |
| Server Master desired-state UI disclosure | 🟢 | Source + test included in exact-head run |
| Public production WSS origin | 🟡 | No qualifying origin demonstrated |
| Real licensed live provider | 🟡 | Not connected or approved |
| Firebase owner/entitlement E2E | 🟡 | Not demonstrated against live owner project |
| Android WebView lifecycle E2E | 🟡 | Not performed |
| Production load/soak and account quota headroom | 🟡 | Synthetic tests only |
| Account-wide permanent zero-cost certification | 🟡 | Billing access/status not independently certified |
| Stage 1 | 🟡 | 30/40 provisional (75%); 10 owner-evidence criteria open |
| Gate 10 | 🔒 | 0/10; not authorized |
| Stages 2–6 | 🔒 | Not opened |
| Scanner Pair | ⏸️ | Deferred until WSS Production reaches 100% |
| Final APK | 🔒 | Stage 6 only |

## Post-CI documentation delta

After the successful source/test-head run, three documentation-only commits updated this report, `PROJECT_STATUS.md`, and `docs/PROJECT_PROGRESS_INDICATOR.md`. A direct comparison confirmed those are the only three changed paths; no source, test, workflow, or runtime configuration changed. The workflow explicitly ignores `docs/**` and `**/*.md` on push, so no new CI run was expected for those documentation-only commits. Run 47720244707 remains the exact test for the unchanged source/test tree.

## Zero-cost and release guardrails preserved

This batch performed no Cloudflare deployment, no Worker/Tunnel/Zone/DO resource creation, no Workers Paid activation, no Vercel deployment, no provider activation, no billing mutation, and no APK build or release. CI used GitHub Actions; this report does not certify the account's overall GitHub billing state.

Official Cloudflare references:
- [Durable Objects pricing and Free limits](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [Durable Objects WebSocket and hibernation behavior](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)
- [Durable Object lifecycle and outbound-connection duration](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)

No production-completion credit is awarded by this batch. Stage 1, Gate 10, and later stages retain their current locked status.
