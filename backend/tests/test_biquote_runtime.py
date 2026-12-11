import pytest

from app.instrument_identity import CanonicalInstrument
from app.instrument_registry import ProviderSymbolMapping, SQLiteInstrumentRegistry
from app.providers.biquote_runtime import create_biquote_quote_runtime

CANONICAL_ID = "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11"

class FakeRedis:
    def __init__(self):
        self.values = {}
        self.published = []
    async def set(self, name, value, *, ex):
        self.values[name] = value
    async def get(self, name):
        return self.values.get(name)
    async def publish(self, channel, payload):
        self.published.append((channel, payload))
        return 1
    def pubsub(self):
        raise AssertionError("gateway subscription not requested by this source-owner test")

class FakeSubscription:
    def __init__(self, symbol, callback):
        self.symbol, self.callback, self.released = symbol, callback, False
    async def release(self):
        self.released = True

class FakeSignalR:
    def __init__(self):
        self.acquired = []
        self.closed = False
    async def acquire(self, symbol, callback):
        sub = FakeSubscription(symbol, callback)
        self.acquired.append(sub)
        return sub
    async def close(self):
        self.closed = True

@pytest.mark.asyncio
async def test_runtime_composes_registry_to_signalr_to_redis_and_drains_on_close(tmp_path):
    registry = SQLiteInstrumentRegistry(str(tmp_path / "runtime.sqlite3"))
    registry.register_instrument(CanonicalInstrument(
        canonical_id=CANONICAL_ID, asset_class="fx", instrument_type="fx_pair",
        symbol="EURUSD", venue="FX", base_currency="EUR", quote_currency="USD",
    ))
    registry.add_provider_symbol_mapping(ProviderSymbolMapping(
        provider="biquote", dataset="INDICATIVE", raw_symbol="EURUSD",
        valid_from_ns=1, valid_to_ns=None, canonical_id=CANONICAL_ID,
    ))
    redis, signalr = FakeRedis(), FakeSignalR()
    runtime = create_biquote_quote_runtime(
        redis, registry, signalr=signalr, clock_ns=lambda:1_800_000_000_000_000_000
    )

    assert runtime.owner.status["activePairLeaseCount"] == 0
    assert signalr.acquired == []
    await runtime.owner.set_server_master(True)
    from app.provider_demand import ProviderDemandKey
    key = ProviderDemandKey(
        source="biquote", venue="fx", dataset="INDICATIVE",
        instrument=CANONICAL_ID, symbology="canonical_id", channel="quote",
    )
    await runtime.owner.set_pair("chart-pair-1", key, ("1m",))
    assert [sub.symbol for sub in signalr.acquired] == ["EURUSD"]

    from app.providers.biquote_signalr import BiquoteTick
    await signalr.acquired[0].callback(
        BiquoteTick("EURUSD", 1.081, 1.083, 1.082, 1_800_000_000)
    )
    snapshot = await runtime.relay.latest(CANONICAL_ID)
    assert snapshot["quoteType"] == "indicative"
    assert snapshot["bid"] == "1.081"
    assert snapshot["ask"] == "1.083"
    assert len(redis.published) == 1

    await runtime.close()
    assert signalr.acquired[0].released is True
    assert signalr.closed is True
