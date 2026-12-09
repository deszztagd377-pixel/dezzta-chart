# Batch 272 — Backend container smoke evidence

The workflow built the backend container and ran a smoke procedure against an isolated container with a shared Redis guard and persistent volume.

The job log records successful health JSON validation and checks covering Redis ACL authentication, AOF data across restart, fail-closed API response during Redis outage, backend reconnection, non-root identity, mounted-volume ownership, SQLite integrity/restart persistence, and HTTP rate-limit rejection.

This is controlled CI-container evidence. It is not a production-host soak, public ingress test, or multi-replica production test.
