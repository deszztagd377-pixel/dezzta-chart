# Batch 278 — production provider activation guard

Status: GREEN — regression coverage added; existing runtime guard retained.

The production configuration validation in `backend/app/config.py` rejects production settings when any of these are present:
- a Databento API credential;
- Databento live mode enabled;
- Databento historical mode enabled.

Batch 278 adds parameterized regression cases for each individual path and the combined path. It also tests that a valid production configuration with no provider credential remains disconnected.

Important scope distinction: this batch adds test coverage. It does not claim to have introduced the underlying runtime guard, and it does not enable a market-data provider.

CI evidence: run #48194078488, step 34 (Run backend tests) completed successfully.
