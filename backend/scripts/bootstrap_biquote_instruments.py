"""Bootstrap real BIQUOTE FX symbols into the private canonical registry.

This is an operator-only provisioning command. It fetches BIQUOTE's public
Forex catalogue, persists canonical identities and INDICATIVE symbol mappings,
and grants access only to the explicitly supplied Firebase UID. It never
starts the provider stream, places trades, or exposes an entitlement API.

Example:
    python scripts/bootstrap_biquote_instruments.py --subject FIREBASE_UID --symbols EURUSD
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from typing import Callable
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
from uuid import uuid4

from app.entitlements import SQLiteInstrumentEntitlementStore
from app.instrument_identity import CanonicalInstrument
from app.instrument_registry import (
    InstrumentMappingConflict,
    SQLiteInstrumentRegistry,
    ProviderSymbolMapping,
)

CATALOG_URL = "https://biquote.io/api/symbols"
MAX_CATALOG_BYTES = 2 * 1024 * 1024
SYMBOL_PATTERN = re.compile(r"^[A-Z]{6}$")


def fetch_biquote_forex_catalog() -> list[dict[str, object]]:
    """Fetch the provider's recent Forex catalogue over HTTPS."""
    url = CATALOG_URL + "?" + urlencode({
        "type": "Forex",
        "quotedWithinDays": "7",
    })
    request = Request(
        url,
        headers={
            "Accept": "application/json",
            "User-Agent": "DEZZTA-CHART-BIQUOTE-CATALOG/1.0",
        },
        method="GET",
    )
    with urlopen(request, timeout=15) as response:
        final = urlsplit(response.geturl())
        if final.scheme != "https" or final.hostname != "biquote.io":
            raise RuntimeError("BIQUOTE catalogue redirected outside its HTTPS origin.")
        raw = response.read(MAX_CATALOG_BYTES + 1)
    if len(raw) > MAX_CATALOG_BYTES:
        raise RuntimeError("BIQUOTE catalogue response exceeded the 2 MiB limit.")
    try:
        payload = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise RuntimeError("BIQUOTE catalogue response was not valid JSON.") from exc
    rows = payload.get("items") if isinstance(payload, dict) else payload
    if not isinstance(rows, list):
        raise RuntimeError("BIQUOTE catalogue response did not contain an instrument list.")
    return [row for row in rows if isinstance(row, dict)]


def _selected_forex_rows(
    rows: list[dict[str, object]],
    requested_symbols: tuple[str, ...],
) -> dict[str, str]:
    available: dict[str, str] = {}
    for row in rows:
        raw_symbol = row.get("name", row.get("symbol"))
        kind = row.get("type")
        if (
            isinstance(raw_symbol, str)
            and isinstance(kind, str)
            and kind.strip().casefold() == "forex"
        ):
            symbol = raw_symbol.strip().upper()
            if SYMBOL_PATTERN.fullmatch(symbol):
                description = row.get("description")
                available[symbol] = (
                    description.strip()
                    if isinstance(description, str) and description.strip()
                    else symbol
                )
    missing = sorted(set(requested_symbols) - set(available))
    if missing:
        raise RuntimeError(
            "Requested Forex symbols are absent from BIQUOTE's recent catalogue: "
            + ", ".join(missing)
        )
    return {symbol: available[symbol] for symbol in requested_symbols}


def bootstrap_instruments(
    *,
    database_path: str,
    subject: str,
    symbols: tuple[str, ...],
    catalog_fetcher: Callable[[], list[dict[str, object]]] = fetch_biquote_forex_catalog,
    now_ns: int | None = None,
) -> list[dict[str, object]]:
    """Idempotently register symbols and grant one verified Firebase subject."""
    normalized_subject = subject.strip() if isinstance(subject, str) else ""
    if not normalized_subject or len(normalized_subject) > 256:
        raise ValueError("A verified Firebase UID is required.")
    if not symbols:
        raise ValueError("At least one Forex symbol must be selected.")
    normalized_symbols = tuple(dict.fromkeys(symbol.strip().upper() for symbol in symbols))
    if any(not SYMBOL_PATTERN.fullmatch(symbol) for symbol in normalized_symbols):
        raise ValueError("Only six-letter Forex pairs are supported by this bootstrap.")
    timestamp = time.time_ns() if now_ns is None else now_ns
    if type(timestamp) is not int or timestamp <= 0:
        raise ValueError("now_ns must be a positive integer.")

    descriptions = _selected_forex_rows(catalog_fetcher(), normalized_symbols)
    registry = SQLiteInstrumentRegistry(database_path)
    entitlements = SQLiteInstrumentEntitlementStore(database_path)
    results: list[dict[str, object]] = []

    for symbol in normalized_symbols:
        base_currency, quote_currency = symbol[:3], symbol[3:]
        matches = registry.list_instruments(
            asset_class="fx",
            venue="FX",
            symbol=symbol,
            active_only=False,
            limit=10,
        )
        if len(matches) > 1:
            raise RuntimeError(f"Canonical registry contains duplicate identities for {symbol}.")
        if matches:
            instrument = matches[0]
            # Canonical identities are immutable. Never grant an entitlement
            # to an inactive identity that the active catalogue will hide.
            if not instrument.is_active:
                raise RuntimeError(
                    f"Existing canonical identity for {symbol} is inactive; "
                    "operator review is required and automatic reactivation is forbidden."
                )
            if (
                instrument.instrument_type != "fx_pair"
                or instrument.base_currency != base_currency
                or instrument.quote_currency != quote_currency
            ):
                raise RuntimeError(
                    f"Existing canonical identity for {symbol} has conflicting currency metadata."
                )
            instrument_created = False
        else:
            instrument = CanonicalInstrument(
                canonical_id=str(uuid4()),
                asset_class="fx",
                instrument_type="fx_pair",
                symbol=symbol,
                venue="FX",
                name=descriptions[symbol],
                base_currency=base_currency,
                quote_currency=quote_currency,
                is_active=True,
            )
            instrument_created = False

        existing_mapping = registry.resolve_provider_symbol_mapping(
            provider="biquote",
            dataset="INDICATIVE",
            raw_symbol=symbol,
            timestamp_ns=timestamp,
        )
        if existing_mapping is not None:
            if existing_mapping.canonical_id != instrument.canonical_id:
                raise InstrumentMappingConflict(
                    f"BIQUOTE symbol {symbol} is already mapped to another canonical identity."
                )
            mapping_created = False
        else:
            instrument_created, mapping_created = registry.register_instrument_with_symbol_mapping(
                instrument,
                ProviderSymbolMapping(
                    provider="biquote",
                    dataset="INDICATIVE",
                    raw_symbol=symbol,
                    valid_from_ns=timestamp,
                    valid_to_ns=None,
                    canonical_id=instrument.canonical_id,
                ),
            )

        entitlement = entitlements.grant(
            subject=normalized_subject,
            canonical_instrument_id=instrument.canonical_id,
        )
        results.append({
            "symbol": symbol,
            "canonicalInstrumentId": instrument.canonical_id,
            "instrumentCreated": instrument_created,
            "mappingCreated": mapping_created,
            "entitlementStatus": entitlement.status,
        })
    return results


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--subject",
        required=True,
        help="Firebase UID of the account receiving instrument access.",
    )
    parser.add_argument(
        "--symbols",
        default="EURUSD",
        help="Comma-separated six-letter Forex pairs (default: EURUSD).",
    )
    parser.add_argument(
        "--database",
        default=os.getenv("INSTRUMENT_REGISTRY_DB_PATH", "./data/instrument_registry.sqlite3"),
        help="Persistent SQLite registry path.",
    )
    args = parser.parse_args()
    symbols = tuple(item.strip() for item in args.symbols.split(",") if item.strip())
    try:
        results = bootstrap_instruments(
            database_path=args.database,
            subject=args.subject,
            symbols=symbols,
        )
    except Exception as exc:
        print(f"BIQUOTE catalogue bootstrap failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2
    print(json.dumps({"provider": "biquote", "dataset": "INDICATIVE", "instruments": results}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
