"""Offline contract tests for the optional, disconnected provider adapter.

The production backend intentionally does not install the provider SDK. These
checks ensure importing and constructing the adapter never imports that SDK or
opens a network session. No credentials or provider access are used.
"""
from __future__ import annotations

import builtins
import importlib.util
from pathlib import Path


def test_provider_adapter_module_imports_without_optional_sdk(monkeypatch) -> None:
    source = Path(__file__).resolve().parents[1] / "app" / "databento_sources.py"
    spec = importlib.util.spec_from_file_location(
        "_dezzta_offline_provider_adapter_contract", source
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)

    original_import = builtins.__import__

    def reject_optional_sdk(name, *args, **kwargs):
        if name == "databento" or name.startswith("databento."):
            raise AssertionError("optional provider SDK must not load during module import")
        return original_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", reject_optional_sdk)
    spec.loader.exec_module(module)

    assert callable(module.DatabentoLiveSource)
    assert callable(module.DatabentoHistoricalSource)


def test_provider_adapter_construction_is_offline_and_inert(monkeypatch) -> None:
    source = Path(__file__).resolve().parents[1] / "app" / "databento_sources.py"
    spec = importlib.util.spec_from_file_location(
        "_dezzta_offline_provider_adapter_construction", source
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)

    original_import = builtins.__import__

    def reject_optional_sdk(name, *args, **kwargs):
        if name == "databento" or name.startswith("databento."):
            raise AssertionError("adapter construction must not load optional provider SDK")
        return original_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", reject_optional_sdk)
    spec.loader.exec_module(module)

    live = module.DatabentoLiveSource("not-a-real-key", "OFFLINE.TEST", ())
    historical = module.DatabentoHistoricalSource("not-a-real-key", "OFFLINE.TEST")

    assert live._client is None
    assert historical._dataset == "OFFLINE.TEST"
