import asyncio
import json
import pytest

from app.provider_demand import ProviderDemandKey
from app.providers.biquote_quote_gateway import BiquoteQuoteGateway
from app.providers.biquote_quote_relay import BiquoteQuoteRelay
from app.providers.biquote_signalr import BiquoteTick

CANONICAL_ID = "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11"

class FakePubSub:
    def __init__(self, messages):
        self.messages = list(messages)
        self.closed = False
    async def subscribe(self, channel):
        self.channel = channel
    async def get_message(self, *, ignore_subscribe_messages, timeout):
        if self.messages:
            return self.messages.pop(0)
        await asyncio.sleep(0)
        return None
    async def aclose(self):
        self.closed = True

class FakeRedis:
    def __init__(self, snapshot=None, messages=()):
        self.snapshot = snapshot
        self.pubsub_instance = FakePubSub(messages)
        self.values = {}
    async def set(self, name, value, *, ex):
        self.values[name] = value
    async def publish(self, channel, payload):
        return 1
    async def get(self, name):
        return self.snapshot if self.snapshot is not None else self.values.get(name)
    def pubsub(self):
        return self.pubsub_instance

def make_event(received_ns):
    return {
        "type":"market_data.quote.tick", "version":1, "provider":"biquote",
        "dataset":"INDICATIVE", "venue":"fx",
        "canonicalInstrumentId":CANONICAL_ID,
        "quoteType":"indicative", "bid":"1.081", "ask":"1.083", "mid":"1.082",
        "providerTimestampSeconds":1_800_000_000, "receivedAtNs":str(received_ns),
    }

def make_relay(redis):
    return BiquoteQuoteRelay(redis, clock_ns=lambda:1_800_000_000_000_000_000)

@pytest.mark.asyncio
async def test_gateway_sends_snapshot_then_only_newer_pubsub_events_and_closes_reader():
    old = make_event(1_800_000_000_000_000_000)
    new = make_event(1_800_000_000_000_000_001)
    redis = FakeRedis(
        snapshot=json.dumps(old),
        messages=[
            {"type":"message","data":json.dumps(old)},
            {"type":"message","data":json.dumps(new)},
        ],
    )
    relay = make_relay(redis)
    gateway = BiquoteQuoteGateway(relay, heartbeat_seconds=1)
    stream = gateway.stream(CANONICAL_ID)
    snapshot = await anext(stream)
    live = await anext(stream)
    assert snapshot == {**old, "deliveryMode": "snapshot"}
    assert live == {**new, "deliveryMode": "live"}
    await stream.aclose()
    assert redis.pubsub_instance.closed is True

@pytest.mark.asyncio
async def test_gateway_subscribes_before_snapshot_read_and_emits_heartbeat():
    redis = FakeRedis()
    gateway = BiquoteQuoteGateway(make_relay(redis), heartbeat_seconds=1)
    stream = gateway.stream(CANONICAL_ID)
    heartbeat = await anext(stream)
    assert heartbeat["type"] == "market_data.quote.heartbeat"
    await stream.aclose()
    assert redis.pubsub_instance.closed is True

@pytest.mark.asyncio
async def test_gateway_rejects_malformed_or_wrong_instrument_pubsub_event():
    bad = make_event(1_800_000_000_000_000_002)
    bad["canonicalInstrumentId"] = "d3d4c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a13"
    redis = FakeRedis(messages=[{"type":"message","data":json.dumps(bad)}])
    stream = BiquoteQuoteGateway(make_relay(redis)).stream(CANONICAL_ID)
    with pytest.raises(RuntimeError, match="quote event"):
        await anext(stream)
    assert redis.pubsub_instance.closed is True

@pytest.mark.asyncio
async def test_gateway_rejects_invalid_bid_ask_contract():
    bad = make_event(1_800_000_000_000_000_003)
    bad["bid"] = "1.084"
    redis = FakeRedis(messages=[{"type":"message","data":json.dumps(bad)}])
    stream = BiquoteQuoteGateway(make_relay(redis)).stream(CANONICAL_ID)
    with pytest.raises(RuntimeError, match="inconsistent"):
        await anext(stream)
