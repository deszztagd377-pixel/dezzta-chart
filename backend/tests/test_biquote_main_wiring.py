import pytest

import app.main as main_module

from app.config import Settings


def _production_settings():
    return Settings(
        app_env="production",
        firebase_project_id="dezzta-test-project",
        redis_url="rediss://test-user:test-password@localhost:6379/0",
        market_data_ws_token="biquote-wiring-test-token",
        operator_incident_token="biquote-wiring-test-operator-token-000000",
        cors_allowed_origins=("https://chart.example",),
        instrument_registry_db_path="/tmp/dezzta-biquote-wiring-test.sqlite3",
        websocket_server_owner_uid="dezzta-test-owner",
    )


class GuardWithoutRedis:
    redis_client = None

    async def ensure_websocket_server_state(self, *, default_enabled=False):
        return None

    async def get_websocket_server_state(self):
        return {"enabled": False, "scope": "shared", "revision": 0}

    async def set_websocket_server_enabled(self, enabled):
        return {"enabled": enabled, "scope": "shared", "revision": 1}


def test_production_biquote_source_requires_explicit_terms_approval():
    with pytest.raises(ValueError, match="BIQUOTE quote source is blocked"):
        main_module.create_app(
            _production_settings(),
            shared_guard=GuardWithoutRedis(),
            biquote_quote_runtime_factory=lambda redis, registry: object(),
        )


def test_production_biquote_source_requires_shared_redis_protection_after_approval():
    with pytest.raises(ValueError, match="shared Redis ticket, capacity and pair-demand"):
        main_module.create_app(
            _production_settings(),
            shared_guard=GuardWithoutRedis(),
            biquote_quote_source_approved=True,
        )
