# WebSocket dependency remediation — 2026-12-06

## Applied source change

Commit: 02ea425417083b14ec7a8eed1dfcaddbb88686ea

The root npm manifest now pins three transitive WebSocket packages through root-level npm overrides, and the v3 lockfile was updated to the same resolved package versions:

| Package | Previous lock | Pinned target | Reason |
|---|---:|---:|---|
| ws | 8.22.2 | 8.23.1 | Fixes GHSA-37g9-w4hg-h9qr |
| websocket-driver | 0.7.5 | 0.8.3 | Includes fixes through GHSA-mxfr-rg9v-vp3c and GHSA-pgmr-8h6h-x8vv |
| websocket-extensions | 0.1.4 | 0.3.0 | Moves beyond the affected <0.2.0 range for CVE-2026-134813 |

The package tarball integrity values and dependency metadata were cross-checked against published npm lockfiles. The websocket-driver 0.8.3 dependency range requires websocket-extensions >=0.2.0; updating only the driver would have left the extension layer below its required security baseline.

## Verification boundary

- Git source mutation succeeded and branch ref was updated to the remediation commit.
- The previous Automated Tests run on parent commit 39ae22c6fff97ed22aec7791119fa31c7e7f2783 still installed the old dependency graph because it started before the remediation commit was pushed.
- That parent run is not evidence for or against the new lockfile.
- The remediation commit must pass a fresh npm ci, root audit, temporary Miniflare audit, and runtime tests before the dependency gate is marked green.
- No production deployment or paid plan activation was performed.

## Required acceptance checks

1. npm ci succeeds with npm 10.8.2.
2. npm ls ws websocket-driver websocket-extensions --all resolves only the pinned versions.
3. npm audit --audit-level=high reports zero high/critical findings.
4. The temporary Miniflare dependency install retains all three overrides and its audit reporter passes.
5. cloudflare/proof/worker.miniflare-test.mjs actually executes in pinned workerd.
6. Durable Object SQLite tests, frontend tests/build, and remaining backend/security checks complete.