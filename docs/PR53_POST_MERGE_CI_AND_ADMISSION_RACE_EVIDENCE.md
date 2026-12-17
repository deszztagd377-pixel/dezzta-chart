# PR #53 — Post-merge CI and WebSocket admission-race evidence

Date: 9 December 2026  
Repository: `deszztagd377-pixel/dezzta-chart`  
Integration branch: `work/batch263-provider-stop-confirmation`

## Change identity

- Pull request: https://github.com/deszztagd377-pixel/dezzta-chart/pull/53
- Merge commit: `3bba480e8ea3403d624e68452427a00ceb73c39c`
- Post-merge workflow: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48200564840
- Workflow conclusion: **SUCCESS** (terminal; one job completed).

## Source behavior inspected

1. The WebSocket connection is tracked in the active connection set.
2. The Server Master shared state is rechecked at the admission boundary before the request proceeds to authentication and subscription.
3. If Server Master is OFF, the connection is closed with code 1012.
4. If shared control state cannot be confirmed, admission is closed fail-closed with code 1013.
5. The outer cleanup path discards the socket from the active connection set.
6. The outer cleanup path cancels the lease-refresh task and awaits it for a bounded interval where possible.
7. The outer cleanup path attempts to release the shared connection lease.
8. The subscription cleanup path unsubscribes the stream and attempts ACK-consumer and provider-demand lease release.

Source inspection is not equivalent to a live public-origin shutdown exercise. Lease-release exceptions are handled by cleanup paths and must not be misrepresented as proof that a remote store always confirmed release.

## Post-merge workflow evidence

The fetched GitHub job record reports all 45 main steps and cleanup steps 85–91 completed successfully.

Relevant checks:
- Steps 12–17: Cloudflare ingress contract, isolated synthetic Worker proof, Tunnel Compose validation, local workerd runtime, and Durable Object isolation tests.
- Steps 18–24: frontend tests/build and frontend bundle secret scans.
- Steps 25–28: isolated Python ASGI/WebSocket runtime and local workerd contract tests.
- Step 30: isolated FastAPI WebSocket POC.
- Step 34: backend tests.
- Steps 35–38: bounded synthetic outbox and metrics benchmarks.
- Step 39: backend dependency audit.
- Steps 40–41: backend container build and shared-Redis/persistent-volume smoke test.
- Steps 42–44: image scan and vulnerability report export/upload.
- Step 45: secret and dependency audit enforcement.
- Steps 85–91: post-job cleanup and job completion.

The fetched job record does not expose backend test totals, benchmark measurements, or vulnerability finding counts. Those values are intentionally not guessed.

## What this evidence establishes

- The PR #53 source change is present in the merged integration branch.
- The post-merge configured CI job reached terminal SUCCESS.
- The configured local and synthetic contract checks listed above completed successfully.
- The inspected source contains explicit admission revalidation and connection cleanup paths.

## What this evidence does not establish

- A public DNS hostname or valid public TLS certificate.
- An externally observed WebSocket HTTP 101 handshake.
- A reachable production origin or production network-path reliability.
- Real approved market-data frames from a verified zero-cost provider.
- Provider-native fencing under Redis failover/data loss.
- Firebase owner/revocation end-to-end behavior.
- Android foreground/background/network-change behavior on the target phone.
- Multi-client/multi-replica production soak, real reconnect rate, or measured Cloudflare usage.
- Account-wide $0 billing status.

## Acceptance

**GREEN — PR #53 admission-race source change and post-merge CI verification.**

**YELLOW — Production WSS acceptance remains open** until the external prerequisites and real-environment evidence above are obtained. CI success is not substituted for production acceptance.

No deployment, external resource creation, paid-plan activation, provider activation, billing mutation, or APK release was performed.
