# Batch 267.11 — Successful Lease Reconcile Must Not Self-Wake

**Source fix committed; exact-head CI pending.**

The prior lifecycle path set the same `websocket_control_wakeup` event that the currently executing control loop waits on after a successful provider lease renewal. Since the event remained set, the loop could immediately repeat state read and lifecycle reconciliation rather than respecting its polling interval. The resulting busy loop prevented the TestClient lifespan startup from reaching its yield point in the focused heartbeat test.

The success path now wakes only the independent heartbeat task. The control loop does not wake itself after successfully reconciling the state it is already processing.

Regression added: `test_successful_provider_lease_reconcile_does_not_self_wake_control_loop`. It checks that successful ownership renewal occurs, the provider starts once, and state reads remain bounded below 20 over a 60 ms observation with a 10 ms test poll interval.

This is a source/test-level fix. It does not prove cross-replica OFF acknowledgement, upstream fencing, public WSS, or production acceptance.
