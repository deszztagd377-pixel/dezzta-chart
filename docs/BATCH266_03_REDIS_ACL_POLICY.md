# 266.03 — Production Redis ACL Guard

**GREEN — source guard inspected; target account acceptance open.**

- File: `backend/app/config.py`.
- Production requires a TLS Redis URL with both ACL username and password.
- Redis URL is excluded from Settings repr to reduce accidental secret exposure.
- Existing parameterized config tests cover missing/insecure URL shapes; exact-head CI pending.
- Actual Redis ACL command/key scope, credential rotation and billing remain unverified.
