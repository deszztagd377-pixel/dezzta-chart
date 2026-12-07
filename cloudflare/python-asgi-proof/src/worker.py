"""Isolated local-only ASGI/WebSocket proof. Never import production services here."""

from urllib.parse import urlsplit

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from workers import Response, WorkerEntrypoint, asgi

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


class Default(WorkerEntrypoint):
    async def fetch(self, request):
        if (request.headers.get("upgrade") or "").lower() == "websocket":
            # workers-runtime-sdk's ASGI WebSocket adapter accepts its
            # WebSocketPair before dispatching the ASGI scope. Therefore the
            # route allowlist must run at the Worker fetch boundary, before
            # calling asgi.websocket(), or an unknown route cannot return 403.
            path = urlsplit(request.url).path
            if path not in {"/ws/echo", "/ws/close"}:
                return Response.new("Forbidden", status=403)
            return await asgi.websocket(app, request, self.env)
        return await asgi.fetch(app, request, self.env, self.ctx)
