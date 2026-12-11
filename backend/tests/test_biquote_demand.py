import pytest

from app.provider_demand import ProviderDemandKey
from app.providers.biquote_demand import BiquoteDemandAdapter
from app.providers.biquote_signalr import BiquoteTick


def demand_key(instrument="EURUSD"):
    return ProviderDemandKey(
        source="biquote",
        venue="fx",
        dataset="indicative",
        instrument=instrument,
        symbology="raw_symbol",
        channel="quote",
    )


class FakeSubscription:
    def __init__(self, symbol):
        self.symbol = symbol
        self.release_calls = 0
        self.fail_release = False

    async def release(self):
        self.release_calls += 1
        if self.fail_release:
            raise RuntimeError("unsubscribe was not confirmed")


class FakeSignalR:
    def __init__(self):
        self.subscriptions = {}
        self.callbacks = {}
        self.close_calls = 0

    async def acquire(self, symbol, on_tick):
        subscription = FakeSubscription(symbol)
        self.subscriptions[symbol] = subscription
        self.callbacks[symbol] = on_tick
        return subscription

    async def close(self):
        self.close_calls += 1


@pytest.mark.asyncio
async def test_demand_adapter_resolves_symbol_routes_ticks_and_is_idempotent():
    signalr = FakeSignalR()
    received = []

    async def on_tick(key, tick):
        received.append((key, tick))

    adapter = BiquoteDemandAdapter(
        signalr,
        symbol_for_key=lambda key: key.instrument,
        on_tick=on_tick,
    )
    key = demand_key()
    await adapter.start(key)
    await adapter.start(key)

    assert list(signalr.subscriptions) == ["EURUSD"]
    tick = BiquoteTick("EURUSD", 1.08, 1.10, 1.09, 1_771_929_000)
    await signalr.callbacks["EURUSD"](tick)
    assert received == [(key, tick)]

    await adapter.stop(key)
    assert signalr.subscriptions["EURUSD"].release_calls == 1
    await adapter.stop(key)
    assert signalr.subscriptions["EURUSD"].release_calls == 1


@pytest.mark.asyncio
async def test_failed_unsubscribe_retains_subscription_for_retry():
    signalr = FakeSignalR()
    adapter = BiquoteDemandAdapter(
        signalr,
        symbol_for_key=lambda key: key.instrument,
        on_tick=lambda key, tick: None,
    )
    key = demand_key()
    await adapter.start(key)
    signalr.subscriptions["EURUSD"].fail_release = True

    with pytest.raises(RuntimeError, match="not confirmed"):
        await adapter.stop(key)

    signalr.subscriptions["EURUSD"].fail_release = False
    await adapter.stop(key)
    assert signalr.subscriptions["EURUSD"].release_calls == 2


@pytest.mark.asyncio
async def test_demand_adapter_rejects_unmapped_provider_identity():
    signalr = FakeSignalR()
    adapter = BiquoteDemandAdapter(
        signalr,
        symbol_for_key=lambda key: key.instrument,
        on_tick=lambda key, tick: None,
    )
    wrong_provider = ProviderDemandKey(
        source="other",
        venue="fx",
        dataset="indicative",
        instrument="EURUSD",
        symbology="raw_symbol",
        channel="quote",
    )
    with pytest.raises(ValueError, match="another provider"):
        await adapter.start(wrong_provider)
    assert signalr.subscriptions == {}


@pytest.mark.asyncio
async def test_shared_transport_close_is_explicit_and_confirmed():
    signalr = FakeSignalR()
    adapter = BiquoteDemandAdapter(
        signalr,
        symbol_for_key=lambda key: key.instrument,
        on_tick=lambda key, tick: None,
    )
    await adapter.start(demand_key())
    await adapter.close()
    assert signalr.close_calls == 1


def test_registry_symbol_resolver_prefers_symbol_native_biquote_mapping(tmp_path):
    from app.instrument_identity import CanonicalInstrument
    from app.instrument_registry import ProviderSymbolMapping, SQLiteInstrumentRegistry
    from app.providers.biquote_demand import registry_symbol_resolver

    canonical_id = "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11"
    registry = SQLiteInstrumentRegistry(str(tmp_path / "biquote-symbols.sqlite3"))
    registry.register_instrument(CanonicalInstrument(
        canonical_id=canonical_id,
        asset_class="fx",
        instrument_type="fx_pair",
        symbol="EURUSD",
        venue="FX",
        base_currency="EUR",
        quote_currency="USD",
    ))
    registry.add_provider_symbol_mapping(ProviderSymbolMapping(
        provider="biquote",
        dataset="indicative",
        raw_symbol="EURUSD",
        valid_from_ns=100,
        valid_to_ns=None,
        canonical_id=canonical_id,
    ))
    resolver = registry_symbol_resolver(registry, now_ns=lambda: 200)
    key = ProviderDemandKey(
        source="biquote",
        venue="fx",
        dataset="indicative",
        instrument=canonical_id,
        symbology="canonical_id",
        channel="quote",
    )
    assert resolver(key) == "EURUSD"


def test_registry_symbol_resolver_uses_one_current_canonical_mapping():
    from types import SimpleNamespace

    from app.providers.biquote_demand import registry_symbol_resolver

    canonical_id = "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11"
    registry = type("Registry", (), {
        "list_provider_mappings": lambda self, value: [
            SimpleNamespace(
                provider="biquote",
                dataset="INDICATIVE",
                valid_from_ns=100,
                valid_to_ns=300,
                raw_symbol="EURUSD",
            )
        ]
    })()
    resolver = registry_symbol_resolver(registry, now_ns=lambda: 200)
    key = ProviderDemandKey(
        source="biquote",
        venue="fx",
        dataset="indicative",
        instrument=canonical_id,
        symbology="canonical_id",
        channel="quote",
    )
    assert resolver(key) == "EURUSD"


@pytest.mark.parametrize("now_ns", [99, 300])
def test_registry_symbol_resolver_rejects_expired_or_not_yet_valid_mapping(now_ns):
    from types import SimpleNamespace

    from app.providers.biquote_demand import registry_symbol_resolver

    canonical_id = "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11"
    registry = type("Registry", (), {
        "list_provider_mappings": lambda self, value: [
            SimpleNamespace(
                provider="biquote",
                dataset="INDICATIVE",
                valid_from_ns=100,
                valid_to_ns=300,
                raw_symbol="EURUSD",
            )
        ]
    })()
    resolver = registry_symbol_resolver(registry, now_ns=lambda: now_ns)
    key = ProviderDemandKey(
        source="biquote",
        venue="fx",
        dataset="indicative",
        instrument=canonical_id,
        symbology="canonical_id",
        channel="quote",
    )
    with pytest.raises(ValueError, match="missing, expired, or ambiguous"):
        resolver(key)


def test_registry_symbol_resolver_rejects_ambiguous_current_mapping():
    from types import SimpleNamespace

    from app.providers.biquote_demand import registry_symbol_resolver

    canonical_id = "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11"
    mapping = SimpleNamespace(
        provider="biquote",
        dataset="INDICATIVE",
        valid_from_ns=100,
        valid_to_ns=None,
        raw_symbol="EURUSD",
    )
    registry = type("Registry", (), {
        "list_provider_mappings": lambda self, value: [mapping, mapping]
    })()
    resolver = registry_symbol_resolver(registry, now_ns=lambda: 200)
    key = ProviderDemandKey(
        source="biquote",
        venue="fx",
        dataset="indicative",
        instrument=canonical_id,
        symbology="canonical_id",
        channel="quote",
    )
    with pytest.raises(ValueError, match="missing, expired, or ambiguous"):
        resolver(key)


@pytest.mark.asyncio
async def test_provider_demand_coordinator_controls_biquote_final_consumer_shutdown():
    from app.provider_demand import ProviderDemandCoordinator

    signalr = FakeSignalR()
    demand_adapter = BiquoteDemandAdapter(
        signalr,
        symbol_for_key=lambda key: key.instrument,
        on_tick=lambda key, tick: None,
    )
    coordinator = ProviderDemandCoordinator(demand_adapter)
    key = demand_key()

    first = await coordinator.acquire("chart-a", key)
    second = await coordinator.acquire("chart-b", key)
    assert list(signalr.subscriptions) == ["EURUSD"]
    assert coordinator.subscriber_count(key) == 2

    assert await coordinator.release(first) is True
    assert signalr.subscriptions["EURUSD"].release_calls == 0
    assert coordinator.subscriber_count(key) == 1

    assert await coordinator.release(second) is True
    assert signalr.subscriptions["EURUSD"].release_calls == 1
    assert coordinator.active_lease_count == 0
    assert coordinator.active_keys == ()



@pytest.mark.asyncio
async def test_start_is_rejected_after_shared_transport_close():
    signalr = FakeSignalR()
    adapter = BiquoteDemandAdapter(
        signalr,
        symbol_for_key=lambda key: key.instrument,
        on_tick=lambda key, tick: None,
    )

    await adapter.close()

    with pytest.raises(RuntimeError, match="adapter is closed"):
        await adapter.start(demand_key())
    assert signalr.close_calls == 1
    assert signalr.subscriptions == {}


@pytest.mark.asyncio
async def test_close_racing_signalr_start_releases_late_subscription():
    import asyncio

    class DelayedSignalR(FakeSignalR):
        def __init__(self):
            super().__init__()
            self.acquire_started = asyncio.Event()
            self.allow_acquire = asyncio.Event()

        async def acquire(self, symbol, on_tick):
            self.acquire_started.set()
            await self.allow_acquire.wait()
            return await super().acquire(symbol, on_tick)

    signalr = DelayedSignalR()
    adapter = BiquoteDemandAdapter(
        signalr,
        symbol_for_key=lambda key: key.instrument,
        on_tick=lambda key, tick: None,
    )
    start_task = asyncio.create_task(adapter.start(demand_key()))
    await signalr.acquire_started.wait()

    await adapter.close()
    signalr.allow_acquire.set()

    with pytest.raises(RuntimeError, match="closed during startup"):
        await start_task

    subscription = signalr.subscriptions["EURUSD"]
    assert subscription.release_calls == 1
    assert signalr.close_calls == 1
