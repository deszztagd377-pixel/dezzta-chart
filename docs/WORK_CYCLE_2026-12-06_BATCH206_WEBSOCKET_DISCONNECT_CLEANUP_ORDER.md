# Batch 206 — WebSocket Disconnect Cleanup Ordering

Date: 2026-12-06
Branch: fix/batch206-websocket-unsubscribe-before-await
Base: phase-2/market-data-foundation at c19ca36c85690201babb44b0c854f9e08fba796b
Scope: Stage 1 WebSocket lifecycle correctness. No deployment, no provider activation, no billing inspection, no paid resources.

## Finding

The exact-head backend suite on commit c19ca36c85690201babb44b0c854f9e08fba796b reported:

- 1,440 passed
- 1 skipped (isolated Redis TLS fixture not configured)
- 1 failed: tests/test_api.py::test_closing_one_websocket_client_preserves_other_client_subscription

The assertion observed two stream-hub subscribers immediately after the second TestClient WebSocket context exited; expected one. The disconnect cleanup path awaited Redis-backed provider-demand lease release (with retry delays) before removing the process-local stream subscription. This made local subscriber cleanup dependent on an unrelated asynchronous operation and allowed a stale local subscription to remain observable after disconnect.

## Change

Move synchronous stream_hub.unsubscribe(subscription.stream_id) to the beginning of the cleanup block, before any awaited provider-demand or ACK-store cleanup. Keep each cleanup independently guarded so one resource cleanup exception cannot prevent another resource from being released.

This ordering restores the required lifecycle invariant:

1. A disconnected socket loses its local fan-out subscription immediately.
2. Provider-demand lease release remains independently retried.
3. Consumer ACK lease release remains independently attempted.
4. Cleanup of one resource cannot suppress cleanup of another.

## Regression proof

The existing multi-user test is the targeted regression test. It establishes two independent subscriptions, disconnects one client, asserts the subscriber count returns to one, and verifies the surviving socket remains responsive.

Acceptance requires the exact new commit's full CI to complete successfully. The source change alone is not a pass.

## Boundaries

- This is a source/test correction only.
- No public origin was created or inferred.
- No Cloudflare Worker, Durable Object, Tunnel, Vercel deployment, Redis service, or provider was provisioned.
- Databento remains disabled under the zero-cost policy.
- WebSocket Server and seconds-timeframe switches remain separate controls; this change does not alter either.