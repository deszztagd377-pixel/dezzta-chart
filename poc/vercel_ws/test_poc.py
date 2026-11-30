from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from poc.vercel_ws import index as poc


@pytest.fixture()
def client() -> TestClient:
    return TestClient(poc.app)


def test_vercel_function_has_explicit_300_second_fluid_limit() -> None:
    config_path = Path(__file__).with_name("vercel.json")
    config = json.loads(config_path.read_text(encoding="utf-8"))
    assert config["fluid"] is True
    assert config["functions"]["index.py"]["maxDuration"] == 300
    assert config["git"]["deploymentEnabled"]["work/production-wss-edge-proxy"] is False


def test_root_serves_protected_test_page_and_security_headers(client: TestClient) -> None:
    response = client.get("/")
    assert response.status_code == 200
    assert "DEZZTA CHART" in response.text
    assert "270000" in response.text
    assert "330000" not in response.text
    assert response.headers["cache-control"] == "no-store"
    assert "frame-ancestors 'none'" in response.headers["content-security-policy"]


def test_health_is_explicitly_synthetic_only(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "dezzta-ws-poc",
        "mode": "synthetic-only",
        "production_data_connected": False,
    }
    assert response.headers["cache-control"] == "no-store"


def test_websocket_ready_and_ping_pong_round_trip(client: TestClient) -> None:
    with client.websocket_connect("/ws") as websocket:
        ready = websocket.receive_json()
        assert ready["type"] == "ready"
        assert ready["mode"] == "synthetic-only"
        assert isinstance(ready["session_id"], str) and len(ready["session_id"]) == 32

        websocket.send_json({"type": "ping", "id": "contract-1"})
        pong = websocket.receive_json()
        assert pong["type"] == "pong"
        assert pong["id"] == "contract-1"
        assert pong["sequence"] == 1
        assert pong["session_id"] == ready["session_id"]
        assert isinstance(pong["server_time_unix_ms"], int)


def test_new_connection_gets_a_distinct_session(client: TestClient) -> None:
    with client.websocket_connect("/ws") as first:
        first_session = first.receive_json()["session_id"]
    with client.websocket_connect("/ws") as second:
        second_session = second.receive_json()["session_id"]
    assert first_session != second_session


def test_invalid_json_is_rejected_and_connection_closed(client: TestClient) -> None:
    with client.websocket_connect("/ws") as websocket:
        assert websocket.receive_json()["type"] == "ready"
        websocket.send_text("{not-json")
        response = websocket.receive_json()
        assert response == {"type": "error", "code": "invalid_message"}
        with pytest.raises(WebSocketDisconnect) as closed:
            websocket.receive_json()
        assert closed.value.code == 1003


def test_binary_message_is_rejected(client: TestClient) -> None:
    with client.websocket_connect("/ws") as websocket:
        assert websocket.receive_json()["type"] == "ready"
        websocket.send_bytes(b"binary-not-supported")
        response = websocket.receive_json()
        assert response == {"type": "error", "code": "invalid_message"}
        with pytest.raises(WebSocketDisconnect) as closed:
            websocket.receive_json()
        assert closed.value.code == 1003


def test_oversized_message_is_rejected(client: TestClient) -> None:
    with client.websocket_connect("/ws") as websocket:
        assert websocket.receive_json()["type"] == "ready"
        websocket.send_text(json.dumps({"type": "ping", "id": "x" * 600}))
        response = websocket.receive_json()
        assert response == {"type": "error", "code": "message_too_large"}
        with pytest.raises(WebSocketDisconnect) as closed:
            websocket.receive_json()
        assert closed.value.code == 1009


def test_rate_limit_allows_twelve_messages_then_closes(client: TestClient) -> None:
    with client.websocket_connect("/ws") as websocket:
        assert websocket.receive_json()["type"] == "ready"
        for number in range(13):
            websocket.send_json({"type": "ping", "id": f"rate-{number}"})

        for number in range(poc.MAX_MESSAGES_PER_WINDOW):
            pong = websocket.receive_json()
            assert pong["type"] == "pong"
            assert pong["id"] == f"rate-{number}"

        limited = websocket.receive_json()
        assert limited == {"type": "error", "code": "rate_limited"}
        with pytest.raises(WebSocketDisconnect) as closed:
            websocket.receive_json()
        assert closed.value.code == 1013


def test_idle_timeout_sends_notice_and_closes(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(poc, "IDLE_TIMEOUT_SECONDS", 0.01)
    with client.websocket_connect("/ws") as websocket:
        ready = websocket.receive_json()
        assert ready["type"] == "ready"
        timeout_notice = websocket.receive_json()
        assert timeout_notice == {
            "type": "idle_timeout",
            "session_id": ready["session_id"],
        }
        with pytest.raises(WebSocketDisconnect) as closed:
            websocket.receive_json()
        assert closed.value.code == 1000
