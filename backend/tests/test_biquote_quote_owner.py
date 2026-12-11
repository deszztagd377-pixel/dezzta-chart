import asyncio
import pytest

from app.provider_demand import ProviderDemandCoordinator, ProviderDemandKey
from app.providers.biquote_quote_owner import BiquoteQuoteDemandOwner

CANONICAL_ID = "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11"

def key(instrument=CANONICAL_ID):
    return ProviderDemandKey(
        source="biquote", venue="fx", dataset="INDICATIVE",
        instrument=instrument, symbology="canonical_id", channel="quote",
    )

class FakeAdapter:
    def __init__(self):
        self.active = set()
        self.started = []
        self.stopped = []
        self.fail_stop = False
    async def start(self, demand_key):
        self.active.add(demand_key)
        self.started.append(demand_key)
    async def stop(self, demand_key):
        if self.fail_stop:
            raise RuntimeError("upstream unsubscribe unconfirmed")
        self.active.discard(demand_key)
        self.stopped.append(demand_key)

@pytest.mark.asyncio
async def test_server_master_and_pair_switches_control_real_provider_demand():
    adapter = FakeAdapter()
    coordinator = ProviderDemandCoordinator(adapter)
    owner = BiquoteQuoteDemandOwner(coordinator)
    await owner.set_pair("pair-1", key(), ("1m", "5m"))
    assert adapter.started == []
    await owner.set_server_master(True)
    assert adapter.active == {key()}
    assert owner.status["activePairLeaseCount"] == 1
    await owner.set_pair("pair-1", key(), ())
    assert adapter.active == set()
    assert owner.status["activePairLeaseCount"] == 0

@pytest.mark.asyncio
async def test_seconds_off_releases_only_second_only_pair_demand():
    adapter = FakeAdapter()
    owner = BiquoteQuoteDemandOwner(ProviderDemandCoordinator(adapter), seconds_enabled=True)
    await owner.set_server_master(True)
    await owner.set_pair("seconds-only", key(), ("1s", "5s"))
    await owner.set_pair("mixed", key("c2c3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a12"), ("1s", "1m"))
    assert len(adapter.active) == 2
    await owner.set_seconds_enabled(False)
    assert adapter.active == {key("c2c3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a12")}
    assert owner.status["activePairLeaseCount"] == 1

@pytest.mark.asyncio
async def test_server_master_off_releases_all_pairs_and_on_restores_enabled_pairs():
    adapter = FakeAdapter()
    owner = BiquoteQuoteDemandOwner(ProviderDemandCoordinator(adapter))
    await owner.set_server_master(True)
    await owner.set_pair("one", key(), ("1m",))
    await owner.set_pair("two", key("d3d4c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a13"), ("5m",))
    assert len(adapter.active) == 2
    await owner.set_server_master(False)
    assert adapter.active == set()
    await owner.set_server_master(True)
    assert len(adapter.active) == 2

@pytest.mark.asyncio
async def test_failed_upstream_release_keeps_lease_and_can_be_retried():
    adapter = FakeAdapter()
    owner = BiquoteQuoteDemandOwner(ProviderDemandCoordinator(adapter))
    await owner.set_server_master(True)
    await owner.set_pair("pair-1", key(), ("1m",))
    adapter.fail_stop = True
    with pytest.raises(RuntimeError, match="not fully confirmed"):
        await owner.set_server_master(False)
    assert owner.status["activePairLeaseCount"] == 1
    adapter.fail_stop = False
    await owner.set_server_master(False)
    assert owner.status["activePairLeaseCount"] == 0
    assert adapter.active == set()

@pytest.mark.asyncio
async def test_close_is_fail_closed_and_rejects_new_demand():
    adapter = FakeAdapter()
    owner = BiquoteQuoteDemandOwner(ProviderDemandCoordinator(adapter))
    await owner.set_server_master(True)
    await owner.set_pair("pair-1", key(), ("1m",))
    await owner.close()
    assert adapter.active == set()
    with pytest.raises(RuntimeError, match="closed"):
        await owner.set_pair("pair-2", key(), ("1m",))

@pytest.mark.asyncio
async def test_pair_state_change_during_slow_connect_compensates_stale_lease():
    class DelayedAdapter(FakeAdapter):
        def __init__(self):
            super().__init__()
            self.started_event = asyncio.Event()
            self.allow_start = asyncio.Event()
        async def start(self, demand_key):
            self.started_event.set()
            await self.allow_start.wait()
            await super().start(demand_key)

    adapter = DelayedAdapter()
    owner = BiquoteQuoteDemandOwner(ProviderDemandCoordinator(adapter))
    await owner.set_server_master(True)
    starting = asyncio.create_task(owner.set_pair("pair-1", key(), ("1m",)))
    await adapter.started_event.wait()
    await owner.set_server_master(False)
    adapter.allow_start.set()
    await starting
    assert adapter.active == set()
    assert owner.status["activePairLeaseCount"] == 0


@pytest.mark.asyncio
async def test_pair_off_during_slow_connect_compensates_stale_lease():
    class DelayedAdapter(FakeAdapter):
        def __init__(self):
            super().__init__()
            self.started_event = asyncio.Event()
            self.allow_start = asyncio.Event()
        async def start(self, demand_key):
            self.started_event.set()
            await self.allow_start.wait()
            await super().start(demand_key)

    adapter = DelayedAdapter()
    owner = BiquoteQuoteDemandOwner(ProviderDemandCoordinator(adapter))
    await owner.set_server_master(True)
    starting = asyncio.create_task(owner.set_pair("pair-1", key(), ("1m",)))
    await adapter.started_event.wait()
    await owner.set_pair("pair-1", key(), ())
    adapter.allow_start.set()
    await starting
    assert adapter.active == set()
    assert owner.status["activePairLeaseCount"] == 0


@pytest.mark.asyncio
async def test_seconds_off_during_slow_connect_compensates_second_only_lease():
    class DelayedAdapter(FakeAdapter):
        def __init__(self):
            super().__init__()
            self.started_event = asyncio.Event()
            self.allow_start = asyncio.Event()
        async def start(self, demand_key):
            self.started_event.set()
            await self.allow_start.wait()
            await super().start(demand_key)

    adapter = DelayedAdapter()
    owner = BiquoteQuoteDemandOwner(ProviderDemandCoordinator(adapter), seconds_enabled=True)
    await owner.set_server_master(True)
    starting = asyncio.create_task(owner.set_pair("seconds-pair", key(), ("1s",)))
    await adapter.started_event.wait()
    await owner.set_seconds_enabled(False)
    adapter.allow_start.set()
    await starting
    assert adapter.active == set()
    assert owner.status["activePairLeaseCount"] == 0

def test_invalid_or_unsupported_second_timeframes_fail_closed():
    with pytest.raises(ValueError):
        BiquoteQuoteDemandOwner._validate_timeframes(("2s",))
    with pytest.raises(ValueError):
        BiquoteQuoteDemandOwner._validate_timeframes(("0m",))


@pytest.mark.asyncio
async def test_quote_owner_rejects_non_indicative_or_noncanonical_demand_keys():
    owner = BiquoteQuoteDemandOwner(ProviderDemandCoordinator(FakeAdapter()))
    invalid = ProviderDemandKey(
        source="biquote",
        venue="fx",
        dataset="OHLCV",
        instrument=CANONICAL_ID,
        symbology="canonical_id",
        channel="quote",
    )
    with pytest.raises(ValueError, match="canonical BIQUOTE indicative quote"):
        await owner.set_pair("invalid-pair", invalid, (), quote_enabled=True)
