"""Strict canonical identity binding for BIQUOTE indicative quote tickets."""
from __future__ import annotations

import re
from uuid import UUID


_VENUE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
BIQUOTE_QUOTE_TICKET_PURPOSE = "biquote-quote"


def normalize_biquote_quote_ticket_identity(
    identity: object,
) -> dict[str, str]:
    """Normalize an exact BIQUOTE quote identity; never accepts OHLCV IDs."""
    if not isinstance(identity, dict) or set(identity) != {
        "provider", "dataset", "venue", "canonicalInstrumentId",
    }:
        raise ValueError("A complete BIQUOTE quote identity is required.")
    provider = identity.get("provider")
    dataset = identity.get("dataset")
    venue = identity.get("venue")
    canonical_id = identity.get("canonicalInstrumentId")
    if provider != "biquote":
        raise ValueError("Quote ticket provider must be biquote.")
    if dataset != "INDICATIVE":
        raise ValueError("Quote ticket dataset must be INDICATIVE.")
    if not isinstance(venue, str) or not _VENUE.fullmatch(venue):
        raise ValueError("Quote ticket venue is invalid.")
    try:
        normalized_id = str(UUID(canonical_id))
    except (ValueError, TypeError, AttributeError):
        raise ValueError("canonicalInstrumentId must be a valid UUID.") from None
    return {
        "provider": "biquote",
        "dataset": "INDICATIVE",
        "venue": venue,
        "canonicalInstrumentId": normalized_id,
    }


__all__ = (
    "BIQUOTE_QUOTE_TICKET_PURPOSE",
    "normalize_biquote_quote_ticket_identity",
)
