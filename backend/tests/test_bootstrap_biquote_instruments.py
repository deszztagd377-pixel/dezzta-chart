from __future__ import annotations

import pytest
from uuid import UUID, uuid4

from app.entitlements import SQLiteInstrumentEntitlementStore
from app.instrument_identity import CanonicalInstrument
from app.instrument_registry import ProviderSymbolMapping
from app.instrument_registry import SQLiteInstrumentRegistry
from scripts.bootstrap_biquote_instruments import bootstrap_instruments


def _catalog():
    return [
        {
            "name": "EURUSD",
            "description": "Euro vs US Dollar",
            "type": "Forex",
            "exchange": "Forex",
        },
        {
            "name": "XAUUSD",
            "description": "Gold vs US Dollar",
            "type": "Commodity",
            "exchange": "Forex",
        },
        {
            "name": "EURUSDx",
            "description": "Non-canonical test symbol",
            "type": "Forex",
            "exchange": "Forex",
        },
    ]


def test_bootstrap_registers_real_catalog_identity_mapping_and_entitlement(tmp_path):
    database = str(tmp_path / "registry.sqlite3")

    result = bootstrap_instruments(
        database_path=database,
        subject="verified-firebase-uid",
        symbols=("EURUSD",),
        catalog_fetcher=_catalog,
        now_ns=100,
    )

    assert result == [{
        "symbol": "EURUSD",
        "canonicalInstrumentId": result[0]["canonicalInstrumentId"],
        "instrumentCreated": True,
        "mappingCreated": True,
        "entitlementStatus": "active",
    }]

    registry = SQLiteInstrumentRegistry(database)
    instruments = registry.list_instruments(
        asset_class="fx",
        venue="FX",
        symbol="EURUSD",
        active_only=True,
    )
    assert len(instruments) == 1
    instrument = instruments[0]
    assert str(UUID(result[0]["canonicalInstrumentId"])) == instrument.canonical_id
    assert instrument.instrument_type == "fx_pair"
    assert instrument.base_currency == "EUR"
    assert instrument.quote_currency == "USD"
    assert instrument.name == "Euro vs US Dollar"

    mapping = registry.resolve_provider_symbol_mapping(
        provider="biquote",
        dataset="INDICATIVE",
        raw_symbol="EURUSD",
        timestamp_ns=100,
    )
    assert mapping is not None
    assert mapping.canonical_id == instrument.canonical_id

    entitlements = SQLiteInstrumentEntitlementStore(database)
    assert entitlements.has_access(
        subject="verified-firebase-uid",
        canonical_instrument_id=instrument.canonical_id,
    )


def test_bootstrap_is_idempotent_and_preserves_canonical_id(tmp_path):
    database = str(tmp_path / "registry.sqlite3")
    first = bootstrap_instruments(
        database_path=database,
        subject="verified-firebase-uid",
        symbols=("EURUSD",),
        catalog_fetcher=_catalog,
        now_ns=100,
    )
    second = bootstrap_instruments(
        database_path=database,
        subject="verified-firebase-uid",
        symbols=("EURUSD",),
        catalog_fetcher=_catalog,
        now_ns=101,
    )

    assert first[0]["instrumentCreated"] is True
    assert first[0]["mappingCreated"] is True
    assert second[0]["instrumentCreated"] is False
    assert second[0]["mappingCreated"] is False
    assert second[0]["canonicalInstrumentId"] == first[0]["canonicalInstrumentId"]


def test_bootstrap_rejects_symbols_missing_from_provider_forex_catalog(tmp_path):
    with pytest.raises(RuntimeError, match="absent from BIQUOTE"):
        bootstrap_instruments(
            database_path=str(tmp_path / "registry.sqlite3"),
            subject="verified-firebase-uid",
            symbols=("XAUUSD",),
            catalog_fetcher=_catalog,
            now_ns=100,
        )


def test_bootstrap_requires_an_explicit_verified_subject_before_fetching(tmp_path):
    def should_not_fetch():
        raise AssertionError("catalog must not be fetched without a subject")

    with pytest.raises(ValueError, match="Firebase UID"):
        bootstrap_instruments(
            database_path=str(tmp_path / "registry.sqlite3"),
            subject=" ",
            symbols=("EURUSD",),
            catalog_fetcher=should_not_fetch,
            now_ns=100,
        )



def test_bootstrap_rolls_back_new_identity_when_symbol_mapping_conflicts(tmp_path):
    database = str(tmp_path / "registry.sqlite3")
    bootstrap_instruments(
        database_path=database,
        subject="verified-firebase-uid",
        symbols=("EURUSD",),
        catalog_fetcher=_catalog,
        now_ns=100,
    )

    registry = SQLiteInstrumentRegistry(database)
    eurusd = registry.list_instruments(
        asset_class="fx",
        venue="FX",
        symbol="EURUSD",
        active_only=True,
    )[0]
    registry.add_provider_symbol_mapping(
        ProviderSymbolMapping(
            provider="biquote",
            dataset="INDICATIVE",
            raw_symbol="GBPUSD",
            valid_from_ns=200,
            valid_to_ns=None,
            canonical_id=eurusd.canonical_id,
        )
    )

    catalog = _catalog() + [{
        "name": "GBPUSD",
        "description": "Pound vs US Dollar",
        "type": "Forex",
        "exchange": "Forex",
    }]
    with pytest.raises(RuntimeError, match="overlaps an existing validity window"):
        bootstrap_instruments(
            database_path=database,
            subject="verified-firebase-uid",
            symbols=("GBPUSD",),
            catalog_fetcher=lambda: catalog,
            now_ns=100,
        )

    assert registry.list_instruments(
        asset_class="fx",
        venue="FX",
        symbol="GBPUSD",
        active_only=False,
    ) == []



def test_bootstrap_rejects_inactive_canonical_identity_without_granting_access(tmp_path):
    database = str(tmp_path / "registry.sqlite3")
    inactive = CanonicalInstrument(
        canonical_id=str(uuid4()),
        asset_class="fx",
        instrument_type="fx_pair",
        symbol="EURUSD",
        venue="FX",
        name="Euro vs US Dollar",
        base_currency="EUR",
        quote_currency="USD",
        is_active=False,
    )
    registry = SQLiteInstrumentRegistry(database)
    registry.register_instrument(inactive)

    with pytest.raises(RuntimeError, match="identity.*inactive"):
        bootstrap_instruments(
            database_path=database,
            subject="verified-firebase-uid",
            symbols=("EURUSD",),
            catalog_fetcher=_catalog,
            now_ns=100,
        )

    entitlements = SQLiteInstrumentEntitlementStore(database)
    assert not entitlements.has_access(
        subject="verified-firebase-uid",
        canonical_instrument_id=inactive.canonical_id,
    )
    assert registry.resolve_provider_symbol_mapping(
        provider="biquote",
        dataset="INDICATIVE",
        raw_symbol="EURUSD",
        timestamp_ns=100,
    ) is None
