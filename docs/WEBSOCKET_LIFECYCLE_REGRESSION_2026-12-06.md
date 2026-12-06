# WebSocket lifecycle regression fixture — 2026-12-06

Source commit: f1e0aa73c75aa853a246853f7a7bc3f1fd37af57

## Change
- The lifecycle test helper now passes the required webSocketServerEnabled prop explicitly.
- Lifecycle integration tests default to ON only inside that test helper, so they exercise browser lifecycle after the user has enabled the server.
- A dedicated OFF-state regression asserts that the chart does not acquire a WebSocket supervisor and reports the unavailable/off state.
- Application defaults remain OFF in App.tsx; this test-only default does not alter runtime preferences.

## Acceptance
- Re-run the full Automated Tests workflow on the exact branch head.
- Confirm all seven previous lifecycle tests pass with the updated fixture.
- Confirm the added OFF-state regression passes.
- Confirm independent switch tests still pass and no network request is made when the WebSocket Server preference is OFF.