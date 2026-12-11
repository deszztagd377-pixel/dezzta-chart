import asyncio
import threading
from dataclasses import dataclass

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.providers.biquote_quote_websocket import create_biquote_quote_router


CANONICAL_ID = "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11"
IDENTITY = {
    "provider": "biquote",
    "dataset": "INDICATIVE",
    "venue": "fx",
    "canonicalInstrumentId": CANONICAL_ID,
}


@dataclass
class Instrument:
    is_active: bool = True
    asset_class: str = "fx"
    instrument_type: str = "fx_pair"
    venue: str = "FX"


@dataclass
class Mapping:
    provider: str = "biquote"
    dataset: str = "INDICATIVE"
    raw_symbol: str = "EURUSD"
    valid_from_ns: int = 1
    valid_to_ns: int | None = None


class Registry:
    def get_instrument(self, canonical_id):
        assert canonical_id == CANONICAL_ID
        return Instrument()

    def list_provider_symbol_mappings(self, canonical_id):
        return [Mapping()]


class TicketStore:
    async def consume_websocket_ticket(self, ticket, **kwargs):
        assert ticket == "single-use-ticket"
        assert kwargs["expected_quote_identity"] == IDENTITY
        return "firebase-account"


class ServerControl:
    async def get_websocket_server_state(self):
        return {"enabled": True, "scope": "shared"}


class Entitlements:
    def has_access(self, *, subject, canonical_instrument_id):
        return subject == "firebase-account" and canonical_instrument_id == CANONICAL_ID


class PairRegistry:
    def __init__(self):
        self.acquired = []
        self.released = []
        self.released_event = threading.Event()

    async def acquire(self, identity):
        self.acquired.append(identity)
        return "pair-lease"

    async def renew(self, lease):
        return lease == "pair-lease"

    async def release(self, lease):
        self.released.append(lease)
        self.released_event.set()
        return True


class SharedGuard:
    def __init__(self):
        self.acquired = []
        self.released = []
        self.released_event = threading.Event()

    async def acquire_websocket(self, connection_id, subject):
        self.acquired.append((connection_id, subject))
        return True

    async def renew_websocket(self, connection_id, subject):
        return True

    async def release_websocket(self, connection_id, subject):
        self.released.append((connection_id, subject))
        self.released_event.set()


class Gateway:
    async def stream(self, canonical_id):
        assert canonical_id == CANONICAL_ID
        yield {
            "type": "market_data.quote.tick",
            "version": 1,
            "provider": "biquote",
            "dataset": "INDICATIVE",
            "venue": "fx",
            "canonicalInstrumentId": CANONICAL_ID,
            "quoteType": "indicative",
            "bid": "1.08000",
            "ask": "1.08010",
            "mid": "1.08005",
            "providerTimestampSeconds": 1_800_000_000,
            "receivedAtNs": "1800000000000000000",
            "deliveryMode": "live",
        }
        await asyncio.sleep(10)


def test_authenticated_quote_socket_delivers_real_quote_contract_and_releases_leases():
    pair_registry = PairRegistry()
    shared_guard = SharedGuard()
    app = FastAPI()
    app.include_router(create_biquote_quote_router(
        gateway=Gateway(),
        ticket_store=TicketStore(),
        server_control=ServerControl(),
        pair_demand_registry=pair_registry,
        instrument_registry=Registry(),
        instrument_entitlements=Entitlements(),
        shared_guard=shared_guard,
        allowed_origins=("https://chart.example",),
        production=True,
        # Keep lease renewal outside this contract/teardown test; dedicated tests cover renewal.
        lease_seconds=60,
    ))

    with TestClient(app) as client:
        with client.websocket_connect(
            "/ws/biquote-quotes",
            headers={"origin": "https://chart.example"},
        ) as socket:
            socket.send_json({
                "type": "auth",
                "ticket": "single-use-ticket",
                "quoteIdentity": IDENTITY,
            })
            authenticated = socket.receive_json()
            assert authenticated["type"] == "market_data.quote.authenticated"
            event = socket.receive_json()
            assert event["type"] == "market_data.quote.tick"
            assert event["quoteType"] == "indicative"
            assert event["bid"] == "1.08000"
            assert event["ask"] == "1.08010"
            assert event["deliveryMode"] == "live"
            assert "volume" not in event

            # Close explicitly and wait for both release paths before the
            # TestClient lifespan shuts down its AnyIO portal. Otherwise
            # teardown can cancel the ASGI task while its finally block is
            # still releasing leases, producing a teardown-only CancelledError.
            socket.close()
            assert pair_registry.released_event.wait(timeout=2), "pair lease cleanup did not finish"
            assert shared_guard.released_event.wait(timeout=2), "shared connection lease cleanup did not finish"

    assert len(pair_registry.acquired) == 1
    assert pair_registry.released == ["pair-lease"]
    assert len(shared_guard.acquired) == 1
    assert len(shared_guard.released) == 1
