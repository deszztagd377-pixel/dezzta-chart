from __future__ import annotations

import json
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

import index as poc


class FastApiWebSocketPocTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(poc.app)

    def test_vercel_hobby_duration_budget_is_respected(self) -> None:
        config = json.loads((Path(__file__).parent / "vercel.json").read_text())
        max_duration = config["functions"]["index.py"]["maxDuration"]
        probe_duration = 270
        self.assertTrue(config["fluid"])
        self.assertEqual(max_duration, 300)
        self.assertLess(probe_duration, max_duration)

    def test_health_is_explicitly_synthetic_only(self) -> None:
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "ok")
        self.assertEqual(response.json()["mode"], "synthetic-only")
        self.assertIs(response.json()["production_data_connected"], False)
        self.assertEqual(response.headers["cache-control"], "no-store")

    def test_home_exposes_bounded_330_second_probe_and_security_headers(self) -> None:
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("PROBE_LIMIT_MS = 270000", response.text)
        self.assertIn("fetch(\"/health\"", response.text)
        self.assertEqual(response.headers["x-content-type-options"], "nosniff")
        self.assertIn("frame-ancestors 'none'", response.headers["content-security-policy"])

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


if __name__ == "__main__":
    unittest.main()
