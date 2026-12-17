# Batch 276.05 — Exact-Head CI Evidence

Date: 8 December 2026  
Status: GREEN — workflow terminal conclusion SUCCESS.

Pull request: https://github.com/deszztagd377-pixel/dezzta-chart/pull/48  
Tested head: 937e6ec38eabb57199d52ce13a9b1f6a5d572104  
Workflow: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48101136716

The exact-head workflow completed with conclusion SUCCESS. Backend pytest reported 1,663 passed, 1 skipped, and 12 warnings. The four Batch 276 ambiguous-acquisition tests are individually shown as PASSED in the job log.

The skipped test is the backend Redis TLS integration test because the isolated Redis TLS fixture is not configured in that pytest invocation. The workflow separately runs an isolated Redis TLS/CA/hostname fixture; this does not establish the future production Redis topology.

CI success validates the tested repository tree and configured fixtures. It is not proof of a publicly reachable production WSS endpoint.
