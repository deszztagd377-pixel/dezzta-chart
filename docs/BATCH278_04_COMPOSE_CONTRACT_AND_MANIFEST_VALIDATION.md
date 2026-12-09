# Batch 278 — Compose source contract and manifest validation

Status: GREEN — source contract and workflow manifest validation completed.

A regression test reads the production Tunnel Compose file and asserts that both alert-related hard-off environment values remain in the backend service block.

The CI workflow also ran the existing production Cloudflare Tunnel Compose validation step (step 14), which completed successfully.

The source test checks the exact service block boundary before `cloudflared`; it is not a live Tunnel connection test and does not validate a real production hostname, token, or origin.
