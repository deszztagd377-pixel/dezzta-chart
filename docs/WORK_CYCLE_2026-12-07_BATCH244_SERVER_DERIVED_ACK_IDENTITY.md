# Batch 244 — Server-Derived WebSocket ACK Consumer Identity

**Date:** 7 December 2026  
**Parent branch:** `work/batch134-websocket-evidence-reconciliation`  
**Parent source SHA:** `7a9dd5bf341f910677b38eaafcc76a53c2faf3c8`  
**Scope:** authenticated WebSocket ACK consumer identity and durable receipt namespace.

## Finding

The WebSocket authentication message accepted a client-provided `consumerId`. The value was syntax-checked, but its ownership was not established. It then selected the Redis ACK lease and SQLite receipt/fencing namespace. A client could therefore select another installation namespace within the same verified account and interfere with that account's ACK session.

This was an identity-integrity gap, not a cross-account authentication bypass: the account subject was independently derived from the verified Firebase principal and remained part of the lease/receipt key.

## Implemented correction

- The server no longer parses or trusts `consumerId` from the WebSocket authentication payload.
- After ticket/Firebase authentication succeeds, the server assigns the stable consumer namespace `account-v1`.
- The existing account subject remains part of both Redis lease identity and durable receipt primary keys, so the namespace is unique per verified account and canonical series.
- The primary ACK acceptance test now authenticates without sending a client consumer ID and verifies the durable receipt under `account-v1`.
- The lease-takeover regression test still sends a client-selected spoof value but verifies that the durable receipt is stored under `account-v1`.
- The receipt-store contract now documents the account-scoped identity semantics.

## Deliberate trade-off

The current protocol supports **one durable ACK consumer per authenticated account and series**, not independent ACK cursors per browser/device. This is the conservative fit for the current single-device project scope. A future multi-device design must issue and validate a server-generated, account-bound installation credential before restoring per-device receipt namespaces. Reintroducing a raw client-selected ID is not acceptable.

## Security and failure-mode review

| Case | Expected behavior |
|---|---|
| Missing `consumerId` | ACK can operate using the server-derived account namespace |
| Arbitrary or spoofed `consumerId` | Ignored; cannot select a different receipt namespace |
| Different Firebase account | Isolated by the verified account subject in the Redis/SQLite key |
| Invalid or unavailable authentication | Socket closes before the server assigns an ACK namespace |
| Redis lease unavailable or lost | Existing fail-closed close behavior remains |
| ACK feature disabled | No receipt store or ACK protocol is activated |

## Cost and quota

- No Cloudflare resource or Worker was invoked or deployed.
- No Workers Paid, billing, DNS, Tunnel, Vercel, provider, or subscription setting was changed.
- No additional Redis round trip or new Cloudflare request was introduced by the identity derivation.
- Existing ACK Redis lease and SQLite receipt costs remain subject to the already documented deployment-topology and quota acceptance.

## Verification

- Source change and focused regression tests are committed together on the existing PR #18 parent branch.
- Exact-head workflow [#47773900724](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47773900724) on SHA `8ff6ad2861b3c1e0d355154a175a6b67e1d791f2`: **terminal SUCCESS, 47/47 steps**.
- Backend suite: **1,571 passed, 1 skipped, 6 warnings** in 57.06 seconds. The skipped general-suite TLS test was not configured with its isolated fixture in that invocation; the separate dedicated Redis TLS CA/hostname workflow step completed successfully.
- Frontend suite: **35 files / 355 tests passed**; production frontend build succeeded.
- Gitleaks: **4,040 reachable commits scanned; no leaks found**.
- Frontend `npm audit`: **0 vulnerabilities**; backend `pip-audit`: **no known vulnerabilities found**.
- Backend container build and shared-Redis/persistent-volume smoke test succeeded. Trivy HIGH/CRITICAL image scan and report upload completed successfully; the JSON report was not independently unpacked in this review, so no zero-finding claim is made.
- This is repository CI evidence. It does not establish public WSS/HTTP 101, live provider frames, production Firebase identity, production Redis topology, or Android E2E.
- This source correction does not prove public WSS/HTTP 101, production Firebase, live provider frames, production Redis topology, Android E2E, or Stage 1 acceptance.

## Status

- Client-selected ACK namespace: **GREEN — removed from server decision path**.
- Account-scoped ACK identity: **GREEN — implemented in source**.
- Exact-head test acceptance: **GREEN — run #47773900724, 47/47 steps, backend 1,571 passed / 1 skipped / 6 warnings, frontend 355/355 passed**.
- Public production WSS: **OPEN — not deployed or accepted**.
- Gate 10: **LOCKED**.

## Existing receipt migration boundary

The new `account-v1` namespace does not automatically re-key any historical SQLite receipts stored under earlier client-selected consumer IDs. No production ACK receipts are known to exist because ACK remains disabled by default and no production deployment was performed. Before enabling ACK in any environment that may contain old receipts, either perform a reviewed, account-scoped migration or deliberately invalidate the old cursor and require a fresh snapshot. Do not silently mix old and new receipt namespaces.
