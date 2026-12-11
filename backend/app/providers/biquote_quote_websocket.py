"""Authenticated WebSocket endpoint for BIQUOTE indicative bid/ask quotes."""
from __future__ import annotations

import asyncio
import json
import logging
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.biquote_ticket_identity import BIQUOTE_QUOTE_TICKET_PURPOSE
from app.providers.biquote_quote_access import BiquoteQuoteAccessDenied, resolve_biquote_quote_access
from app.websocket_pair_demand import PairDemandUnavailable


def create_biquote_quote_router(
    *,
    gateway: Any,
    ticket_store: Any,
    server_control: Any,
    pair_demand_registry: Any,
    instrument_registry: Any,
    instrument_entitlements: Any,
    shared_guard: Any,
    allowed_origins: tuple[str, ...] | list[str],
    production: bool,
    active_connections: set[WebSocket] | None = None,
    lease_seconds: int = 45,
) -> APIRouter:
    """Create a quote-only socket route using canonical registry identities."""
    dependencies = (
        (gateway, "stream"),
        (ticket_store, "consume_websocket_ticket"),
        (server_control, "get_websocket_server_state"),
        (pair_demand_registry, "acquire"),
        (pair_demand_registry, "renew"),
        (pair_demand_registry, "release"),
        (instrument_registry, "get_instrument"),
        (instrument_registry, "list_provider_symbol_mappings"),
        (instrument_entitlements, "has_access"),
        (shared_guard, "acquire_websocket"),
        (shared_guard, "renew_websocket"),
        (shared_guard, "release_websocket"),
    )
    for instance, method in dependencies:
        if instance is None or not callable(getattr(instance, method, None)):
            raise TypeError(f"BIQUOTE WebSocket dependency must provide {method}()")
    if not isinstance(allowed_origins, (tuple, list)) or type(production) is not bool:
        raise TypeError("allowed_origins and production configuration are invalid")
    if type(lease_seconds) is not int or not 15 <= lease_seconds <= 120:
        raise ValueError("lease_seconds must be between 15 and 120")

    router = APIRouter()

    @router.websocket("/ws/biquote-quotes")
    async def biquote_quote_socket(websocket: WebSocket) -> None:
        origin = websocket.headers.get("origin")
        if origin and origin not in allowed_origins:
            await websocket.close(code=4403, reason="Origin not allowed")
            return
        try:
            state = await server_control.get_websocket_server_state()
            if production and state.get("scope") != "shared":
                raise RuntimeError("Server Master is not shared")
            if state.get("enabled") is not True:
                await websocket.close(code=1012, reason="WebSocket server is disabled")
                return
        except Exception:
            await websocket.close(code=1013, reason="WebSocket server control unavailable")
            return

        connection_id = uuid4().hex
        subject: str | None = None
        account_reserved = False
        pair_lease = None
        stream = None
        receive_task = None
        next_event_task = None
        await websocket.accept()
        if active_connections is not None:
            active_connections.add(websocket)
        try:
            try:
                auth = await asyncio.wait_for(websocket.receive_json(), timeout=5.0)
            except (asyncio.TimeoutError, ValueError, WebSocketDisconnect):
                await websocket.close(code=4401, reason="Quote authentication required")
                return
            if not isinstance(auth, dict) or auth.get("type") != "auth":
                await websocket.close(code=4401, reason="Quote authentication failed")
                return
            ticket = auth.get("ticket")
            if not isinstance(ticket, str) or not ticket:
                await websocket.close(code=4401, reason="Quote ticket is required")
                return
            try:
                identity, pair_identity, _ = await asyncio.to_thread(
                    resolve_biquote_quote_access,
                    instrument_registry,
                    auth.get("quoteIdentity"),
                )
            except (BiquoteQuoteAccessDenied, ValueError):
                await websocket.close(code=4403, reason="BIQUOTE quote identity is unavailable")
                return
            canonical_id = identity["canonicalInstrumentId"]
            try:
                subject = await ticket_store.consume_websocket_ticket(
                    ticket,
                    purpose=BIQUOTE_QUOTE_TICKET_PURPOSE,
                    origin=origin,
                    expected_quote_identity=identity,
                )
            except Exception:
                await websocket.close(code=1013, reason="Quote ticket protection unavailable")
                return
            if not isinstance(subject, str) or not subject:
                await websocket.close(code=4401, reason="Quote ticket is invalid or expired")
                return
            try:
                authorized = await asyncio.to_thread(
                    instrument_entitlements.has_access,
                    subject=subject,
                    canonical_instrument_id=canonical_id,
                )
            except Exception:
                authorized = False
            if not authorized:
                await websocket.close(code=4403, reason="Instrument access denied")
                return

            state = await server_control.get_websocket_server_state()
            if state.get("enabled") is not True or (
                production and state.get("scope") != "shared"
            ):
                await websocket.close(code=1012, reason="WebSocket server is disabled")
                return
            account_reserved = await shared_guard.acquire_websocket(connection_id, subject)
            if not account_reserved:
                await websocket.close(code=1013, reason="Account WebSocket capacity reached")
                return
            pair_lease = await pair_demand_registry.acquire(pair_identity)
            stream = gateway.stream(canonical_id).__aiter__()
            await websocket.send_json({
                "type": "market_data.quote.authenticated",
                "version": 1,
                "canonicalInstrumentId": canonical_id,
            })
            loop = asyncio.get_running_loop()
            ttl = float(lease_seconds)
            next_renewal = loop.time() + max(1.0, ttl / 3)
            next_auth_check = loop.time() + 60.0
            auth_deadline = loop.time() + 90.0
            next_server_check = loop.time() + 10.0
            receive_task = asyncio.create_task(websocket.receive_text())

            while True:
                if next_event_task is None:
                    next_event_task = asyncio.create_task(anext(stream))
                timeout = max(
                    0.0,
                    min(next_renewal, next_auth_check, next_server_check, auth_deadline) - loop.time(),
                )
                done, _ = await asyncio.wait(
                    {receive_task, next_event_task},
                    timeout=timeout,
                    return_when=asyncio.FIRST_COMPLETED,
                )
                now = loop.time()
                if receive_task in done:
                    try:
                        message = receive_task.result()
                    except WebSocketDisconnect:
                        break
                    if message == "ping":
                        await websocket.send_json({"type": "market_data.quote.pong", "version": 1})
                    else:
                        try:
                            control = json.loads(message)
                        except (TypeError, ValueError):
                            control = None
                        if (
                            not isinstance(control, dict)
                            or control.get("type") != "auth.renew"
                            or not isinstance(control.get("ticket"), str)
                        ):
                            await websocket.close(code=1008, reason="Unsupported quote socket message")
                            break
                        renewed_subject = await ticket_store.consume_websocket_ticket(
                            control["ticket"],
                            purpose=BIQUOTE_QUOTE_TICKET_PURPOSE,
                            origin=origin,
                            expected_quote_identity=identity,
                        )
                        if renewed_subject != subject:
                            await websocket.close(code=4401, reason="Quote authentication renewal rejected")
                            break
                        authorized = await asyncio.to_thread(
                            instrument_entitlements.has_access,
                            subject=subject,
                            canonical_instrument_id=canonical_id,
                        )
                        if not authorized:
                            await websocket.close(code=4403, reason="Instrument access revoked")
                            break
                        auth_deadline = loop.time() + 90.0
                        await websocket.send_json({
                            "type": "market_data.quote.auth.renewed",
                            "version": 1,
                        })
                    receive_task = asyncio.create_task(websocket.receive_text())
                if next_event_task in done:
                    try:
                        event = next_event_task.result()
                    except StopAsyncIteration:
                        break
                    await websocket.send_json(event)
                    next_event_task = None
                if now >= next_renewal:
                    if not await shared_guard.renew_websocket(connection_id, subject):
                        await websocket.close(code=1013, reason="WebSocket capacity lease expired")
                        break
                    if not await pair_demand_registry.renew(pair_lease):
                        await websocket.close(code=1013, reason="Quote demand lease expired")
                        break
                    next_renewal = loop.time() + max(1.0, ttl / 3)
                if now >= auth_deadline:
                    await websocket.close(code=4401, reason="Quote authentication renewal timed out")
                    break
                if now >= next_auth_check:
                    authorized = await asyncio.to_thread(
                        instrument_entitlements.has_access,
                        subject=subject,
                        canonical_instrument_id=canonical_id,
                    )
                    if not authorized:
                        await websocket.close(code=4403, reason="Instrument access revoked")
                        break
                    next_auth_check = loop.time() + 60.0
                if now >= next_server_check:
                    state = await server_control.get_websocket_server_state()
                    if state.get("enabled") is not True or (
                        production and state.get("scope") != "shared"
                    ):
                        await websocket.close(code=1012, reason="WebSocket server is disabled")
                        break
                    next_server_check = loop.time() + 10.0
        except WebSocketDisconnect:
            pass
        except PairDemandUnavailable:
            await websocket.close(code=1013, reason="Quote demand protection unavailable")
        except Exception as exc:
            logging.getLogger("dezzta.biquote.websocket").warning(
                "BIQUOTE quote socket closed after %s.", type(exc).__name__
            )
            try:
                await websocket.close(code=1013, reason="Quote stream unavailable")
            except Exception:
                pass
        finally:
            if active_connections is not None:
                active_connections.discard(websocket)
            for task in (receive_task, next_event_task):
                if task is not None and not task.done():
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
            if stream is not None:
                try:
                    await stream.aclose()
                except Exception:
                    pass
            if pair_lease is not None:
                try:
                    await pair_demand_registry.release(pair_lease)
                except Exception:
                    logging.getLogger("dezzta.biquote.websocket").warning(
                        "Quote demand release unconfirmed; Redis TTL is the fallback."
                    )
            if account_reserved and subject is not None:
                try:
                    await shared_guard.release_websocket(connection_id, subject)
                except Exception:
                    logging.getLogger("dezzta.biquote.websocket").warning(
                        "Quote connection capacity release unconfirmed."
                    )

    return router


__all__ = ("create_biquote_quote_router",)
