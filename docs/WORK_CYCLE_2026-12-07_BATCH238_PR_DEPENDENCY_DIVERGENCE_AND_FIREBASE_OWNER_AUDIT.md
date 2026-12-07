# Batch 238 — PR Dependency Divergence and Firebase Owner-Control Evidence Audit

Date: 7 December 2026  
Branch: `work/batch182-websocket-server-master-switch`  
PR #20: OPEN / DRAFT; not merged  
PR #18: OPEN; not merged  
Scope: exact branch graph reconciliation, overlap/conflict risk analysis, Firebase owner-control source audit, CI evidence attribution, and ZERO COST/deadline controls. No merge, rebase, deployment, Cloudflare write, billing mutation, provider activation, Vercel deployment, Scanner Pair implementation, or APK release.

## 1. Executive decision

The next critical-path blocker is now identified precisely: PR #20 is **209 commits ahead and 18 commits behind** its base branch. GitHub reports the comparison as `diverged` and PR #20 as `mergeable=false`. The 18 commits on the base side touch four files also changed by PR #20: `backend/app/main.py`, `backend/tests/test_api.py`, `cloudflare/production-ingress/worker.node-test.mjs`, and `cloudflare/production-ingress/wrangler.jsonc`. This is not a documentation-only concern; these are runtime and test files. A blind merge/rebase would be unsafe.

PR #18 is OPEN, unmerged, and currently reports `mergeable=true`. Its head is exactly PR #20's base branch head: `7a9dd5bf341f910677b38eaafcc76a53c2faf3c8`. The dependency is therefore structurally clear: PR #18's branch is the parent line on which PR #20 was built. Do not merge PR #20, and do not force-update either branch. Resolve the branch integration sequence first.

## 2. Lane 01 — Scope, graph and dependencies

Fresh GitHub metadata:

| Item | Observed value |
|---|---|
| PR #18 | OPEN, not merged, mergeable=true, not draft |
| PR #18 head | `7a9dd5bf341f910677b38eaafcc76a53c2faf3c8` |
| PR #18 base | `work/batch133-b-e-acceptance-separation` |
| PR #20 | OPEN, not merged, mergeable=false, draft |
| PR #20 head | `e7f9b8a385bc8e357e891fc8b52e2486e425bcc3` |
| PR #20 base | `work/batch134-websocket-evidence-reconciliation` |
| PR #20 base SHA | `7a9dd5bf341f910677b38eaafcc76a53c2faf3c8` |
| Merge base | `a4f108a192ed01784fb6716c66f8889639ce70ba` |
| Branch comparison | `diverged`, 209 ahead / 18 behind |

The 18 commits on PR #20's base side change six files. Four overlap with PR #20's 67-file change set:

- `backend/app/main.py`
- `backend/tests/test_api.py`
- `cloudflare/production-ingress/worker.node-test.mjs`
- `cloudflare/production-ingress/wrangler.jsonc`

Two additional base-side files are `.gitleaks.toml` and `cloudflare/production-ingress/wrangler.node-test.mjs`. The overlap means conflict resolution must preserve both the later PR #18 changes and PR #20's owner-control/provider-lifecycle behavior. The GitHub comparison does not expose a safe resolved tree; no merge was attempted.

## 3. Lane 02 — Firebase owner-control source audit

Inspected the current PR #20 branch source:

- `backend/app/identity.py`
- `backend/app/main.py`
- `backend/app/config.py`
- `backend/tests/test_identity.py`
- `src/components/WebSocketServerControl.tsx`
- `src/services/websocketServerControl.ts`

Source-level findings:

1. Firebase ID tokens are verified through Firebase Admin SDK; production verification calls `verify_id_token(token, check_revoked=True)`.
2. The verifier validates issuer, audience, subject, auth_time, and UID/subject consistency when both claims exist.
3. Missing Firebase project configuration fails closed.
4. Owner authorization compares the verified principal subject against server-side `WEBSOCKET_SERVER_OWNER_UID` using constant-time comparison.
5. The owner API returns 401 for invalid identity, 403 for a valid non-owner, and 503 when identity verification or shared control storage is unavailable.
6. The owner UI obtains a Firebase ID token from the authenticated session, does not embed an owner UID or operator secret, validates the response schema, and labels ON/OFF as desired state rather than claiming every replica/provider has converged.
7. Frontend requests use HTTPS in production, omit browser credentials, disable redirects, set no-store, and use a bounded 10-second timeout.

The identity test file explicitly asserts that revocation checking is enabled and covers malformed tokens, malformed claims, wrong issuer/audience, UID/subject mismatch, missing project configuration, Firebase app initialization races, and normalized SDK errors.

**Acceptance boundary:** this is GREEN for source inspection and repository-test coverage only. It is not live Firebase production acceptance. The real Firebase project, owner UID, ADC/service identity, token expiry/revocation, and live 401/403/503 behavior have not been exercised against the intended production identity.

## 4. Lane 03 — Cost/quota and deadline arithmetic

- Workers Free dashboard evidence remains the user's supplied screenshot from 5 December 2026. It showed Workers Free active and no payment method displayed at capture time.
- API `usage_model=standard` remains metadata; it is not proof of a Workers Paid subscription or invoice.
- Billing Read API access returned 403 in the prior read-only audit. Subscription/invoice ledger remains unverified; this audit did not retry billing access or mutate the account.
- No Worker was deployed, no new Cloudflare resource was created, no provider was activated, and no Vercel deployment was triggered.
- Date arithmetic: 7 December to 24 December 2026 = **17 calendar days**. The deadline includes Stage 1 closeout, Gate 10, Stages 2–6, and final APK; it is not a Stage 1-only target.

No valid capacity or cost guarantee can be derived from CI or source inspection. Keep all second-based intervals OFF, WebSocket Server Master OFF, and provider credentials/activation disabled until the required target-environment and cost evidence exists.

## 5. Lane 04 — Adversarial review and five premortem risks

| Risk | Root cause | Early signal | Impact | Prevention | Fallback |
|---|---|---|---|---|---|
| Incorrect branch integration | 18 base-side commits not present in PR #20; four overlapping runtime/test files | PR reports diverged / mergeable=false | Runtime regressions or loss of later base behavior | Resolve file-by-file against both branch versions; exact-head CI after integration | Keep PR #20 draft and preserve both branches |
| Owner control accepted from source-only evidence | No live Firebase project/owner identity E2E | Only injected verifier tests pass | Owner lockout or unauthorized control | Live non-production Firebase identity test with revocation enabled | Keep Server Master OFF |
| Origin unavailable | No verified public HTTPS FastAPI origin | No public DNS/TLS/health/101 proof | No production WSS | Exact origin reachability and handshake acceptance before deployment | No ingress deployment; remain source-only |
| Provider OFF not confirmed | Upstream SDK stop is asynchronous | `source_stop_unconfirmed` / degraded state | Duplicate or lingering upstream session | Preserve source handle; retry stop; block restart until confirmed | Keep desired state OFF |
| Cost/quota assumption wrong | Free limits are finite and account-wide; billing ledger not readable | Usage near quota reserve or new paid resource appears | ZERO COST policy breach | No new resource/deployment; per-product usage and billing evidence before activation | Disable optional traffic; no paid fallback |

Red-team correction: do not mark PR #20's mergeability green merely because PR #18 is mergeable. These are separate PR states and the branch comparison proves PR #20 still diverges.

## 6. Lane 05 — Ordered execution and definition of done

| Order | Action | Definition of done | Proof required |
|---:|---|---|---|
| 1 | Reconcile PR #18 into the approved parent line | PR #18 integrated without changing its tested code behavior | Exact merge commit and PR metadata |
| 2 | Rebase/reconstruct PR #20 on the integrated parent | PR #20 no longer has unintended divergence; all 67 changed files reviewed | Compare status, conflict-free diff, exact file review |
| 3 | Run exact-head repository checks | All relevant backend, frontend, ingress, secret, dependency, container and security checks terminal-success on the new code SHA | Exact SHA and run IDs; inspect job purposes/results |
| 4 | Validate Firebase owner control | Intended project/owner identity passes valid, expired, revoked, non-owner and unavailable cases | Live test evidence with no production secrets committed |
| 5 | Validate HTTPS origin and public WSS | Public TLS handshake and real backend response pass | DNS/TLS/HTTP health/HTTP 101 evidence |
| 6 | Validate Redis/provider lifecycle | Cross-process shared state and confirmed upstream OFF pass | Multi-process tests and provider stop acknowledgement |
| 7 | Validate reconnect/ACK/replay and Android | Reconnect, token expiry, process restart, replay boundary and lease takeover pass | End-to-end browser/Android evidence |
| 8 | Reassess ZERO COST and Gate 10 | Every Gate 10 criterion has evidence and no paid path is enabled | Per-product plan/quota/billing evidence and 10/10 acceptance |
| 9 | Stage 2–6 and APK | Only after Stage 1=100% and Gate 10 pass | Stage-specific acceptance; APK release only in Stage 6 |

## 7. CI evidence attribution

- PR #18 exact current head `7a9dd5bf341f910677b38eaafcc76a53c2faf3c8`: push workflow run **47751188825**, terminal SUCCESS.
- PR #20 code-bearing CI SHA `0dabb692809b1370790e2d63d41c6ff44b357ca2`: push workflow run **47526089526**, terminal SUCCESS.
- PR #20 current head `e7f9b8a385bc8e357e891fc8b52e2486e425bcc3` is documentation-only relative to that code-bearing SHA; no new runtime test is claimed on the documentation head.
- No `pull_request`-event workflow run was returned for the queried exact SHAs. The successful evidence above is explicitly push-event CI.
- CI confirms repository-level tests on the listed source SHAs. It does not establish public WSS, live Firebase, production Redis, real provider feed, Android lifecycle, or account-wide zero-cost status.

## 8. Current status

| Work item | Status | Evidence boundary |
|---|---|---|
| PR #18 head and mergeability identified | GREEN | Fresh GitHub metadata |
| PR #20 branch divergence quantified | GREEN — DIAGNOSIS | Exact compare: 209 ahead / 18 behind |
| Overlapping runtime files identified | GREEN — INVENTORY | Six base-side files; four overlap PR #20 |
| Firebase owner verifier source | GREEN — SOURCE | Admin revocation check and claim validation inspected |
| Identity unit-test coverage | GREEN — TEST SOURCE / CI SHA | `backend/tests/test_identity.py`; exact code SHA CI |
| Live Firebase owner acceptance | OPEN | No real production identity E2E |
| PR #20 integration/mergeability | OPEN — BLOCKING | `mergeable=false`, diverged |
| Public HTTPS origin / WSS | OPEN | No verified production origin or HTTP 101 |
| Production Redis multi-replica | OPEN | No target deployment evidence |
| Real provider stream and stop confirmation | OPEN | Provider disabled under ZERO MONEY policy |
| Android lifecycle E2E | OPEN | No target-device acceptance |
| ZERO COST account-wide certification | OPEN | Billing ledger inaccessible; no mutation |
| Stage 1 / Gate 10 | OPEN / LOCKED | Stage 1 not 100%; Gate 10 not accepted |
| Stages 2–6 / APK release | LOCKED | Release only at Stage 6 |

## 9. Execution boundary

No PR merge, branch force-push, Cloudflare write, Workers Paid activation, usage-model change, billing mutation, DNS/Tunnel/resource creation, deployment, Vercel deployment, provider activation, Scanner Pair implementation, or APK release was performed.

**Selected strategy:** preserve PR #18 and PR #20, reconcile the parent branch first, then rebuild PR #20 against the integrated parent. Do not force-merge a 209/18 diverged branch with overlapping runtime files.

**Plan B trigger:** if safe branch integration cannot be completed and exact-head CI cannot pass after reconciliation, freeze PR #20 as draft and retain the last tested code state. Do not deploy a partially reconciled WebSocket stack or bypass the production acceptance gates.
