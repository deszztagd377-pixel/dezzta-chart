from dataclasses import dataclass

import pytest

from app.providers.biquote_quote_access import (
    BiquoteQuoteAccessDenied,
    resolve_biquote_quote_access,
)


@dataclass
class Instrument:
    is_active: bool = True
    asset_class: str = "fx"
    instrument_type: str = "fx_pair"
    venue: str = "FX"
    canonical_id: str = "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11"
    symbol: str = "EURUSD"
    name: str = "Euro / US Dollar"
    base_currency: str = "EUR"
    quote_currency: str = "USD"


@dataclass
class Mapping:
    provider: str = "biquote"
    dataset: str = "INDICATIVE"
    raw_symbol: str = "EURUSD"
    valid_from_ns: int = 1
    valid_to_ns: int | None = None


class Registry:
    def __init__(self, instrument=None, mappings=None):
        self.instrument = instrument or Instrument()
        self.mappings = [Mapping()] if mappings is None else mappings

    def get_instrument(self, canonical_id):
        return self.instrument

    def list_provider_symbol_mappings(self, canonical_id):
        return self.mappings

    def list_instruments(self, **kwargs):
        return [self.instrument]


IDENTITY = {
    "provider": "biquote",
    "dataset": "INDICATIVE",
    "venue": "fx",
    "canonicalInstrumentId": "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11",
}


def test_resolves_provider_symbol_only_from_active_canonical_mapping():
    identity, pair, symbol = resolve_biquote_quote_access(
        Registry(), IDENTITY, now_ns=10
    )
    assert identity == IDENTITY
    assert pair.provider == "biquote"
    assert pair.venue == "fx"
    assert pair.dataset == "INDICATIVE"
    assert symbol == "EURUSD"


@pytest.mark.parametrize(
    "instrument",
    [
        Instrument(is_active=False),
        Instrument(asset_class="crypto", instrument_type="spot"),
        Instrument(venue="CME"),
    ],
)
def test_rejects_inactive_non_fx_or_wrong_venue_instrument(instrument):
    with pytest.raises(BiquoteQuoteAccessDenied):
        resolve_biquote_quote_access(Registry(instrument=instrument), IDENTITY, now_ns=10)


def test_rejects_missing_expired_or_ambiguous_mapping():
    with pytest.raises(BiquoteQuoteAccessDenied):
        resolve_biquote_quote_access(Registry(mappings=[]), IDENTITY, now_ns=10)
    expired = Mapping(valid_from_ns=1, valid_to_ns=10)
    with pytest.raises(BiquoteQuoteAccessDenied):
        resolve_biquote_quote_access(Registry(mappings=[expired]), IDENTITY, now_ns=10)
    with pytest.raises(BiquoteQuoteAccessDenied):
        resolve_biquote_quote_access(
            Registry(mappings=[Mapping(), Mapping(raw_symbol="GBPUSD")]),
            IDENTITY,
            now_ns=10,
        )


def test_rejects_invalid_provider_symbol():
    with pytest.raises(BiquoteQuoteAccessDenied):
        resolve_biquote_quote_access(
            Registry(mappings=[Mapping(raw_symbol="EUR/USD")]),
            IDENTITY,
            now_ns=10,
        )


def test_instrument_catalog_filters_entitlements_and_never_exposes_provider_symbol():
    from app.providers.biquote_quote_access import list_authorized_biquote_instruments

    class Entitlements:
        def has_access(self, *, subject, canonical_instrument_id):
            return subject == "account-a"

    items = list_authorized_biquote_instruments(
        Registry(), Entitlements(), subject="account-a", now_ns=10
    )
    assert len(items) == 1
    assert items[0]["canonicalInstrumentId"] == "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11"
    assert items[0]["symbol"] == "EURUSD"
    assert "rawSymbol" not in items[0]
    assert "providerSymbol" not in items[0]
