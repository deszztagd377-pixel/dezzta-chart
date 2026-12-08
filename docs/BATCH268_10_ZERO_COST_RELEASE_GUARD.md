# 268.10 — ZERO COST Release Guard

**GREEN — release rule; account-wide billing YELLOW/unverified.**

Before any Cloudflare deployment or resource creation, require read-only evidence of: Workers plan = Free; no Workers Paid subscription; no paid add-on; no paid DO namespace/backend; no pending billable usage or invoice; current daily quota headroom; and explicit configuration review. If any item cannot be verified, do not deploy. No resource activation, plan change, or billing mutation occurred in Batch 268.

This is a fail-closed project policy, not a claim that the external account is already at $0 or will remain $0 forever.
