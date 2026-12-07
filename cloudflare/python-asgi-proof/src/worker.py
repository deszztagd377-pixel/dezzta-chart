"""Isolated local-only ASGI/WebSocket proof. Never import production services here."""

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from workers import asgi

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/health", include_in_schema=False)
async def health() -> dict[str, str]:
    return {"status": "ok", "scope": "isolated-proof"}


@app.websocket("/ws/echo")
async def websocket_echo(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                return
            if message.get("text") is not None:
                await websocket.send_text(message["text"])
            elif message.get("bytes") is not None:
                await websocket.send_bytes(message["bytes"])
    except WebSocketDisconnect:
        return


@app.websocket("/ws/close")
async def websocket_close(websocket: WebSocket) -> None:
    await websocket.accept()
    await websocket.close(code=1000, reason="proof-complete")


async def guarded_app(scope, receive, send) -> None:
    # Enforce the WebSocket route allowlist before FastAPI routing. A close
    # before accept is an ASGI handshake denial (HTTP 403), not a clean
    # post-upgrade WebSocket close.
    if scope["type"] == "websocket" and scope.get("path") not in {"/ws/echo", "/ws/close"}:
        await send({"type": "websocket.close", "code": 1008})
        return
    await app(scope, receive, send)


Default = asgi.entrypoint(guarded_app)
