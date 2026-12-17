# 266.01 — Public Redis Accessor

**GREEN — source change committed; exact-head CI pending.**

- Files: `backend/app/main.py`, `backend/app/shared_guard.py`.
- ACK wiring now reads `shared_guard.redis_client`, not private `shared_guard._redis`.
- The guard exposes a read-only public property returning the configured/injected client.
- ACK-enabled construction remains fail-closed if no shared client is exposed.
- Verified by commit diff and source read-back. Workflow #48014887170 was pending; no test pass claimed.
- Does not prove production Redis connectivity, TLS or ACK runtime acceptance.
