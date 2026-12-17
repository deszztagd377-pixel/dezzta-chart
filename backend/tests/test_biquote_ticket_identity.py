import pytest

from app.biquote_ticket_identity import (
    BIQUOTE_QUOTE_TICKET_PURPOSE,
    normalize_biquote_quote_ticket_identity,
)
from app.websocket_tickets import InMemoryWebSocketTicketStore


IDENTITY = {
    "provider": "biquote",
    "dataset": "INDICATIVE",
    "venue": "fx",
    "canonicalInstrumentId": "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11",
}


def test_quote_ticket_identity_is_canonical_and_provider_specific():
    assert normalize_biquote_quote_ticket_identity(IDENTITY) == IDENTITY
    with pytest.raises(ValueError):
        normalize_biquote_quote_ticket_identity({**IDENTITY, "provider": "databento"})
    with pytest.raises(ValueError):
        normalize_biquote_quote_ticket_identity({**IDENTITY, "dataset": "OHLCV"})
    with pytest.raises(ValueError):
        normalize_biquote_quote_ticket_identity({**IDENTITY, "canonicalInstrumentId": "not-a-uuid"})


@pytest.mark.asyncio
async def test_quote_ticket_is_subject_origin_purpose_and_identity_bound():
    store = InMemoryWebSocketTicketStore()
    ticket = await store.issue_websocket_ticket(
        "firebase-subject",
        origin="https://chart.example",
        purpose=BIQUOTE_QUOTE_TICKET_PURPOSE,
        quote_identity=IDENTITY,
    )

    assert await store.consume_websocket_ticket(
        ticket,
        purpose=BIQUOTE_QUOTE_TICKET_PURPOSE,
        origin="https://chart.example",
        expected_quote_identity=IDENTITY,
    ) == "firebase-subject"


@pytest.mark.asyncio
async def test_quote_ticket_rejects_identity_or_purpose_mismatch_and_is_single_use():
    store = InMemoryWebSocketTicketStore()
    ticket = await store.issue_websocket_ticket(
        "firebase-subject",
        origin="https://chart.example",
        purpose=BIQUOTE_QUOTE_TICKET_PURPOSE,
        quote_identity=IDENTITY,
    )

    assert await store.consume_websocket_ticket(
        ticket,
        purpose=BIQUOTE_QUOTE_TICKET_PURPOSE,
        origin="https://chart.example",
        expected_quote_identity={**IDENTITY, "venue": "metals"},
    ) is None
    assert await store.consume_websocket_ticket(
        ticket,
        purpose=BIQUOTE_QUOTE_TICKET_PURPOSE,
        origin="https://chart.example",
        expected_quote_identity=IDENTITY,
    ) is None


@pytest.mark.asyncio
async def test_quote_ticket_cannot_be_issued_with_ohlcv_identity():
    store = InMemoryWebSocketTicketStore()
    with pytest.raises(ValueError, match="quote identity"):
        await store.issue_websocket_ticket(
            "firebase-subject",
            purpose=BIQUOTE_QUOTE_TICKET_PURPOSE,
        )
