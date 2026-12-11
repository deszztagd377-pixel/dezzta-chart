"""Composition root for the real BIQUOTE -> Redis -> quote gateway pipeline."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable

from app.provider_demand import ProviderDemandCoordinator
from app.providers.biquote_demand import BiquoteDemandAdapter, registry_symbol_resolver
from app.providers.biquote_quote_gateway import BiquoteQuoteGateway
from app.providers.biquote_quote_owner import BiquoteQuoteDemandOwner
from app.providers.biquote_quote_relay import BiquoteQuoteRelay
from app.providers.biquote_signalr import BiquoteSignalRAdapter


@dataclass(slots=True)
class BiquoteQuoteRuntime:
    """Own the source transport, demand control, Redis relay and gateway."""

    signalr: BiquoteSignalRAdapter
    demand_adapter: BiquoteDemandAdapter
    coordinator: ProviderDemandCoordinator
    owner: BiquoteQuoteDemandOwner
    relay: BiquoteQuoteRelay
    gateway: BiquoteQuoteGateway
    _closed: bool = False

    async def close(self) -> None:
        if self._closed:
            return
        # Drain all pair leases before closing the shared upstream transport.
        await self.owner.close()
        await self.demand_adapter.close()
        self._closed = True


def create_biquote_quote_runtime(
    redis_client: Any,
    instrument_registry: Any,
    *,
    signalr: BiquoteSignalRAdapter | None = None,
    clock_ns: Callable[[], int] | None = None,
    snapshot_ttl_seconds: int = 30,
) -> BiquoteQuoteRuntime:
    """Build the production code path without opening a socket until Pair ON.

    Redis and the canonical instrument registry are injected by the host.
    Provider symbols are resolved only from time-valid registry mappings.
    """
    if redis_client is None:
        raise TypeError("redis_client is required")
    if instrument_registry is None:
        raise TypeError("instrument_registry is required")
    relay_kwargs = {"snapshot_ttl_seconds": snapshot_ttl_seconds}
    if clock_ns is not None:
        relay_kwargs["clock_ns"] = clock_ns
    relay = BiquoteQuoteRelay(redis_client, **relay_kwargs)
    upstream = signalr or BiquoteSignalRAdapter()
    resolver = registry_symbol_resolver(instrument_registry)
    demand_adapter = BiquoteDemandAdapter(
        upstream,
        symbol_for_key=resolver,
        on_tick=relay.publish,
    )
    coordinator = ProviderDemandCoordinator(demand_adapter)
    owner = BiquoteQuoteDemandOwner(coordinator)
    gateway = BiquoteQuoteGateway(relay)
    return BiquoteQuoteRuntime(
        signalr=upstream,
        demand_adapter=demand_adapter,
        coordinator=coordinator,
        owner=owner,
        relay=relay,
        gateway=gateway,
    )


__all__ = ("BiquoteQuoteRuntime", "create_biquote_quote_runtime")
