# Batch 275-01 — Exact-head acceptance

Date: 8 December 2026

- PR #47: https://github.com/deszztagd377-pixel/dezzta-chart/pull/47 (merged).
- Tested PR head: `e185056f9cc00927ad3a19cc891fb97e2d31d01e`.
- Integrated squash commit: `c5bca1374f943fa4db55d105dab845bbc675ed52`.
- Both commits have the identical Git tree SHA: `489b7f75ed59052a85da4d45fa9ff5734bf8619b`; the tested source tree is therefore the integrated source tree.
- CI run #48097356612: terminal SUCCESS; job conclusion SUCCESS; no failed step conclusions reported.
- Backend pytest: 1,659 passed, 1 skipped, 12 warnings in 91.85 seconds. The skipped backend Redis TLS integration test is not counted as executed; a separate Redis TLS fixture test passed 1/1.
- New regression `test_production_provider_start_rechecks_shared_server_master_state`: PASSED.
- This is exact source-tree and fixture evidence. It does not establish public WSS or external production acceptance.
