# Batch 269.06 — Owner Endpoint Snapshot Integration

Date: 8 December 2026
Source HEAD: d6df8fa57c2e6242d690296e435bf75e0e7fef36

## Integration
In production, owner_websocket_server_state() uses get_websocket_server_control_snapshot() when the shared guard exposes it. The endpoint validates the returned shape and uses its state and instance list together. Snapshot read exceptions are mapped to HTTP 503.

## ON/OFF semantics
The owner POST still persists desired state, signals the local control loop, drains local sockets on OFF, and waits within its bounded acknowledgement window. The returned effectiveState distinguishes confirmed provider stop from pending acknowledgement.

## Control separation
WebSocket Server Master remains separate from the seconds-timeframe preference. Seconds timeframe remains OFF by default with an empty allowlist.

## Acceptance
The provider lifecycle test fixture now implements the snapshot interface and asserts that the owner status endpoint actually calls it. The production endpoint remains unexposed to public unauthenticated callers.
