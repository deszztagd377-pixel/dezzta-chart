# Batch 275-08 — Test evidence matrix

| Evidence | Result | What it proves | What it does not prove |
|---|---|---|---|
| New ON → OFF after lease-acquisition regression | PASS | Final pre-start state read blocks stale ON | Public deployment behavior |
| Backend pytest | 1,659 passed; 1 skipped; 12 warnings | Backend source regressions at tested tree | Skipped test execution or live provider behavior |
| Redis TLS fixture | 1 passed | CA/hostname/TLS path in isolated fixture | Production Redis topology |
| Redis AOF restart and ACL fixture | PASS | Persisted ACL and data survive controlled container restart | Replica failover safety |
| Cloudflare workerd WSS fixture | PASS | Local service-bound handshake and bidirectional frame behavior | Public hostname, certificate, external HTTP 101 |
| Backend container smoke | PASS | Health, ACL, AOF, outage fail-closed, reconnection, non-root and SQLite checks | Real production host acceptance |
| npm audit / pip-audit / Trivy / Gitleaks | CI terminal success; npm audit 0; pip-audit no known vulnerabilities | Bounded scanner findings for scanned scope | All future dependency or runtime risk |

CI run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48097356612
