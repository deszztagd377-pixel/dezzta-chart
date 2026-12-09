# 266.02 — Redis TLS Transport

**GREEN — source contract inspected; exact-head CI pending.**

- File: `backend/app/shared_guard.py`.
- `rediss://` config requires certificate validation and hostname verification.
- Optional CA bundle must be an absolute path and cannot be paired with `redis://`.
- Production config rejects non-TLS Redis URLs.
- Source/client options inspected. No real target-host TLS handshake was performed.
