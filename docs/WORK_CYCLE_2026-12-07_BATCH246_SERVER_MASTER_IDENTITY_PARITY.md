# Batch 246 — Server-Derived ACK Identity Parity on Server-Master Branch

**Date:** 7 December 2026  
**Branch:** `work/batch182-websocket-server-master-switch`  
**Parent source SHA:** `f676ec320b225d2def306e34ee7e477d189d9559`  
**Scope:** carry the Batch 244 authenticated ACK identity correction onto the dependent Server Master branch.

## Finding

This branch still parsed `consumerId` from the WebSocket auth payload and used it to select the Redis ACK lease and durable receipt namespace. PR #18's Batch 244 fix does not automatically appear here because this branch has diverged from its base.

## Implemented

- Removed parsing and syntax validation of client-supplied `consumerId` as an identity source.
- Assigned `account-v1` only after the WebSocket ticket/Firebase principal is verified.
- Preserved account isolation because the verified account subject remains part of Redis lease and SQLite receipt keys.
- Updated the primary ACK test to authenticate without a client ID and verify the receipt under `account-v1`.
- Updated the lease-takeover test to send a spoofed client ID but verify the committed receipt under `account-v1`.
- Updated the static source-contract test to reject client-selected identity and require the server-derived namespace.
- Updated the receipt-store contract documentation.

## Semantics and edge cases

- One durable ACK consumer per authenticated account and canonical series.
- Multiple devices under one account share the same ACK cursor/lease; independent device cursors are not supported by this version.
- Existing SQLite receipt rows keyed by old client-selected IDs are not automatically migrated. Before enabling ACK in an environment that may contain such rows, perform an account-scoped migration or deliberately reset to a fresh snapshot.
- ACK remains disabled by default; no production receipt migration was executed.

## Cost and deployment

No Cloudflare deployment or invocation, Workers Paid activation, Vercel deployment, provider activation, DNS/Tunnel change, billing mutation, or APK release was performed.

## Verification

Exact-head push CI is triggered by this code commit. This document does not claim success until that workflow reaches terminal SUCCESS and its backend/static test results are inspected.

## Production boundary

This source correction does not establish public WSS/HTTP 101, a real provider stream, production Firebase owner/revocation E2E, production Redis topology, Android E2E, or Stage 1 acceptance. Gate 10 remains locked.
