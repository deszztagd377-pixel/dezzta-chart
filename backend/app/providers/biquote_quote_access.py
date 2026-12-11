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


__all__ = ("BiquoteQuoteAccessDenied", "resolve_biquote_quote_access")
