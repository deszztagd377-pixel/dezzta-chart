# DEZZTA CHART — Batch 210 Production Ticket Origin Policy

Date: 2026-12-06 (WIB)
Branch: work/batch202-fastapi-redis-server-time-lease
PR: https://github.com/deszztagd377-pixel/dezzta-chart/pull/23
Change class: production ticket-origin policy, isolated unit tests, no infrastructure changes.

## 1. Implemented

The production ticket endpoint now delegates its Origin decision to an isolated policy module:
- Exact configured browser Origin is accepted.
- Any supplied but non-allowlisted Origin is rejected, including when the Android marker is present.
- In production, an absent Origin is rejected unless the request explicitly identifies the native client with X-Dezzta-Client: android.
- Non-production keeps the existing Origin-optional behavior for local integration tests.
- The endpoint still requires the existing verified Firebase Bearer principal before issuing a ticket. The native marker is a client-class selector, not authentication and not a secret.

Files:
- backend/app/main.py — endpoint now applies the policy before checking server state or issuing a ticket.
- backend/app/websocket_origin_policy.py — pure, isolated policy function.
- backend/tests/test_websocket_origin_policy.py — six positive/negative cases.

Commits:
- main.py: 321aa37ecf8ca679d845ef80b96271a20fe1b4ec
- policy module: 11a07c1e27857c33ae35751600218eb9070b7bcb
- tests: 0fcd3787c26b1fdf3b16cddb53c2358ded31ec28

## 2. Verification boundary

A local six-case truth-table execution of the policy logic returned the expected result for all six cases:
1. allowlisted browser Origin — accepted;
2. foreign browser Origin — rejected;
3. production request with missing Origin and no native marker — rejected;
4. production request with missing Origin and explicit Android marker — accepted;
5. Android marker with foreign Origin — rejected;
6. non-production local request with missing Origin — accepted.

This local truth-table run validates the policy cases, but it is not a substitute for importing the exact committed module in the repository test environment. GitHub Actions PR workflow run 47631406421 was created for exact head 0fcd3787c26b1fdf3b16cddb53c2358ded31ec28 and was still pending at the time this document was written. Do not mark the automated repository test green until that run completes successfully.

## 3. Security review and remaining integration

- The native marker can be forged by any HTTP client; it does not establish that the caller is an authentic Android app. Security continues to depend on Firebase Bearer verification, ticket subject binding, ticket single-use/expiry, and server-side series entitlement.
- A production Android client that legitimately sends no Origin must include X-Dezzta-Client: android. The current web ticket client relies on the browser's automatic Origin header. Native client integration still needs an exact source/runtime check before production activation.
- This policy applies to ticket issuance. Public WSS handshake, external HTTP 101, ticket-origin binding through renewals, and real market-data traffic still require separate end-to-end proof.
- No Cloudflare Worker was deployed, no DNS/Tunnel/Zone was created, no Workers Paid or paid provider was enabled, and no Vercel deployment was performed.

## 4. Acceptance checklist

| Item | Status | Evidence required for GREEN |
|---|---|---|
| Isolated browser/native policy source | GREEN | Committed module and endpoint integration |
| Six policy truth-table cases | GREEN | Local execution of all six expected outcomes |
| Exact repository test run | YELLOW | Run 47631406421 must finish successfully |
| Browser client sends normal Origin | YELLOW | Exact browser integration test against ticket endpoint |
| Android native marker integration | YELLOW | Native request implementation and Android runtime proof |
| Production ticket endpoint | YELLOW | Deployed FastAPI + Firebase principal + Redis ticket store |
| Public WSS 101 and bidirectional traffic | YELLOW | Deployed Worker and real external WSS session |
| Production market-data provider | YELLOW | Provider session and entitlement evidence |

## 5. Rollout guard

Do not deploy this policy to production until:
1. exact-head CI is green;
2. the production browser origin is explicitly configured;
3. the native Android client is confirmed to send the marker when it omits Origin;
4. ticket issuance and WSS handshake preserve the same Origin binding semantics.

No Stage 1 completion, Gate 10 validation, Stage 2 advancement, Scanner Pair work, or APK release is claimed by this batch.
