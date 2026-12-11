import asyncio

import pytest

from app.providers.biquote_quote_supervisor import BiquoteQuoteDemandSupervisor
from app.websocket_pair_demand import PairDemandIdentity


class FakeOwner:
    def __init__(self):
        self.server_master = False
        self.pairs = {}
        self.closed = False
        self.set_pair_calls = 0
        self.server_master_calls = 0

    async def set_server_master(self, enabled):
        self.server_master_calls += 1
        self.server_master = enabled
        if not enabled:
            self.pairs.clear()

    async def set_pair(self, pair_id, key, timeframes, *, quote_enabled=False):
        self.set_pair_calls += 1
        self.pairs[pair_id] = (key, tuple(timeframes), quote_enabled)

    async def remove_pair(self, pair_id):
        self.pairs.pop(pair_id, None)

    async def close(self):
        self.closed = True
        self.pairs.clear()


class FakeRegistry:
    def __init__(self, identities=()):
        self.identities = tuple(identities)
        self.fail = False

    async def active_pair_identities(self):
        if self.fail:
            raise ConnectionError("redis unavailable")
        return self.identities


def identity(canonical_id, *, provider="biquote", venue="fx", dataset="indicative"):
    return PairDemandIdentity(
        provider=provider,
        venue=venue,
        dataset=dataset,
        canonical_instrument_id=canonical_id,
    )


ID_A = "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11"
ID_B = "c2c4d0e3-7a6e-4f5f-b5c9-3f7a1d4c3b22"


@pytest.mark.asyncio
async def test_supervisor_maps_distributed_canonical_demands_to_quote_pairs():
    owner = FakeOwner()
    registry = FakeRegistry((identity(ID_A), identity(ID_B)))
    supervisor = BiquoteQuoteDemandSupervisor(owner, registry)

    count = await supervisor.reconcile_once()

    assert count == 2
    assert set(owner.pairs) == {
        f"biquote:biquote:fx:indicative:{ID_A}",
        f"biquote:biquote:fx:indicative:{ID_B}",
    }
    for key, timeframes, quote_enabled in owner.pairs.values():
        assert key.source == "biquote"
        assert key.instrument in {ID_A, ID_B}
        assert key.channel == "quote"
        assert timeframes == ()
        assert quote_enabled is True


@pytest.mark.asyncio
async def test_supervisor_removes_pairs_no_longer_present_in_shared_registry():
    owner = FakeOwner()
    registry = FakeRegistry((identity(ID_A), identity(ID_B)))
    supervisor = BiquoteQuoteDemandSupervisor(owner, registry)
    await supervisor.reconcile_once()

    registry.identities = (identity(ID_B),)
    await supervisor.reconcile_once()

    assert len(owner.pairs) == 1
    assert next(iter(owner.pairs.values()))[0].instrument == ID_B


@pytest.mark.asyncio
async def test_supervisor_ignores_other_provider_identities():
    owner = FakeOwner()
    registry = FakeRegistry((identity(ID_A, provider="other-provider"),))
    supervisor = BiquoteQuoteDemandSupervisor(owner, registry)

    assert await supervisor.reconcile_once() == 0
    assert owner.pairs == {}


@pytest.mark.asyncio
async def test_supervisor_fails_closed_when_shared_demand_snapshot_is_unavailable():
    owner = FakeOwner()
    registry = FakeRegistry((identity(ID_A),))
    supervisor = BiquoteQuoteDemandSupervisor(owner, registry)
    await supervisor.reconcile_once()
    assert owner.pairs

    registry.fail = True
    with pytest.raises(RuntimeError, match="distributed demand snapshot"):
        await supervisor.reconcile_once()

    assert owner.server_master is False
    assert owner.pairs == {}
    assert supervisor.last_error_code == "ConnectionError"


@pytest.mark.asyncio
async def test_supervisor_close_drains_owner_and_is_idempotent():
    owner = FakeOwner()
    supervisor = BiquoteQuoteDemandSupervisor(owner, FakeRegistry((identity(ID_A),)))
    await supervisor.reconcile_once()

    await supervisor.close()
    await supervisor.close()

    assert owner.closed is True
    assert owner.pairs == {}


@pytest.mark.asyncio
async def test_supervisor_obeys_shared_server_master_and_stops_quote_demand_on_off():
    owner = FakeOwner()
    registry = FakeRegistry((identity(ID_A),))
    desired = {"enabled": False, "scope": "shared"}

    async def read_server_state():
        return dict(desired)

    supervisor = BiquoteQuoteDemandSupervisor(
        owner, registry, poll_interval_seconds=0.01,
        server_master_state=read_server_state, production=True,
    )
    task = asyncio.create_task(supervisor.run())
    await asyncio.sleep(0.03)
    assert owner.server_master is False
    assert owner.pairs == {}

    desired["enabled"] = True
    for _ in range(50):
        if owner.pairs:
            break
        await asyncio.sleep(0.01)
    assert owner.server_master is True
    assert len(owner.pairs) == 1

    desired["enabled"] = False
    for _ in range(50):
        if not owner.pairs:
            break
        await asyncio.sleep(0.01)
    assert owner.server_master is False
    assert owner.pairs == {}

    await supervisor.stop()
    await task


@pytest.mark.asyncio
async def test_supervisor_fails_closed_when_server_master_read_fails():
    owner = FakeOwner()

    async def unavailable():
        raise ConnectionError("redis unavailable")

    supervisor = BiquoteQuoteDemandSupervisor(
        owner, FakeRegistry((identity(ID_A),)), poll_interval_seconds=0.01,
        server_master_state=unavailable, production=True,
    )
    task = asyncio.create_task(supervisor.run())
    await asyncio.sleep(0.03)
    assert owner.server_master is False
    assert owner.pairs == {}
    await supervisor.stop()
    await task


@pytest.mark.asyncio
async def test_supervisor_does_not_reissue_unchanged_demand_on_each_poll():
    owner = FakeOwner()
    registry = FakeRegistry((identity(ID_A),))
    supervisor = BiquoteQuoteDemandSupervisor(owner, registry)

    await supervisor.reconcile_once()
    first_count = owner.set_pair_calls
    await supervisor.reconcile_once()
    await supervisor.reconcile_once()

    assert first_count == 1
    assert owner.set_pair_calls == first_count
