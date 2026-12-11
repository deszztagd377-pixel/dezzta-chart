import pytest

from app.provider_demand import ProviderDemandCoordinator, ProviderDemandKey
from app.providers.biquote_quote_owner import BiquoteQuoteDemandOwner


class FakeAdapter:
    def __init__(self):
        self.active = set()
        self.started = []
        self.stopped = []

    async def start(self, key):
        self.active.add(key)
        self.started.append(key)

    async def stop(self, key):
        self.active.remove(key)
        self.stopped.append(key)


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
async def test_quote_only_demand_survives_seconds_off_and_releases_on_pair_off():
    adapter = FakeAdapter()
    owner = BiquoteQuoteDemandOwner(
        ProviderDemandCoordinator(adapter),
        server_master_enabled=True,
        seconds_enabled=False,
    )

    await owner.set_pair("pair-a", quote_key(), (), quote_enabled=True)
    assert adapter.active == {quote_key()}

    await owner.set_seconds_enabled(True)
    assert adapter.active == {quote_key()}

    await owner.set_seconds_enabled(False)
    assert adapter.active == {quote_key()}

    await owner.set_pair("pair-a", None, ())
    assert adapter.active == set()


@pytest.mark.asyncio
async def test_seconds_only_timeframe_demand_is_released_when_seconds_disabled():
    adapter = FakeAdapter()
    owner = BiquoteQuoteDemandOwner(
        ProviderDemandCoordinator(adapter),
        server_master_enabled=True,
        seconds_enabled=True,
    )

    await owner.set_pair("pair-seconds", quote_key(), ("1s",))
    assert adapter.active == {quote_key()}

    await owner.set_seconds_enabled(False)
    assert adapter.active == set()


@pytest.mark.asyncio
async def test_quote_demand_requires_provider_identity():
    owner = BiquoteQuoteDemandOwner(
        ProviderDemandCoordinator(FakeAdapter()),
        server_master_enabled=True,
    )
    with pytest.raises(ValueError, match="provider identity"):
        await owner.set_pair("pair-a", None, (), quote_enabled=True)
