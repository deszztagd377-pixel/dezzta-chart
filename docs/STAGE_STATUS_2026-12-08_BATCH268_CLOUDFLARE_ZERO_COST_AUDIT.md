# Batch 268 — Cloudflare ZERO COST Quota and Billing Boundary Audit

Date: 8 December 2026  
Reviewed source HEAD: `d9309dcf0816e2451e5b228cb55146d00080cc48`  
Scope: Cloudflare Workers, Durable Objects, WebSocket billing semantics, deployment exposure and CI/runtime separation.

**Evidence labels:** GREEN = official pricing/configuration/source facts verified; YELLOW = account-specific plan/usage not independently readable; RED = no known paid resource created in this work cycle. This is not an account billing certification.

| # | Record | Result | Boundary |
|---:|---|---|---|
| 1 | Workers Free request/CPU limits | GREEN — official docs | Account plan unverified |
| 2 | Durable Objects Free quota | GREEN — official docs | DO namespace/account use unverified |
| 3 | Worker WebSocket request billing | GREEN — official docs | Production request rate not measured |
| 4 | Durable Object WebSocket duration | GREEN — official docs | No production DO WebSocket deployed |
| 5 | SQLite DO storage quota | GREEN — official docs | Actual account storage not queried |
| 6 | Spending-limit caveat | GREEN — official docs | A spend cap is not an absolute invoice cap |
| 7 | Production ingress exposure flags | GREEN — source config | No deployment performed |
| 8 | Production ingress binding inventory | GREEN — source config | No account resource inventory in this audit |
| 9 | CI/runtime boundary | GREEN — workflow/source | GitHub Actions minutes are a separate quota |
| 10 | ZERO COST release rule | GREEN — policy documented | Account-wide $0 remains unverified |

## Official source facts used

- Workers Free includes 100,000 requests/day and 10 ms CPU per invocation; Workers Paid has a minimum $5 USD/month account charge plus metered usage beyond included allowances. WebSocket connections to a Worker count as an initial request; WebSocket messages routed through a Worker do not count as requests.
- Durable Objects are available on Workers Free using SQLite storage. Free limits include 100,000 requests/day, 13,000 GB-s/day, 5 million row reads/day, 100,000 row writes/day and 5 GB stored data. On Workers Free, operations beyond free limits fail rather than becoming paid overage.
- Durable Object WebSocket connections require a request; incoming WebSocket messages are counted using a 20:1 billing ratio for compute requests. An accepted non-hibernating WebSocket can keep an Object active and accrue duration.
- Spending limits do not stop every possible charge; existing stored data charges can continue and a spending limit does not guarantee a maximum invoice amount.
- The checked production ingress Wrangler config explicitly sets `workers_dev: false`, `preview_urls: false`, and `observability.enabled: false`; no production ingress deployment was performed.

## Source and account boundary

The production ingress Worker source is a proxy/validation layer and its Wrangler file contains no Durable Object binding. The Durable Object runtime suite is a local CI test target, not proof of a deployed production Durable Object. The account's current plan, subscriptions, invoices, resource usage and remaining free quota are not readable in this audit; do not infer them from source code.

Official references:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/durable-objects/platform/pricing/
- https://developers.cloudflare.com/durable-objects/platform/spend-management/
- https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/

## Decision

Keep Workers Paid disabled; do not deploy, create DO namespaces, add bindings, activate routes, enable observability, or add recurring workloads in this work cycle. Preserve local CI/runtime tests only. Treat every production deployment as a separate cost-gated action that requires verified Free plan status and quota headroom. No "forever zero cost" guarantee is made without ongoing account-level evidence.
