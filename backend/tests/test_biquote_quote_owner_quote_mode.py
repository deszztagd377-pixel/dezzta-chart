import pytest

from app.provider_demand import ProviderDemandKey
from app.providers.biquote_quote_owner import BiquoteQuoteDemandOwner


class FakeCoordinator:
    def __init__(self):
        self.active = {}
        self.acquired = []
        self.released = []

    async def acquire(self, lease_id, key):
        lease = type("Lease", (), {"lease_id": lease_id, "key": key})()
        self.active[lease_id] = lease
        self.acquired.append(lease)
        return lease

    async def release(self, lease):
        self.active.pop(lease.lease_id, None)
        self.released.append(lease)


def quote_key():
    return ProviderDemandKey(
        source="biquote",
        venue="fx",
        dataset="INDICATIVE",
        instrument="b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11",
        symbology="canonical_id",
        channel="quote",
    )


@pytest.mark.asyncio
async def test_quote_only_demand_does_not_depend_on_seconds_toggle():
    coordinator = FakeCoordinator()
    owner = BiquoteQuoteDemandOwner(coordinator, server_master_enabled=True, seconds_enabled=False)

    await owner.set_pair("pair-a", quote_key(), (), quote_enabled=True)
    assert len(coordinator.active) == 1

    await owner.set_seconds_enabled(True)
    assert len(coordinator.active) == 1

    await owner.set_seconds_enabled(False)
    assert len(coordinator.active) == 1

    await owner.set_pair("pair-a", None, ())
    assert coordinator.active == {}


@pytest.mark.asyncio
async def test_seconds_only_timeframe_demand_is_released_when_seconds_disabled():
    coordinator = FakeCoordinator()
    owner = BiquoteQuoteDemandOwner(coordinator, server_master_enabled=True, seconds_enabled=True)

    await owner.set_pair("pair-seconds", quote_key(), ("1s",))
    assert len(coordinator.active) == 1

    await owner.set_seconds_enabled(False)
    assert coordinator.active == {}


@pytest.mark.asyncio
async def test_quote_demand_requires_provider_identity():
    owner = BiquoteQuoteDemandOwner(FakeCoordinator(), server_master_enabled=True)
    with pytest.raises(ValueError, match="provider identity"):
        await owner.set_pair("pair-a", None, (), quote_enabled=True)
