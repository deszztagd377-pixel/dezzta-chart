from __future__ import annotations

import asyncio
import json
import time
import uuid
from urllib.parse import urlsplit
from collections import deque
from typing import Any

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse, JSONResponse

IDLE_TIMEOUT_SECONDS = 25.0
MAX_MESSAGE_CHARS = 512
MAX_MESSAGES_PER_WINDOW = 12
RATE_WINDOW_SECONDS = 10.0

app = FastAPI(
    title="DEZZTA CHART isolated WebSocket proof",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

PAGE = r"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>DEZZTA CHART — Protected WebSocket POC</title>
<style>
:root{color-scheme:dark;font:16px system-ui,sans-serif;background:#0b1220;color:#e5edf8}
body{max-width:760px;margin:0 auto;padding:24px 16px}
main{border:1px solid #26354b;border-radius:16px;padding:20px;background:#111c2e}
h1{font-size:1.35rem;margin:0 0 8px}p{color:#a9bad0;line-height:1.5}
.status{padding:10px 12px;border-radius:8px;background:#1c2a3f;margin:16px 0}
button{border:1px solid #48617e;border-radius:9px;background:#1a2a40;color:#eef6ff;padding:11px 15px;margin:4px;min-height:44px}
button:disabled{opacity:.45}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#080e18;border-radius:10px;padding:14px;min-height:170px;max-height:360px;overflow:auto}
small{color:#91a4bd}
</style>
</head>
<body>
<main>
<h1>DEZZTA CHART — Protected WebSocket POC</h1>
<p>Isolated synthetic connectivity check only. No market data, account credentials, database, Redis, or production worker is connected.</p>
<div class="status" id="status" role="status" aria-live="polite">Disconnected</div>
<button id="connect">Connect</button>
<button id="ping" disabled>Send synthetic ping</button>
<button id="probe" disabled>Run bounded 270-second lifetime probe</button>
<button id="disconnect" disabled>Disconnect</button>
<pre id="log" aria-live="polite">Waiting for a test connection.</pre>
<small>Connection is intentionally short-lived. Reconnect manually after a close to verify a fresh session. Keep this page visible during the 270-second probe; hiding the page invalidates the observation.</small>
</main>
<script>
(() => {
  const status = document.getElementById("status");
  const log = document.getElementById("log");
  const connectButton = document.getElementById("connect");
  const pingButton = document.getElementById("ping");
  const disconnectButton = document.getElementById("disconnect");
  const probeButton = document.getElementById("probe");
  const HEARTBEAT_INTERVAL_MS = 10000;
  const PROBE_LIMIT_MS = 270000;
  let socket = null;
  let pingNumber = 0;
  let probeInterval = null;
  let probeDeadline = null;
  let probeStartedAt = null;
  const write = (value) => {
    log.textContent += "\n" + JSON.stringify(value);
    log.scrollTop = log.scrollHeight;
  };
  const stopProbe = (reason) => {
    if (probeInterval !== null) window.clearInterval(probeInterval);
    if (probeDeadline !== null) window.clearTimeout(probeDeadline);
    probeInterval = null;
    probeDeadline = null;
    const elapsed = probeStartedAt === null ? null : Math.round(performance.now()-probeStartedAt);
    if (elapsed !== null) {
      write({type:"lifetime_probe_stopped",reason,elapsed_ms:elapsed});
      probeStartedAt = null;
    }
    probeButton.disabled = !socket || socket.readyState !== WebSocket.OPEN;
    probeButton.textContent = "Run bounded 270-second lifetime probe";
    return elapsed;
  };
  const setState = (value, connected, connecting = false) => {
    status.textContent = value;
    // Prevent a second socket from replacing the active connecting socket.
    connectButton.disabled = connected || connecting;
    pingButton.disabled = !connected;
    probeButton.disabled = !connected || probeInterval !== null;
    // Allow cancellation while CONNECTING as well as while OPEN.
    disconnectButton.disabled = !(connected || connecting);
  };
  connectButton.addEventListener("click", () => {
    if (socket && socket.readyState <= WebSocket.OPEN) return;
    const scheme = location.protocol === "https:" ? "wss:" : "ws:";
    socket = new WebSocket(scheme + "//" + location.host + "/ws");
    setState("Connecting…", false, true);
    socket.addEventListener("open", () => setState("Connected", true));
    socket.addEventListener("message", (event) => {
      try {
        const message = JSON.parse(event.data);
        write(message);
        if (message.type === "ready") {
          // Every fresh server session receives one automatic synthetic round-trip.
          // Reset the browser-side ID so each session starts at browser-1.
          pingNumber = 0;
          sendPing();
        }
        if (message.type === "idle_timeout") {
          // The message announces the timeout; the close event remains authoritative.
          status.textContent = "Idle timeout — waiting for close";
        }
      } catch {
        write({type:"invalid_server_message"});
      }
    });
    socket.addEventListener("close", (event) => {
      const elapsed = stopProbe("socket_closed");
      write({type:"websocket_close",code:event.code,reason:event.reason,elapsed_ms:elapsed});
      setState("Closed (" + event.code + ")", false);
    });
    socket.addEventListener("error", () => {
      // A browser error event does not guarantee the socket is CLOSED yet.
      // Keep the in-flight state until the authoritative close event arrives.
      write({type:"transport_error",detail:"Check protected deployment access and WebSocket upgrade."});
      status.textContent = "Connection error — waiting for close";
    });
  });
  const sendPing = () => {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    pingNumber += 1;
    socket.send(JSON.stringify({type:"ping",id:"browser-" + pingNumber}));
  };
  pingButton.addEventListener("click", sendPing);
  probeButton.addEventListener("click", () => {
    if (!socket || socket.readyState !== WebSocket.OPEN || probeInterval !== null) return;
    probeStartedAt = performance.now();
    write({type:"lifetime_probe_started",heartbeat_interval_ms:HEARTBEAT_INTERVAL_MS,probe_limit_ms:PROBE_LIMIT_MS,mode:"synthetic-only"});
    probeButton.disabled = true;
    probeButton.textContent = "Lifetime probe running…";
    probeInterval = window.setInterval(() => {
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        stopProbe("socket_not_open");
        return;
      }
      sendPing();
    }, HEARTBEAT_INTERVAL_MS);
    probeDeadline = window.setTimeout(() => {
      stopProbe("client_probe_limit_reached");
      if (socket && socket.readyState === WebSocket.OPEN) socket.close(1000, "bounded synthetic probe complete");
    }, PROBE_LIMIT_MS);
  });
  disconnectButton.addEventListener("click", () => {
    stopProbe("manual_disconnect");
    socket?.close(1000, "manual test disconnect");
  });
  // Background tabs and screen-off states can throttle browser timers. Do not
  // count a hidden-page interval as evidence about the platform's max duration.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && probeStartedAt !== null) {
      stopProbe("page_hidden_probe_invalidated");
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.close(1000, "probe invalidated: page hidden");
      }
    }
  });

  // The page is already behind deployment SSO; reuse that same browser session.
  // This gives the owner a protected HTTP health result in the same event log.
  fetch("/health", {cache:"no-store",credentials:"same-origin"})
    .then(async (response) => {
      let body = null;
      try { body = await response.json(); } catch { body = {type:"invalid_health_response"}; }
      write({type:"http_health",status:response.status,ok:response.ok,body});
    })
    .catch(() => write({type:"http_health_error"}));
})();
</script>
</body>
</html>"""


@app.get("/", response_class=HTMLResponse)
async def home() -> HTMLResponse:
    return HTMLResponse(
        PAGE,
        headers={
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self' wss:; base-uri 'none'; frame-ancestors 'none'",
        },
    )


@app.get("/health")
async def health() -> JSONResponse:
    return JSONResponse(
        {
            "status": "ok",
            "service": "dezzta-ws-poc",
            "mode": "synthetic-only",
            "production_data_connected": False,
        },
        headers={"Cache-Control": "no-store"},
    )


def is_same_origin(origin: str | None, host: str | None) -> bool:
    # Browser handshakes always carry Origin; native clients may omit it.
    # Missing Origin is permitted here because the POC is behind deployment SSO.
    if origin is None:
        return True
    if not origin or not host:
        return False
    try:
        parsed = urlsplit(origin)
    except ValueError:
        return False
    return (
        parsed.scheme in {"http", "https"}
        and parsed.netloc.lower() == host.lower()
        and parsed.username is None
        and parsed.password is None
        and parsed.path == ""
        and parsed.query == ""
        and parsed.fragment == ""
    )


@app.websocket("/ws")
async def websocket_probe(websocket: WebSocket) -> None:
    await websocket.accept()
    if not is_same_origin(
        websocket.headers.get("origin"),
        websocket.headers.get("host"),
    ):
        await websocket.close(code=1008, reason="same-origin browser connection required")
        return
    session_id = uuid.uuid4().hex
    sequence = 0
    recent_messages: deque[float] = deque()
    await websocket.send_json(
        {"type": "ready", "session_id": session_id, "mode": "synthetic-only"}
    )

    try:
        while True:
            try:
                incoming = await asyncio.wait_for(
                    websocket.receive(), timeout=IDLE_TIMEOUT_SECONDS
                )
                if incoming.get("type") == "websocket.disconnect":
                    return
                raw_message = incoming.get("text")
                if not isinstance(raw_message, str):
                    await websocket.send_json({"type": "error", "code": "invalid_message"})
                    await websocket.close(code=1003, reason="text messages only")
                    return
            except asyncio.TimeoutError:
                await websocket.send_json({"type": "idle_timeout", "session_id": session_id})
                await websocket.close(code=1000, reason="idle test session complete")
                return

            if len(raw_message) > MAX_MESSAGE_CHARS:
                await websocket.send_json({"type": "error", "code": "message_too_large"})
                await websocket.close(code=1009, reason="message too large")
                return

            now = time.monotonic()
            while recent_messages and now - recent_messages[0] >= RATE_WINDOW_SECONDS:
                recent_messages.popleft()
            if len(recent_messages) >= MAX_MESSAGES_PER_WINDOW:
                await websocket.send_json({"type": "error", "code": "rate_limited"})
                await websocket.close(code=1013, reason="synthetic POC rate limit")
                return

            try:
                payload: Any = json.loads(raw_message)
            except (json.JSONDecodeError, TypeError):
                payload = None

            if (
                not isinstance(payload, dict)
                or payload.get("type") != "ping"
                or not isinstance(payload.get("id"), str)
                or not 1 <= len(payload["id"]) <= 64
            ):
                await websocket.send_json({"type": "error", "code": "invalid_message"})
                await websocket.close(code=1003, reason="unsupported test message")
                return

            recent_messages.append(now)
            sequence += 1
            await websocket.send_json(
                {
                    "type": "pong",
                    "id": payload["id"],
                    "sequence": sequence,
                    "server_time_unix_ms": int(time.time() * 1000),
                    "session_id": session_id,
                }
            )
    except WebSocketDisconnect:
        return
