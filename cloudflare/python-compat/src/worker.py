from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from workers import asgi

MAX_MESSAGE_BYTES = 1024

app = FastAPI(
    title="DEZZTA Python Worker Compatibility Proof",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)


@app.get("/health")
async def health() -> dict[str, str]:
    return {
        "status": "ok",
        "mode": "synthetic_only",
        "runtime": "cloudflare_python_workers",
    }


@app.websocket("/ws/proof")
async def websocket_proof(websocket: WebSocket) -> None:
    await websocket.accept()
    await websocket.send_json(
        {
            "type": "ready",
            "mode": "synthetic_only",
            "protocolVersion": 1,
        }
    )
    try:
        while True:
            message = await websocket.receive_text()
            if len(message.encode("utf-8")) > MAX_MESSAGE_BYTES:
                await websocket.close(code=1009, reason="message too large")
                return
            await websocket.send_json({"type": "echo", "payload": message})
    except WebSocketDisconnect:
        return


Default = asgi.entrypoint(app)
