"""Verify the installed Databento SDK surface used by the live-source adapter.

This is an offline compatibility check: it imports the real pinned-range SDK and
inspects its documented API. It deliberately does not authenticate, open a
provider session, or consume billable market-data access.
"""
from __future__ import annotations

import inspect

import databento


def _parameters(callable_object) -> set[str]:
    return set(inspect.signature(callable_object).parameters)


def test_live_constructor_exposes_adapter_configuration() -> None:
    parameters = _parameters(databento.Live)
    assert {"key", "ts_out"} <= parameters


def test_live_subscription_exposes_explicit_series_arguments() -> None:
    parameters = _parameters(databento.Live.subscribe)
    assert {"dataset", "schema", "symbols", "stype_in"} <= parameters


def test_live_lifecycle_methods_used_by_adapter_are_available() -> None:
    for method_name in ("add_callback", "start", "block_for_close", "stop"):
        assert callable(getattr(databento.Live, method_name, None)), method_name


def test_historical_adapter_surface_is_available_without_network_access() -> None:
    assert callable(getattr(databento, "Historical", None))
    parameters = _parameters(databento.Historical)
    assert "key" in parameters
