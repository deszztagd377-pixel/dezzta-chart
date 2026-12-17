# Batch 276.07 — Operational Failure Modes

Date: 8 December 2026  
Status: GREEN — modeled cases covered by focused tests; production acceptance remains open.

| Condition | Expected behavior |
|---|---|
| SET NX succeeds | claim acquired |
| SET NX returns contention | claim not acquired |
| SET commits, response lost, exact token readable | recover own claim |
| another token readable | deny ownership |
| read-back unavailable | fail closed |
| Redis failover loses acknowledged data | not solved by this patch; production topology gate remains open |
| process dies while persistent claim remains | fail closed; operator reconciliation remains necessary |

A persistent non-expiring claim prevents automatic takeover while an old provider socket might still exist, but it can require manual reconciliation after an owner process disappears. This trade-off is intentional until a provider-enforced fencing protocol and durable Redis topology are accepted.
