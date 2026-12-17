# 268.05 — Durable Object SQLite Storage Quota

**GREEN — official free-tier storage limits verified.**

Cloudflare documents Workers Free SQLite-backed Durable Object storage limits of 5 million row reads/day, 100,000 row writes/day and 5 GB total stored data. Writes include operations such as setting alarms and deleting data. The repository's local Durable Object tests do not consume the user's production namespace quota and do not prove account storage availability.

Reference: https://developers.cloudflare.com/durable-objects/platform/pricing/ (checked 8 Dec 2026).
