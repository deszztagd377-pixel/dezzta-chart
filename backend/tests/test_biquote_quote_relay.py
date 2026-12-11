import json

import pytest

from app.provider_demand import ProviderDemandKey
from app.providers.biquote_quote_relay import BiquoteQuoteRelay
from app.providers.biquote_signalr import BiquoteTick


CANONICAL_ID = "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11"


def key(**overrides):
    values = {
        "source": "biquote",
        "venue": "fx",
        "dataset": "INDICATIVE",
        "instrument": CANONICAL_ID,
        "symbology": "canonical_id",
        "channel": "quote",
    }
    values.update(overrides)
    return ProviderDemandKey(**values)


class FakePubSub:
    def __init__(self):
        self.channels = []
        self.closed = False

    async def subscribe(self, channel):
        self.channels.append(channel)

    async def aclose(self):
        self.closed = True


class FakeRedis:
    def __init__(self):
        self.values = {}
        self.expiries = {}
        self.publications = []
        self.pubsubs = []

    async def set(self, name, value, *, ex):
        self.values[name] = value
        self.expiries[name] = ex
        return True

    async def get(self, name):
        return self.values.get(name)

    async def publish(self, channel, message):
        self.publications.append((channel, message))
        return 2

    def pubsub(self):
        value = FakePubSub()
        self.pubsubs.append(value)
        return value


@pytest.mark.asyncio
async def test_quote_relay_persists_latest_and_publishes_to_canonical_channel():
    redis = FakeRedis()
    relay = BiquoteQuoteRelay(redis, clock_ns=lambda: 1_800_000_000_000_000_000)
    tick = BiquoteTick("EURUSD", 1.081, 1.083, 1.082, 1_800_000_000)

    subscribers = await relay.publish(key(), tick)

    assert subscribers == 2
    channel = relay.channel_for(CANONICAL_ID)
    snapshot_key = relay.snapshot_key_for(CANONICAL_ID)
    assert redis.publications[0][0] == channel
    assert redis.expiries[snapshot_key] == 30
    event = json.loads(redis.values[snapshot_key])
    assert event == {
        "type": "market_data.quote.tick",
        "version": 1,
        "provider": "biquote",
        "dataset": "INDICATIVE",
        "venue": "fx",
        "canonicalInstrumentId": CANONICAL_ID,
        "quoteType": "indicative",
        "bid": "1.081",
        "ask": "1.083",
        "mid": "1.082",
        "providerTimestampSeconds": 1_800_000_000,
        "receivedAtNs": "1800000000000000000",
    }
    assert await relay.latest(CANONICAL_ID) == event
    assert "symbol" not in event
    for forbidden_field in ("symbol", "rawSymbol", "volume", "last"):
        with pytest.raises(RuntimeError, match="quote contract"):
            relay.validate_event({**event, forbidden_field: "forbidden"}, CANONICAL_ID)


@pytest.mark.asyncio
async def test_quote_relay_subscribes_only_to_validated_canonical_channel():
    redis = FakeRedis()
    relay = BiquoteQuoteRelay(redis)
    pubsub = await relay.subscribe(CANONICAL_ID)
    assert pubsub.channels == [relay.channel_for(CANONICAL_ID)]

    with pytest.raises(ValueError, match="canonical instrument UUID"):
        await relay.subscribe("EURUSD")


@pytest.mark.asyncio
async def test_quote_relay_rejects_non_biquote_identity_and_inconsistent_prices():
    relay = BiquoteQuoteRelay(FakeRedis())
    tick = BiquoteTick("EURUSD", 1.08, 1.10, 1.09, 1_800_000_000)

    with pytest.raises(ValueError, match="canonical BIQUOTE indicative quote"):
        relay.build_event(key(source="databento"), tick)
    with pytest.raises(ValueError, match="bid/ask/mid"):
        relay.build_event(key(), BiquoteTick("EURUSD", 1.10, 1.08, 1.09, 1_800_000_000))


@pytest.mark.asyncio
async def test_latest_quote_rejects_malformed_redis_payload():
    redis = FakeRedis()
    relay = BiquoteQuoteRelay(redis)
    redis.values[relay.snapshot_key_for(CANONICAL_ID)] = "{"
    with pytest.raises(RuntimeError, match="malformed"):
        await relay.latest(CANONICAL_ID)


def test_quote_relay_rejects_non_uuid_canonical_instrument():
    relay = BiquoteQuoteRelay(FakeRedis())
    with pytest.raises(ValueError, match="canonical instrument UUID"):
        relay.channel_for("EURUSD")


@pytest.mark.asyncio
async def test_quote_relay_rejects_non_indicative_demand_key_before_redis_publish():
    redis = FakeRedis()
    relay = BiquoteQuoteRelay(redis)
    tick = BiquoteTick("EURUSD", 1.081, 1.083, 1.082, 1_800_000_000)

    with pytest.raises(ValueError, match="canonical BIQUOTE indicative quote"):
        await relay.publish(key(dataset="OHLCV"), tick)

    assert redis.values == {}
    assert redis.publications == []
