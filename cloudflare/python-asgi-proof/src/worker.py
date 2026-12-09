"""Isolated local-only ASGI/WebSocket proof. Never import production services here."""

from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from workers import Response, WorkerEntrypoint, asgi


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # This state must reach each WebSocket ASGI scope after startup.
    yield {"proof_lifespan_started": True}


app = FastAPI(
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)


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


@app.websocket("/ws/lifespan")
async def websocket_lifespan(websocket: WebSocket) -> None:
    await websocket.accept()
    await websocket.send_json(
        {
            "startup_state_visible": websocket.scope.get("state", {}).get(
                "proof_lifespan_started"
            )
            is True
        }
    )
    await websocket.close(code=1000, reason="lifespan-verified")


class Default(WorkerEntrypoint):
    async def fetch(self, request):
        if (request.headers.get("upgrade") or "").lower() == "websocket":
            # Check the route before creating a WebSocketPair; unknown routes
            # must be rejected with HTTP 403 before the handshake.
            path = urlsplit(request.url).path
            if path not in {"/ws/echo", "/ws/close", "/ws/lifespan"}:
                return Response("Forbidden", status=403)

            # workers.asgi.websocket() dispatches the WebSocket scope directly
            # and does not run ASGI lifespan. Drive startup explicitly, pass its
            # state into the WebSocket scope, and shut it down when the ASGI
            # WebSocket application finishes (including disconnects).
            shutdown, state = await asgi.start_application(app)
            shutdown_started = False

            async def shutdown_once() -> None:
                nonlocal shutdown_started
                if not shutdown_started:
                    shutdown_started = True
                    await shutdown()

            async def lifespan_managed_app(scope, receive, send):
                scope["state"] = dict(state)
                try:
                    await app(scope, receive, send)
                finally:
                    await shutdown_once()

            try:
                return await asgi.process_websocket(
                    lifespan_managed_app, request, self.env
                )
            except Exception:
                await shutdown_once()
                raise

        return await asgi.fetch(app, request, self.env, self.ctx)
