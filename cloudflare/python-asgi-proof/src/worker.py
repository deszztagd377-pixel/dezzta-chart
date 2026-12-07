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


@app.websocket("/{path:path}")
async def reject_unknown_websocket(websocket: WebSocket) -> None:
    # Keep this catch-all last so it cannot shadow explicit WebSocket routes.
    # Closing before accept must deny the handshake with HTTP 403 per ASGI.
    await websocket.close()


Default = asgi.entrypoint(app)
