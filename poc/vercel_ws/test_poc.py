from __future__ import annotations

import json
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

import index as poc


class FastApiWebSocketPocTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(poc.app, headers={"origin": "http://testserver"})

    def test_vercel_hobby_duration_budget_is_respected(self) -> None:
        config = json.loads((Path(__file__).parent / "vercel.json").read_text())
        max_duration = config["functions"]["index.py"]["maxDuration"]
        probe_duration = 270
        self.assertTrue(config["fluid"])
        self.assertEqual(max_duration, 300)
        self.assertLess(probe_duration, max_duration)

    def test_vercel_preview_deployments_are_disabled_for_the_active_engineering_branch(self) -> None:
        config = json.loads((Path(__file__).parent / "vercel.json").read_text())
        deployment_enabled = config["git"]["deploymentEnabled"]
        self.assertIs(deployment_enabled["main"], True)
        self.assertIs(
            deployment_enabled["work/batch134-websocket-evidence-reconciliation"],
            False,
        )

    def test_health_is_explicitly_synthetic_only(self) -> None:
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "ok")
        self.assertEqual(response.json()["mode"], "synthetic-only")
        self.assertIs(response.json()["production_data_connected"], False)
        self.assertEqual(response.headers["cache-control"], "no-store")

    def test_home_exposes_bounded_270_second_probe_and_security_headers(self) -> None:
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("PROBE_LIMIT_MS = 270000", response.text)
        self.assertIn("fetch(\"/health\"", response.text)
        self.assertEqual(response.headers["x-content-type-options"], "nosniff")
        self.assertIn("frame-ancestors 'none'", response.headers["content-security-policy"])

    def test_cross_origin_websocket_is_closed_before_protocol_ready(self) -> None:
        client = TestClient(poc.app, headers={"origin": "https://attacker.example"})
        with client.websocket_connect("/ws") as socket:
            with self.assertRaises(WebSocketDisconnect) as closed:
                socket.receive_json()
            self.assertEqual(closed.exception.code, 1008)

    def test_empty_origin_websocket_is_closed_before_protocol_ready(self) -> None:
        client = TestClient(poc.app, headers={"origin": ""})
        with client.websocket_connect("/ws") as socket:
            with self.assertRaises(WebSocketDisconnect) as closed:
                socket.receive_json()
            self.assertEqual(closed.exception.code, 1008)

    def test_absent_origin_supports_non_browser_client(self) -> None:
        client = TestClient(poc.app)
        with client.websocket_connect("/ws") as socket:
            ready = socket.receive_json()
            self.assertEqual(ready["type"], "ready")
            self.assertEqual(ready["mode"], "synthetic-only")

    def test_valid_ping_returns_correlated_pong(self) -> None:
        with self.client.websocket_connect("/ws") as socket:
            ready = socket.receive_json()
            self.assertEqual(ready["type"], "ready")
            self.assertEqual(ready["mode"], "synthetic-only")
            socket.send_json({"type": "ping", "id": "unit-test-1"})
            pong = socket.receive_json()
            self.assertEqual(pong["type"], "pong")
            self.assertEqual(pong["id"], "unit-test-1")
            self.assertEqual(pong["sequence"], 1)
            self.assertEqual(pong["session_id"], ready["session_id"])
            self.assertIsInstance(pong["server_time_unix_ms"], int)

    def test_malformed_json_is_rejected_and_closed(self) -> None:
        with self.client.websocket_connect("/ws") as socket:
            socket.receive_json()
            socket.send_text("{not-json")
            self.assertEqual(socket.receive_json()["code"], "invalid_message")
            with self.assertRaises(WebSocketDisconnect) as closed:
                socket.receive_json()
            self.assertEqual(closed.exception.code, 1003)

    def test_unsupported_message_type_is_rejected(self) -> None:
        with self.client.websocket_connect("/ws") as socket:
            socket.receive_json()
            socket.send_json({"type": "subscribe", "id": "not-supported"})
            self.assertEqual(socket.receive_json()["code"], "invalid_message")
            with self.assertRaises(WebSocketDisconnect) as closed:
                socket.receive_json()
            self.assertEqual(closed.exception.code, 1003)

    def test_binary_frame_is_rejected(self) -> None:
        with self.client.websocket_connect("/ws") as socket:
            socket.receive_json()
            socket.send_bytes(b"binary-frame")
            self.assertEqual(socket.receive_json()["code"], "invalid_message")
            with self.assertRaises(WebSocketDisconnect) as closed:
                socket.receive_json()
            self.assertEqual(closed.exception.code, 1003)

    def test_oversized_message_is_rejected(self) -> None:
        with self.client.websocket_connect("/ws") as socket:
            socket.receive_json()
            socket.send_text("x" * (poc.MAX_MESSAGE_CHARS + 1))
            self.assertEqual(socket.receive_json()["code"], "message_too_large")
            with self.assertRaises(WebSocketDisconnect) as closed:
                socket.receive_json()
            self.assertEqual(closed.exception.code, 1009)

    def test_rate_limit_closes_after_configured_window_capacity(self) -> None:
        with self.client.websocket_connect("/ws") as socket:
            socket.receive_json()
            for number in range(poc.MAX_MESSAGES_PER_WINDOW):
                socket.send_json({"type": "ping", "id": f"rate-{number}"})
                self.assertEqual(socket.receive_json()["type"], "pong")
            socket.send_json({"type": "ping", "id": "over-limit"})
            self.assertEqual(socket.receive_json()["code"], "rate_limited")
            with self.assertRaises(WebSocketDisconnect) as closed:
                socket.receive_json()
            self.assertEqual(closed.exception.code, 1013)

    def test_idle_timeout_emits_terminal_notice(self) -> None:
        original_timeout = poc.IDLE_TIMEOUT_SECONDS
        poc.IDLE_TIMEOUT_SECONDS = 0.01
        try:
            with self.client.websocket_connect("/ws") as socket:
                socket.receive_json()
                notice = socket.receive_json()
                self.assertEqual(notice["type"], "idle_timeout")
                with self.assertRaises(WebSocketDisconnect) as closed:
                    socket.receive_json()
                self.assertEqual(closed.exception.code, 1000)
        finally:
            poc.IDLE_TIMEOUT_SECONDS = original_timeout

    def test_independent_connections_have_isolated_sequence_and_session_identity(self) -> None:
        client_a = TestClient(poc.app, headers={"origin": "http://testserver"})
        client_b = TestClient(poc.app, headers={"origin": "http://testserver"})
        with client_a.websocket_connect("/ws") as first, client_b.websocket_connect("/ws") as second:
            ready_a = first.receive_json()
            ready_b = second.receive_json()
            self.assertNotEqual(ready_a["session_id"], ready_b["session_id"])

            for socket, ready, message_id in (
                (first, ready_a, "client-a"),
                (second, ready_b, "client-b"),
            ):
                socket.send_json({"type": "ping", "id": message_id})
                pong = socket.receive_json()
                self.assertEqual(pong["sequence"], 1)
                self.assertEqual(pong["id"], message_id)
                self.assertEqual(pong["session_id"], ready["session_id"])

    def test_message_id_accepts_64_characters_and_rejects_65(self) -> None:
        with self.client.websocket_connect("/ws") as socket:
            socket.receive_json()
            socket.send_json({"type": "ping", "id": "a" * 64})
            self.assertEqual(socket.receive_json()["id"], "a" * 64)

        with self.client.websocket_connect("/ws") as socket:
            socket.receive_json()
            socket.send_json({"type": "ping", "id": "a" * 65})
            self.assertEqual(socket.receive_json()["code"], "invalid_message")
            with self.assertRaises(WebSocketDisconnect) as closed:
                socket.receive_json()
            self.assertEqual(closed.exception.code, 1003)

    def test_non_object_json_payload_is_rejected(self) -> None:
        for payload in ("null", "[]", '"ping"', "42"):
            with self.subTest(payload=payload):
                with self.client.websocket_connect("/ws") as socket:
                    socket.receive_json()
                    socket.send_text(payload)
                    self.assertEqual(socket.receive_json()["code"], "invalid_message")
                    with self.assertRaises(WebSocketDisconnect) as closed:
                        socket.receive_json()
                    self.assertEqual(closed.exception.code, 1003)


if __name__ == "__main__":
    unittest.main()
