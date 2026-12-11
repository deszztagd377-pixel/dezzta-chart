import pytest
from app.provider_demand import ProviderDemandKey
from app.providers.biquote_demand_adapter import BiquoteDemandAdapter
from app.providers.biquote_signalr import BiquoteTick

CANONICAL_ID = "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11"
def demand_key(**overrides):
    values = {"source":"biquote","venue":"fx","dataset":"indicative","instrument":CANONICAL_ID,"symbology":"canonical_id","channel":"quote"}
    values.update(overrides)
    return ProviderDemandKey(**values)

class FakeSubscription:
    def __init__(self): self.released, self.release_error = False, None
    async def release(self):
        if self.release_error: raise self.release_error
        self.released = True

class FakeSignalR:
    def __init__(self): self.acquired, self.closed = [], False
    async def acquire(self, symbol, callback):
        sub = FakeSubscription()
        self.acquired.append((symbol, callback, sub))
        return sub
    async def close(self): self.closed = True

class FakeRelay:
    def __init__(self): self.events, self.error = [], None
    async def publish(self, key, tick):
        if self.error: raise self.error
        self.events.append((key, tick))
        return 1

@pytest.mark.asyncio
async def test_start_relays_tick_and_stop_releases_upstream():
    signalr, relay, key = FakeSignalR(), FakeRelay(), demand_key()
    adapter = BiquoteDemandAdapter(signalr, relay, resolve_symbol=lambda _: "EURUSD")
    await adapter.start(key)
    assert adapter.active_keys == (key,)
    assert [x[0] for x in signalr.acquired] == ["EURUSD"]
    tick = BiquoteTick("EURUSD", 1.08, 1.10, 1.09, 1_800_000_000)
    await signalr.acquired[0][1](tick)
    assert relay.events == [(key, tick)]
    await adapter.stop(key)
    assert signalr.acquired[0][2].released
    assert adapter.active_keys == ()

@pytest.mark.asyncio
async def test_missing_mapping_fails_before_upstream_acquire_and_mismatch_is_dropped():
    signalr = FakeSignalR()
    adapter = BiquoteDemandAdapter(signalr, FakeRelay(), resolve_symbol=lambda _: "")
    with pytest.raises(ValueError, match="mapping"): await adapter.start(demand_key())
    assert signalr.acquired == []
    adapter = BiquoteDemandAdapter(signalr, FakeRelay(), resolve_symbol=lambda _: "EURUSD")
    await adapter.start(demand_key())
    await signalr.acquired[0][1](BiquoteTick("GBPUSD", 1.2, 1.3, 1.25, 1_800_000_000))
    assert adapter.last_error == "provider_symbol_mismatch"

@pytest.mark.asyncio
async def test_failed_release_retains_active_subscription_for_retry():
    signalr = FakeSignalR()
    adapter = BiquoteDemandAdapter(signalr, FakeRelay(), resolve_symbol=lambda _: "EURUSD")
    key = demand_key()
    await adapter.start(key)
    sub = signalr.acquired[0][2]
    sub.release_error = RuntimeError("temporary unsubscribe failure")
    with pytest.raises(RuntimeError, match="temporary"): await adapter.stop(key)
    assert adapter.active_keys == (key,)
    sub.release_error = None
    await adapter.stop(key)
    assert adapter.active_keys == ()

@pytest.mark.asyncio
async def test_close_releases_all_keys_then_closes_shared_socket():
    signalr = FakeSignalR()
    adapter = BiquoteDemandAdapter(signalr, FakeRelay(), resolve_symbol=lambda _: "EURUSD")
    await adapter.start(demand_key())
    await adapter.close()
    assert adapter.active_keys == ()
    assert signalr.closed

@pytest.mark.asyncio
async def test_non_biquote_keys_are_rejected():
    adapter = BiquoteDemandAdapter(FakeSignalR(), FakeRelay(), resolve_symbol=lambda _: "EURUSD")
    with pytest.raises(ValueError, match="Only BIQUOTE"): await adapter.start(demand_key(source="databento"))
