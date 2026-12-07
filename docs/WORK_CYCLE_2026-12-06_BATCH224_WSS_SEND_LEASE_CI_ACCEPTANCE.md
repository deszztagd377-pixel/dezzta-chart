# Batch 224 — WebSocket send-lease and CI acceptance

Date: 2026-12-06  
Validated source commit: `aa0b948a2dd525e9d2e112acec23898ffd0100b1`  
Workflow run: `47668278911`  
Branch: `work/batch182-websocket-server-master-switch`  
PR: #20 (draft; base integration remains unresolved)

## Executive result

The bounded WebSocket send-lease implementation and its regression tests are green at the source/CI layer. This is **not** production WSS acceptance: there is still no verified public WSS origin with a real licensed live-data provider, owner-side auth/entitlement E2E, or Android WebView lifecycle acceptance.

## Implemented in Batch 222

- Added deterministic per-connection lease-refresh scheduling using SHA-256-derived jitter.
- With the configured 45-second lease TTL, the refresh interval is bounded to 15–20 seconds:
  - lower bound: TTL / 3 = 15 seconds;
  - upper bound: 4 × TTL / 9 = 20 seconds;
  - the upper bound remains below half the lease TTL.
- Routed all 13 existing WebSocket server-frame send sites through the bounded send helper. The only remaining direct `websocket.send_json` call is inside that helper.
- The helper refreshes the shared lease when due, bounds the send by the lease deadline, cancels a stalled send, and closes the socket with code 1013 when the send cannot complete within the lease.
- The periodic refresh task is cancelled and awaited during connection cleanup.
- The WebSocket Server ON/OFF control and the seconds-timeframe switch remain separate controls. The seconds-timeframe default remains disabled; no extra socket is created merely to toggle a timeframe.
- No Scanner Pair, indicator, alert, trading signal, or APK release was implemented.

## Exact-head verification

Workflow run `47668278911` completed successfully: 48/48 job steps, zero failed steps.

Backend tests:
- 1,606 passed;
- 1 skipped;
- 6 warnings;
- 68.67 seconds.

The one skipped test was the generic optional TLS integration test whose isolated fixture was not configured in that test invocation. The dedicated CI Redis TLS fixture ran separately and passed: AOF data, TLS-only listener, and ACL survived a container restart.

New bounded-send tests passed:
- deterministic refresh interval and below-half-TTL bound;
- invalid TTL rejection for zero, negative, NaN, infinity, and boolean values;
- AST verification that all 13 route sends use the lease guard, with one helper-internal direct send;
- cancellation-resistant stalled send closes the connection with code 1013.

Security and dependency checks:
- Gitleaks repository scan and final enforcement step passed.
- The positive control generated a synthetic key in the ephemeral runner directory; Gitleaks detected exactly the expected synthetic finding and the positive-control step passed. This confirms the generic-api-key detector remains active.
- Four historical prose false positives are narrowly scoped to their exact historical commit, path, line wording, and the `generic-api-key` rule. No broad rule suppression was added.
- `npm audit`: zero vulnerabilities.
- `pip-audit`: no known vulnerabilities found.
- Backend container image build, smoke test, image scan, and vulnerability-report export all completed successfully. This document does not infer a zero-CVE count where the report summary was not independently extracted.

Redis/lease benchmark evidence:
- 1,000 ACK/lease-renewal samples across four consumers;
- p50: 2.44 ms;
- p95: 10.77 ms;
- p99: 36.27 ms;
- max: 180.95 ms.
- The benchmark report explicitly labels its source as synthetic, not market data. These figures are not live-provider latency or production-load proof.

## Quota arithmetic

Assuming the configured 45-second lease TTL and one renewal per active socket per refresh interval:

- 15–20 seconds per renewal;
- 500 concurrent sockets imply approximately 25–33.3 Redis lease-renewal operations per second;
- the midpoint estimate is approximately 28.6 operations per second.

This is a theoretical Redis-operation estimate, not a measured production rate and not a Cloudflare Worker request count. It excludes reconnect churn, provider messages, and any additional account-level work. The separate seconds-timeframe switch must remain off unless its own quota budget and provider limits are proven.

## Status matrix

| Work item | Status | Evidence / boundary |
|---|---|---|
| Bounded WebSocket send-lease source | 🟢 | Exact source commit and route AST regression test |
| Cancellation-resistant send timeout | 🟢 | Dedicated regression test passed |
| Lease interval validation | 🟢 | Deterministic range and invalid-input tests passed |
| Redis TLS/AOF/ACL fixture | 🟢 | Dedicated container restart test passed |
| Secret/dependency checks | 🟢 | Gitleaks enforcement, positive control, npm audit, pip-audit |
| Backend image build/smoke/scan | 🟢 | All corresponding workflow steps completed successfully; report exported |
| Public production WSS origin | 🟡 | Not verified/deployed |
| Real licensed live-data provider E2E | 🟡 | Not demonstrated; synthetic benchmarks do not count |
| Owner Firebase ticket/entitlement E2E | 🟡 | Still outstanding |
| Android WebView lifecycle/reconnect E2E | 🟡 | Not performed on the owner device |
| Production load/recovery and quota acceptance | 🟡 | CI benchmarks are not production-load evidence |
| PR #20 integration with current PR #18 base | 🟡 | Draft and non-mergeable; branch drift below |
| Stage 1 / Gate 10 | 🔒 | Stage 1 remains 30/40 provisional; Gate 10 remains 0/10 and locked |

## Integration blocker

At this checkpoint:
- PR #18 head: `a4f108a192ed01784fb6716c66f8889639ce70ba`;
- PR #20 head: `aa0b948a2dd525e9d2e112acec23898ffd0100b1`;
- PR #20 base SHA: `f2729cf7b60d025c016109cadae5e7c782ef6625`;
- comparison: PR #20 is 142 commits ahead and 23 commits behind the current PR #18 head;
- PR #20 remains draft and GitHub reports it as non-mergeable.

Do not merge or rebase this branch blindly. Reconcile overlapping backend, workflow, Cloudflare, and configuration files against the current PR #18 head, then run exact-head verification again.

## Zero-cost and release guard

- No Cloudflare Worker deployment was performed in this batch.
- No Durable Object namespace was created.
- No Workers Paid plan or other paid Cloudflare service was activated.
- No Vercel deployment was performed.
- GitHub Actions CI ran; the remaining account-specific Actions quota/billing was not audited here, so account-wide zero-billing is not claimed.
- No APK was packaged or released. APK work remains Stage 6 only.

## Next execution order

1. Reconcile PR #20 with the current PR #18 base without overwriting either branch's completed work.
2. Verify a public WSS origin and a genuinely usable, licensed, zero-cost live-data source. If the source cannot meet licensing, availability, and quota constraints at zero cost, do not call the feed production-ready.
3. Run real authenticated WSS E2E: handshake, entitlement, subscribe, live event, reconnect, stale-data behavior, server ON/OFF, and the separate seconds-timeframe OFF/ON behavior.
4. Verify Android WebView foreground/background, network interruption, reconnect, and cleanup behavior without producing the final APK.
5. Only after Stage 1 has 40/40 evidence, request the owner's explicit authorization for Gate 10. Stages 2–6 remain in their ordered sequence; Scanner Pair remains deferred.

Deadline arithmetic: 18 calendar days remain from 2026-12-06 to 2026-12-24 (14 weekdays). This is a schedule constraint, not a completion guarantee.
