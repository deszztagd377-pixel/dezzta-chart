import pytest
from types import SimpleNamespace

from app.provider_demand import ProviderDemandKey
from app.providers.biquote_demand import BiquoteDemandAdapter, registry_symbol_resolver
from app.providers.biquote_quote_relay import BiquoteQuoteRelay
from app.providers.biquote_signalr import BiquoteTick

CANONICAL_ID = "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11"


def key():
    return ProviderDemandKey(
        source="biquote", venue="fx", dataset="indicative",
        instrument=CANONICAL_ID, symbology="canonical_id", channel="quote",
    )


class FakeRedis:
    def __init__(self):
        self.values, self.published = {}, []

    async def set(self, name, value, *, ex):
        self.values[name] = value

    async def publish(self, channel, payload):
        self.published.append((channel, payload))
        return 1

    async def get(self, name):
        return self.values.get(name)


class FakeSubscription:
    def __init__(self):
        self.released = False

    async def release(self):
        self.released = True


class FakeSignalR:
    def __init__(self):
        self.callback, self.symbol, self.subscription = None, None, FakeSubscription()
        self.closed = False

    async def acquire(self, symbol, callback):
        self.symbol, self.callback = symbol, callback
        return self.subscription

    async def close(self):
        self.closed = True


@pytest.mark.asyncio
async def test_registered_biquote_symbol_flows_through_signalr_into_real_redis_quote_contract():
    mapping = SimpleNamespace(
        provider="biquote", dataset="INDICATIVE", raw_symbol="EURUSD",
        valid_from_ns=1_700_000_000_000_000_000, valid_to_ns=None,
    )
    class Registry:
        def list_provider_symbol_mappings(self, canonical_id):
            assert canonical_id == CANONICAL_ID
            return [mapping]

    resolve = registry_symbol_resolver(
        Registry(), now_ns=lambda: 1_800_000_000_000_000_000
    )
    redis, signalr = FakeRedis(), FakeSignalR()
    relay = BiquoteQuoteRelay(redis, clock_ns=lambda: 1_800_000_000_000_000_001)

    async def publish(key, tick):
        await relay.publish(key, tick)

    adapter = BiquoteDemandAdapter(
        signalr, symbol_for_key=resolve, on_tick=publish
    )
    demand = key()
    await adapter.start(demand)
    assert signalr.symbol == "EURUSD"

    tick = BiquoteTick("EURUSD", 1.081, 1.083, 1.082, 1_800_000_000)
    await signalr.callback(tick)

    event = await relay.latest(CANONICAL_ID)
    assert event["provider"] == "biquote"
    assert event["quoteType"] == "indicative"
    assert event["canonicalInstrumentId"] == CANONICAL_ID
    assert event["symbol"] == "EURUSD"
    assert event["bid"] == "1.081"
    assert event["ask"] == "1.083"
    assert event["mid"] == "1.082"
    assert len(redis.published) == 1

    await adapter.stop(demand)
    assert signalr.subscription.released is True


def test_unmapped_canonical_instrument_fails_closed_before_upstream_connect():
    class Registry:
        def list_provider_symbol_mappings(self, canonical_id):
            return []

    resolve = registry_symbol_resolver(
        Registry(), now_ns=lambda: 1_800_000_000_000_000_000
    )
    with pytest.raises(ValueError, match="missing, expired, or ambiguous"):
        resolve(key())
