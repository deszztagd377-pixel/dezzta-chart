from __future__ import annotations

import pytest

from app.ohlcv_ticket_identity import normalize_ohlcv_ticket_identity


VALID_IDENTITY = {
    "provider": "databento",
    "dataset": "GLBX.MDP3",
    "publisherId": 1,
    "instrumentId": 123,
    "seriesType": "contract",
    "rawSymbol": "ESZ6",
    "timeframe": "1s",
    "bucketPolicy": "UTC_FIXED_V1",
    "calendarId": "",
    "calendarVersion": "",
    "canonicalInstrumentId": "11111111-1111-4111-8111-111111111111",
}


@pytest.mark.parametrize(
    "canonical_id",
    [
        "",
        "x" * 36,
        "11111111-1111-0111-8111-111111111111",
        "11111111-1111-4111-0111-111111111111",
        "11111111-1111-4111-8111-11111111111",
        "11111111111141118111111111111111",
    ],
)
def test_ticket_identity_rejects_noncanonical_instrument_uuid(canonical_id: str) -> None:
    payload = {**VALID_IDENTITY, "canonicalInstrumentId": canonical_id}
    with pytest.raises(ValueError, match="canonical instrument identifier"):
        normalize_ohlcv_ticket_identity(payload)


def test_ticket_identity_normalizes_uuid_case_without_changing_other_fields() -> None:
    payload = {**VALID_IDENTITY, "canonicalInstrumentId": VALID_IDENTITY["canonicalInstrumentId"].upper()}
    normalized = normalize_ohlcv_ticket_identity(payload)
    assert normalized["canonicalInstrumentId"] == VALID_IDENTITY["canonicalInstrumentId"]
    assert normalized["rawSymbol"] == "ESZ6"
    assert normalized["instrumentId"] == 123


def test_ticket_identity_rejects_boolean_provider_ids() -> None:
    payload = {**VALID_IDENTITY, "instrumentId": True}
    with pytest.raises(ValueError, match="instrument"):
        normalize_ohlcv_ticket_identity(payload)
