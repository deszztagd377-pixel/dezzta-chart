# 266.09 — ZERO MONEY Provider Boundary

**GREEN — production configuration guard inspected; external billing unverified.**

- File: `backend/app/config.py`.
- Production rejects Databento credentials and live/historical provider enablement under the ZERO MONEY policy.
- Provider adapters remain optional and are not activated by backend startup alone.
- No paid provider, trial, deployment or provider activation was performed.
- Source checks cannot certify every connected account's billing state.
