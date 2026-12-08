from __future__ import annotations

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def make_settings(tmp_path):
    return Settings(
        app_env="test",
        market_data_ws_token="test-secret",
        cors_allowed_origins=("http://localhost:5173",),
        instrument_registry_db_path=str(tmp_path / "readiness.sqlite3"),
    )


def make_source_app(tmp_path):
    application = create_app(
        make_settings(tmp_path),
        publisher_runtime_factory=lambda _source_store: {},
    )
    application.state.ohlcv_publisher_status["state"] = "running"
    return application


def test_local_runtime_is_not_market_data_ready(tmp_path):
    application = create_app(make_settings(tmp_path))

    response = TestClient(application).get("/ready")

    assert response.status_code == 503
    assert response.json()["status"] == "not_ready"
    assert response.json()["runtime_role"] == "local"
    assert response.json()["reason"] == "production_market_data_runtime_not_configured"


def test_source_runtime_requires_publisher_running(tmp_path, monkeypatch):
    application = make_source_app(tmp_path)
    application.state.ohlcv_publisher_status["state"] = "stopped"
    monkeypatch.setattr(
        application.state.provider,
        "status",
        lambda: {"state": "live", "connected": True},
    )

    response = TestClient(application).get("/ready")

    assert response.status_code == 503
    assert response.json()["reason"] == "publisher_not_running"


def test_source_runtime_rejects_disconnected_provider(tmp_path, monkeypatch):
    application = make_source_app(tmp_path)
    monkeypatch.setattr(
        application.state.provider,
        "status",
        lambda: {"state": "disconnected", "connected": False},
    )

    response = TestClient(application).get("/ready")

    assert response.status_code == 503
    assert response.json()["reason"] == "provider_disconnected"


def test_source_runtime_rejects_degraded_provider_even_if_connected(tmp_path, monkeypatch):
    application = make_source_app(tmp_path)
    monkeypatch.setattr(
        application.state.provider,
        "status",
        lambda: {
            "state": "degraded",
            "connected": True,
            "api_key": "must-never-be-returned",
            "redis_url": "rediss://user:secret@example.invalid/0",
        },
    )

    response = TestClient(application).get("/ready")

    assert response.status_code == 503
    assert response.json()["reason"] == "provider_not_live"
    assert "api_key" not in response.text
    assert "redis_url" not in response.text
    assert "must-never-be-returned" not in response.text
    assert "secret@example.invalid" not in response.text


def test_source_runtime_is_ready_only_when_publisher_and_provider_are_live(tmp_path, monkeypatch):
    application = make_source_app(tmp_path)
    monkeypatch.setattr(
        application.state.provider,
        "status",
        lambda: {"state": "live", "connected": True},
    )

    response = TestClient(application).get("/ready")

    assert response.status_code == 200
    assert response.json()["status"] == "ready"
    assert response.json()["market_data_ready"] is True
    assert response.json()["runtime_role"] == "source"


def test_readiness_response_is_not_cacheable_and_hides_provider_details(tmp_path, monkeypatch):
    application = make_source_app(tmp_path)
    monkeypatch.setattr(
        application.state.provider,
        "status",
        lambda: {
            "state": "degraded",
            "connected": True,
            "last_error": "private-upstream-detail",
        },
    )

    response = TestClient(application).get("/ready")

    assert response.headers["cache-control"] == "private, no-store, max-age=0"
    assert response.headers["pragma"] == "no-cache"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "private-upstream-detail" not in response.text
