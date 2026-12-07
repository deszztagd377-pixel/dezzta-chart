# Batch 186 — Exact-head CI Findings and Targeted Corrections

Date: 5 December 2026  
PR: #20 (open; not merged)  
Base: `work/batch134-websocket-evidence-reconciliation`  
Candidate branch: `work/batch182-websocket-server-master-switch`

## Exact evidence reviewed

Run #3285 / GitHub Actions run `47516965457` tested candidate HEAD `0ea9f45ba87d24f6a9f974ceeac1444b6c6b7a48`.

The run completed with:
- Backend: 1,585 passed, 1 skipped, 1 failed, 7 warnings.
- Frontend unit tests and build: passed.
- Frontend dependency audit: passed.
- Gitleaks CLI download and invocation: passed, but the repository scan returned a finding and therefore the enforcement step failed.
- Container build, backend dependency audit, container scan and related downstream steps were skipped because the backend test step failed.

This run is not a green CI result.

## Finding 1 — remote OFF lifecycle test synchronization

The failing test was `test_remote_master_off_drains_client_sockets_before_slow_provider_stop`.

The test already verified the critical ordering:
1. A remote OFF state was written.
2. The remote process watchdog began provider shutdown.
3. The local WebSocket connection was closed while provider shutdown was deliberately blocked.

The final assertion waited only for `stop_calls == 1`, then immediately asserted `state == disconnected`. The asynchronous stop coroutine increments the call counter before awaiting its deliberately blocked completion. The assertion therefore sampled an intermediate state.

Correction:
- Wait for both `stop_calls == 1` and `state == disconnected` in the same bounded predicate.
- Retain the separate assertion that the connection closes before the slow stop is released. This preserves the actual ordering guarantee and does not weaken the test.

Commit: `60e25df0534cc2ef75077d196274c6122fd908fa`.

## Finding 2 — exact historical Gitleaks false positive

The redacted Gitleaks metadata artifact identified one generic-api-key rule match:
- Historical commit: `c2733cbf55e7b5af4c1cc16c5134fc7372e08d7b`
- File: `docs/WEBSOCKET_PROVIDER_LIFECYCLE_BATCH184.md`
- Line: 6
- Matched text: owner-control API follow-up plus a historical Git commit identifier.
- The report redacted the detected value; no live credential was exposed by the artifact.

The previous allowlist regex did not match the actual line because it omitted the backticks and full historical identifier. The scanner was therefore correctly enforcing the finding.

Correction:
- Narrow the allowlist regex to the exact complete line, including backticks and the full historical identifier.
- Keep the allowlist constrained to the single historical commit and exact documentation path.
- No detector rule is disabled, no global hash exemption is added, and no broad documentation path is excluded.

Commit: `83a988005d8ec4d1636c032d891481627914aabb`.

## Work-lane review

### Scope and dependencies
The owner Server Master switch remains distinct from Live Connection and Second Timeframe controls. The second-timeframe allowlist remains disabled by default. PR #20 remains a candidate branch and has not been merged into the authoritative Stage 1 branch.

### Architecture and security
The shared Redis control record remains the production source of truth. Owner identity is verified through Firebase in a worker thread and compared against the server-configured owner UID. The internal operator-token routes remain separate. Production requires the shared Redis control implementation and operator secret.

### Cost and quota
The 10-second watchdog cadence means 8,640 state reads per backend process per day. This is not zero usage and does not certify account-wide zero billing. No Cloudflare deployment, paid-plan activation, resource creation, Vercel deployment or billing mutation was performed.

### Red-team boundaries
- A green local/synthetic Worker test is not a public WSS deployment test.
- A successful secret scan does not prove the account has no billing exposure.
- A successful provider stop call in a fake test does not prove the actual upstream SDK is stopped in production.
- The Databento SDK wrapper explicitly remains unverified against a real SDK/network session in this repository.
- Provider-demand coordination remains intentionally offline-only and is not wired to the live adapter.
- Cross-instance Redis runtime, public origin/TLS, real provider feed, reconnect/soak, Android lifecycle and quota headroom remain open acceptance requirements.

## Exact-head validation after corrections

The two corrections above have been committed. The next exact-head CI run must finish before either correction is marked accepted. The run must be inspected by individual job purpose, including:
- backend tests;
- Gitleaks history scan and metadata;
- frontend dependency audit;
- backend dependency audit;
- container build and smoke;
- image vulnerability scan;
- final enforcement step.

## Status decision

- Lifecycle assertion correction: **implemented; exact-head CI pending**.
- Gitleaks exact-line allowlist correction: **implemented; exact-head scan pending**.
- Previous CI #3285: **not green**.
- Candidate PR #20: **open, not merged**.
- Authoritative Stage 1 branch: **unchanged**.
- Stage 1: **30/40 provisional; no percentage increase**.
- Gate 10: **0/10, locked**.
- Production WSS / real provider / Android / soak evidence: **not accepted**.
- Account-wide zero-cost certification: **not verified**.
- No Scanner Pair or indicator implementation started.
- No final APK release produced.

This batch records the findings and targeted fixes. It does not claim WebSocket Production is 100% complete.
