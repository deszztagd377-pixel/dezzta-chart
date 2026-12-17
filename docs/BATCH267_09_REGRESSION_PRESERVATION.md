# Batch 267.09 — Regression Preservation

**Existing acceptance checks preserved. Exact-head CI pending.**

The patch retains the existing slow-start heartbeat test, single-owner two-instance test, stop retry tests, and Server Master switch tests. The new delayed-Redis test supplements rather than replaces those checks. No existing GREEN behavior is intentionally removed.
