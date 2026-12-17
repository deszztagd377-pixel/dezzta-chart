import asyncio

import pytest

from app.providers.biquote_source_lifecycle import BiquoteSourceLifecycle


class FakeLease:
    heartbeat_interval_ms = 5_000

    def __init__(self, *, acquire=True, renew=True):
        self.acquire_result = acquire
        self.renew_result = renew
        self.acquired = False
        self.lost = False
        self.released = False
        self.order = []

    async def acquire(self):
        self.order.append("acquire")
        self.acquired = self.acquire_result
        return self.acquire_result

    async def renew(self):
        self.order.append("renew")
        if not self.renew_result:
            self.acquired = False
            self.lost = True
        return self.renew_result

    async def release(self):
        self.order.append("release")
        self.released = True
        self.acquired = False
        return True


class FakeSupervisor:
    def __init__(self):
        self.started = asyncio.Event()
        self.stopped = asyncio.Event()

    async def run(self):
        self.started.set()
        await self.stopped.wait()

    async def stop(self):
        self.stopped.set()


class FakeRuntime:
    def __init__(self, order, *, fail=False):
        self.order = order
        self.fail = fail
        self.closed = False

    async def close(self):
        self.order.append("runtime_close")
        if self.fail:
            raise RuntimeError("upstream stop unconfirmed")
        self.closed = True


@pytest.mark.asyncio
async def test_source_claim_is_released_only_after_runtime_shutdown():
    lease = FakeLease()
    supervisor = FakeSupervisor()
    runtime = FakeRuntime(lease.order)
    lifecycle = BiquoteSourceLifecycle(
        lease, supervisor, runtime, heartbeat_interval_seconds=1
    )

    task = asyncio.create_task(lifecycle.run())
    await supervisor.started.wait()
    await lifecycle.stop()
    await task

    assert lease.order[0] == "acquire"
    assert lease.order.index("runtime_close") < lease.order.index("release")
    assert runtime.closed
    assert lease.released
    assert lifecycle.status["closed"] is True


@pytest.mark.asyncio
async def test_source_ownership_conflict_does_not_start_or_close_runtime():
    lease = FakeLease(acquire=False)
    supervisor = FakeSupervisor()
    runtime = FakeRuntime(lease.order)
    lifecycle = BiquoteSourceLifecycle(lease, supervisor, runtime)

    with pytest.raises(RuntimeError, match="held by another replica"):
        await lifecycle.run()

    assert not supervisor.started.is_set()
    assert not runtime.closed
    assert not lease.released


@pytest.mark.asyncio
async def test_unconfirmed_runtime_shutdown_keeps_persistent_source_claim():
    lease = FakeLease()
    supervisor = FakeSupervisor()
    runtime = FakeRuntime(lease.order, fail=True)
    lifecycle = BiquoteSourceLifecycle(
        lease, supervisor, runtime, heartbeat_interval_seconds=1
    )

    task = asyncio.create_task(lifecycle.run())
    await supervisor.started.wait()
    await lifecycle.stop()
    with pytest.raises(RuntimeError, match="ownership remains reserved"):
        await task

    assert lease.acquired
    assert not lease.released


@pytest.mark.asyncio
async def test_heartbeat_loss_stops_supervisor_and_drains_runtime():
    lease = FakeLease(renew=False)
    supervisor = FakeSupervisor()
    runtime = FakeRuntime(lease.order)
    lifecycle = BiquoteSourceLifecycle(
        lease, supervisor, runtime, heartbeat_interval_seconds=0.01
    )

    await lifecycle.run()

    assert supervisor.stopped.is_set()
    assert runtime.closed
    assert lease.released
    assert lifecycle.last_error_code == "ownership_lease_lost"
