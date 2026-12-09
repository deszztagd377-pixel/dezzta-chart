# 268.09 — CI Runtime and Production Cost Boundary

**GREEN — workflow boundary inspected; CI-minute allowance unverified.**

The repository workflow runs local Node, workerd, Durable Object, Redis TLS fixture, backend and frontend tests. It does not deploy the production ingress Worker. This separation avoids using production Cloudflare resources for test proof. GitHub Actions minutes are a separate account quota and must not be assumed unlimited or free without checking repository visibility and plan allowance.
