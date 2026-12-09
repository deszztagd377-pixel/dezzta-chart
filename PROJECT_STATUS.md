# CURRENT AUTHORITATIVE CHECKPOINT — 9 December 2026

Latest merged code change: [PR #53 — WebSocket Server Master admission-race closure](https://github.com/deszztagd377-pixel/dezzta-chart/pull/53), squash-merged into integration branch `work/batch263-provider-stop-confirmation`.

- Merge commit: `3bba480e8ea3403d624e68452427a00ceb73c39c`.
- Post-merge CI: [run #48200564840](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48200564840) — terminal **SUCCESS**; the sole job completed.
- The workflow job reported all 45 main steps and all cleanup steps (85–91) completed successfully.
- Relevant completed checks include Cloudflare ingress contract and isolated Worker tests (12–16), Durable Object isolation tests (17), frontend tests/build and bundle secret scans (18–24), isolated ASGI/WebSocket runtime and local workerd contract tests (25–28), FastAPI WebSocket POC (30), backend tests (34), bounded synthetic benchmarks (35–38), dependency audit (39), backend image build (40), shared-Redis/persistent-volume container smoke test (41), image scan and vulnerability-report handling (42–44), and secret/dependency enforcement (45).
- The fetched job summary did not expose backend test counts, benchmark values, or vulnerability finding counts; none are inferred.
- PR #53 implementation closes the Server Master admission race by rechecking shared server state after the socket enters the active-connection set and before authentication/subscription proceeds. OFF closes with 1012; unavailable control state closes fail-closed with 1013. The cleanup path removes the socket from the active set, cancels/awaits lease refresh where possible, and attempts shared connection-lease release.
- Source inspection confirmed the nested subscription cleanup also unsubscribes the stream and attempts ACK/provider-demand lease release. This source inspection is not a live production shutdown test.

## PR #53 verification record

See [PR #53 post-merge CI and admission-race evidence](docs/PR53_POST_MERGE_CI_AND_ADMISSION_RACE_EVIDENCE.md).

The CI run proves the configured tests and isolated local contracts passed. It does **not** prove a publicly reachable production WSS endpoint, a real approved provider feed, provider-native fencing, Firebase revocation E2E, Android lifecycle E2E, or a production multi-client soak.

## Prior completed work retained

- [PR #52](https://github.com/deszztagd377-pixel/dezzta-chart/pull/52) remains merged: configured `marketDataApiBaseUrl` is passed into `SettingsPanel`; its post-merge CI run #48199045912 completed successfully.
- [PR #51](https://github.com/deszztagd377-pixel/dezzta-chart/pull/51) remains merged: production Databento activation regression coverage and alert delivery hard-OFF Compose overrides; its exact-head CI run #48194078488 completed successfully.
- PRs #43, #44, #47, #48, #49, and #50 remain part of the preserved integration history. Previously green work is not being repeated.
- PR #41 remains OPEN / DRAFT / unmerged. Its broad change set still requires a complete independent review; it is not treated as an accepted integration.

## Acceptance boundary

- **GREEN:** PR #53 admission-race source change is merged; post-merge workflow run #48200564840 is terminal SUCCESS; all reported workflow main and cleanup steps completed successfully. The source cleanup paths were inspected.
- **YELLOW / NOT ACCEPTED:** Production WSS still requires a public hostname, valid TLS, external HTTP 101, reachable origin, approved real provider frames with verified zero-cost terms, Redis failover fencing, Firebase owner/revocation E2E, Android lifecycle E2E, multi-client/multi-replica soak, and measured quota usage.
- The persistent Redis provider claim is not a provider-native fencing token and cannot alone prove safety after Redis failover/data loss.
- No production origin host or managed domain has been verified in the project checkpoint. Local workerd/ASGI fixtures, synthetic Worker tests, synthetic benchmarks, and CI do not substitute for public WSS evidence.
- Account-wide Cloudflare/Vercel/provider billing remains **UNVERIFIED**. Code-level OFF guards are not proof of an account-wide $0 balance. No deployment, Workers Paid activation, paid service activation, billing mutation, provider activation, or APK release occurred in this work.
- Production WSS activation remains deferred until Stage 6 APK release, as required. Server Master ON/OFF and the separate seconds-timeframe ON/OFF remain distinct controls.

Stage control remains unchanged:
- Stage 1: **30/40 provisional (75%)**.
- Gate 10: **0/10 LOCKED**.
- Stages 2–6 remain gated.
- Final APK release remains Stage 6 only.

Deadline target: 24 December 2026; **15 calendar days remain** as of 9 December 2026. This remains a target, not a guarantee; external production prerequisites are not yet verified.

## Provider ownership lease release read-back — 9 December 2026

- Code and regression tests are recorded in [provider lease release read-back evidence](docs/PROVIDER_LEASE_RELEASE_READBACK_EVIDENCE.md).
- Final tested commit: `f1dd8e6ff7c40ec7d6a041844388fb196352ba5a`.
- CI run [#48212180477](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48212180477) reached terminal **SUCCESS**; all 52 steps completed.
- Backend pytest: **1,672 passed, 1 skipped, 14 warnings**.
- The release path now reads back the Redis token after an ambiguous release result and retires a stale local claim when the token is absent or belongs to another owner. The successor token is not modified.
- This change improves lease recovery but does not supply provider-native fencing or prove Redis failover safety.
- No Stage 1 point is awarded by this evidence alone. Stage 1 remains **30/40 provisional (75%)**; Gate 10 remains **0/10 LOCKED**.
