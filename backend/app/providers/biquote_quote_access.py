"""Authorization and registry resolution for BIQUOTE indicative quotes."""
from __future__ import annotations

import re
import time
from typing import Any

from app.biquote_ticket_identity import normalize_biquote_quote_ticket_identity
from app.websocket_pair_demand import PairDemandIdentity

_SYMBOL = re.compile(r"^[A-Z0-9][A-Z0-9._-]{0,31}$")


class BiquoteQuoteAccessDenied(ValueError):
    """The canonical instrument has no unique active BIQUOTE quote mapping."""


def resolve_biquote_quote_access(
    instrument_registry: Any,
    quote_identity: object,
    *,
    now_ns: int | None = None,
) -> tuple[dict[str, str], PairDemandIdentity, str]:
    """Resolve client identity to one active registry mapping and provider symbol.

    The client cannot choose a raw provider symbol. The canonical instrument
    record determines venue; exactly one active BIQUOTE/INDICATIVE symbol
    mapping must exist at the current timestamp.
    """
    try:
        identity = normalize_biquote_quote_ticket_identity(quote_identity)
    except ValueError as exc:
        raise BiquoteQuoteAccessDenied("BIQUOTE quote identity is invalid.") from exc
    timestamp = time.time_ns() if now_ns is None else now_ns
    if type(timestamp) is not int or timestamp <= 0:
        raise ValueError("now_ns must be a positive integer")
    canonical_id = identity["canonicalInstrumentId"]
    instrument = instrument_registry.get_instrument(canonical_id)
    if (
        instrument is None
        or not instrument.is_active
        or instrument.asset_class != "fx"
        or instrument.instrument_type != "fx_pair"
        or instrument.venue.lower() != identity["venue"]
    ):
        raise BiquoteQuoteAccessDenied("The canonical FX instrument is unavailable.")
    mappings = instrument_registry.list_provider_symbol_mappings(canonical_id)
    active = [
        mapping for mapping in mappings
        if mapping.provider == "biquote"
        and mapping.dataset == "INDICATIVE"
        and mapping.valid_from_ns <= timestamp
        and (mapping.valid_to_ns is None or timestamp < mapping.valid_to_ns)
        and _SYMBOL.fullmatch(mapping.raw_symbol)
    ]
    if len(active) != 1:
        raise BiquoteQuoteAccessDenied(
            "The canonical FX instrument has no unique active BIQUOTE mapping."
        )
    mapping = active[0]
    return (
        identity,
        PairDemandIdentity(
            provider="biquote",
            venue=instrument.venue.lower(),
            dataset="INDICATIVE",
            canonical_instrument_id=canonical_id,
        ),
        mapping.raw_symbol,
    )


def list_authorized_biquote_instruments(
    instrument_registry: Any,
    instrument_entitlements: Any,
    *,
    subject: str,
    now_ns: int | None = None,
) -> list[dict[str, str | None]]:
    """Return only entitled canonical FX instruments with one active BIQUOTE mapping.

    Provider raw symbols are deliberately not returned to the browser. The
    server resolves them again when a quote demand is activated.
    """
    if not isinstance(subject, str) or not subject.strip() or len(subject) > 256:
        raise ValueError("A verified account subject is required.")
    timestamp = time.time_ns() if now_ns is None else now_ns
    if type(timestamp) is not int or timestamp <= 0:
        raise ValueError("now_ns must be a positive integer")
    instruments = instrument_registry.list_instruments(
        asset_class="fx",
        active_only=True,
        limit=1000,
    )
    results: list[dict[str, str | None]] = []
    for instrument in instruments:
        canonical_id = instrument.canonical_id
        if not instrument_entitlements.has_access(
            subject=subject,
            canonical_instrument_id=canonical_id,
        ):
            continue
        identity = {
            "provider": "biquote",
            "dataset": "INDICATIVE",
            "venue": instrument.venue.lower(),
            "canonicalInstrumentId": canonical_id,
        }
        try:
            resolve_biquote_quote_access(
                instrument_registry,
                identity,
                now_ns=timestamp,
            )
        except BiquoteQuoteAccessDenied:
            continue
        results.append({
            "canonicalInstrumentId": canonical_id,
            "symbol": instrument.symbol,
            "name": instrument.name,
            "venue": instrument.venue.lower(),
            "baseCurrency": instrument.base_currency,
            "quoteCurrency": instrument.quote_currency,
        })
    return sorted(results, key=lambda item: (
        str(item["symbol"]), str(item["canonicalInstrumentId"])
    ))


__all__ = (
    "BiquoteQuoteAccessDenied",
    "list_authorized_biquote_instruments",
    "resolve_biquote_quote_access",
)
