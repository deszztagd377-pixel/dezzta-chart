"""HTTP and WebSocket entry point for DEZZTA CHART.

Live and historical market-data ingestion are disconnected by default.
Provider source factories are injected explicitly. BIQUOTE quote streaming is
opt-in only through a dedicated terms-approval environment switch; credentials
never auto-enable it. Authenticated WebSocket clients can subscribe to validated
OHLCV bars or separately authorized indicative quote events.
"""
import asyncio
import hashlib
import hmac
import inspect
import json
import logging
import math
import os
import time
from uuid import uuid4
from collections import deque
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Header, HTTPException, Path as ApiPath, Query, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictStr
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from app.config import Settings, websocket_timeframe_allowed
from app.ohlcv_redis_config import validate_ohlcv_runtime_binding
from app.observability import RequestMetrics, WebSocketMetrics, WebSocketMetricsMiddleware
from app.metrics_collector import SQLiteMetricsCollector
from app.coverage_store import SQLiteCoverageTracker
from app.ingest import OhlcvIngestionService
from app.instruments import InstrumentCatalog
from app.instrument_registry import SQLiteInstrumentRegistry
from app.alert_store import SQLitePriceAlertStore
from app.alert_delivery import run_alert_delivery_batch
from app.alert_operations import LocalAlertReporter
from app.incident_store import SQLiteIncidentStore
from app.alert_device_store import AlertDeviceQuotaExceeded, SQLiteAlertDeviceStore
from app.alert_fcm_process import build_isolated_alert_event_sender
from app.entitlements import SQLiteInstrumentEntitlementStore
from app.identity import (
    FirebaseIdentityVerifier,
    IdentityProviderUnavailable,
    IdentityVerificationError,
    VerifiedPrincipal,
)
from app.ohlcv import (
    BUCKET_POLICY_CME_SESSION_V1,
    SUPPORTED_BUCKET_POLICIES,
    InvalidOhlcvBar,
    OhlcvPipeline,
    bucket_policy_for_timeframe,
    bucket_start_ns,
    decimal_to_string,
)
from app.provider import ProviderManager
from app.websocket_provider_lease import RedisProviderOwnershipLease
from app.provider_demand import (
    InMemoryOfflineProviderAdapter,
    ProviderDemandCoordinator,
    ProviderDemandKey,
)
from app.databento_definition_sync import DatabentoDefinitionSynchronizer
from app.ohlcv_stream import (OhlcvStreamHub, OhlcvStreamResnapshotRequired, attest_ohlcv_stream_event)
from app.ohlcv_ack_session import OhlcvAckEventLedger, OhlcvAckProtocolError
from app.ohlcv_consumer_receipts import OhlcvConsumerReceiptError, SQLiteOhlcvConsumerReceiptStore
from app.ohlcv_redis_ack_lease import (
    OhlcvAckConsumerLeaseError,
    OhlcvAckConsumerLeaseLost,
    RedisOhlcvAckConsumerLease,
)
from app.ohlcv_store import SQLiteOhlcvReplicaStore, SQLiteOhlcvStore
from app.ohlcv_event_loop import EventLoopCallbackDispatcher
from app.ohlcv_redis_worker import RedisOhlcvGatewayWorker
from app.ohlcv_redis_publisher import PublisherResnapshotRequired
from app.ohlcv_redis_replay import replay_replica_history
from app.ohlcv_replica_bridge import (
    forward_replica_event,
    hydrate_replica_pipeline,
    subscribe_replica_snapshot,
)
from app.symbology import InstrumentResolver
from app.shared_guard import RedisSharedGuard
from app.websocket_server_control import InMemoryWebSocketServerControl
from app.websocket_pair_demand import (
    PairDemandIdentity,
    PairDemandLease,
    PairDemandUnavailable,
    RedisPairDemandRegistry,
)
from app.ohlcv_ticket_identity import normalize_ohlcv_ticket_identity
from app.biquote_ticket_identity import BIQUOTE_QUOTE_TICKET_PURPOSE
from app.providers.biquote_quote_access import (
    BiquoteQuoteAccessDenied,
    list_authorized_biquote_instruments,
    resolve_biquote_quote_access,
)
from app.providers.biquote_quote_supervisor import BiquoteQuoteDemandSupervisor
from app.providers.biquote_source_lifecycle import BiquoteSourceLifecycle
from app.providers.biquote_quote_websocket import create_biquote_quote_router
from app.websocket_tickets import InMemoryWebSocketTicketStore, WEBSOCKET_TICKET_PURPOSE, WEBSOCKET_TICKET_TTL_SECONDS
from app.session_calendar_runtime import (
    build_provider_session_bar_validator,
    load_session_calendar_runtime,
)


WEBSOCKET_AUTHORIZATION_RECHECK_SECONDS = 60.0
WEBSOCKET_PING_WINDOW_SECONDS = 10.0
WEBSOCKET_MAX_PINGS_PER_WINDOW = 20
MAX_WEBSOCKET_RAW_SYMBOL_LENGTH = 128
MAX_WEBSOCKET_TIMEFRAME_LENGTH = 16
MAX_WEBSOCKET_CANONICAL_ID_LENGTH = 36
MAX_WEBSOCKET_PROVIDER_LENGTH = 32
MAX_WEBSOCKET_DATASET_LENGTH = 64
MAX_OHLCV_RESPONSE_BARS = 5_000
MAX_WEBSOCKET_REPLAY_EVENTS = 10_000
MAX_SQLITE_CURSOR = (1 << 63) - 1
MAX_NANOSECOND_TIMESTAMP = (1 << 63) - 1
WEBSOCKET_SERVER_CONTROL_POLL_SECONDS = 10.0
WEBSOCKET_SERVER_CONTROL_ACK_TIMEOUT_SECONDS = 12.0
WEBSOCKET_PROVIDER_LEASE_HEARTBEAT_MAX_SECONDS = 15.0


def _websocket_server_control_allows_provider_start(
    state: object,
    *,
    production: bool,
) -> bool:
    """Fail closed unless the desired state is enabled and production state is shared."""
    if not isinstance(state, dict) or state.get("enabled") is not True:
        return False
    return not production or state.get("scope") == "shared"


def _biquote_source_shutdown_confirmed(runtime: object | None) -> bool:
    """Require confirmed local owner, demand and SignalR transport drain."""
    if runtime is None:
        return True
    owner_status = getattr(getattr(runtime, "owner", None), "status", None)
    signalr_status = getattr(getattr(runtime, "signalr", None), "status", None)
    return (
        isinstance(owner_status, dict)
        and owner_status.get("serverMasterEnabled") is False
        and owner_status.get("activePairLeaseCount") == 0
        and owner_status.get("reconciliationInProgressCount") == 0
        and isinstance(signalr_status, dict)
        and signalr_status.get("connected") is False
        and signalr_status.get("workerRunning") is False
        and signalr_status.get("activeSymbolCount") == 0
        and signalr_status.get("wireSymbolCount") == 0
    )


def _production_websocket_gateway_readiness(
    app_env: str,
    replica_runtime_factory: object | None,
    replica_worker: object | None,
) -> tuple[bool, str]:
    """Only a running Redis-stream replica may serve production client sockets."""
    if app_env.strip().lower() != "production":
        return True, "not_production"
    if replica_runtime_factory is None:
        return False, "not_configured"
    worker_state = (
        replica_worker.state.get("state")
        if replica_worker is not None
        else "not_started"
    )
    return worker_state == "running", str(worker_state)


def _websocket_provider_lease_heartbeat_interval_seconds(heartbeat_interval_ms: int) -> float:
    """Return the configured ownership revalidation cadence, capped for responsiveness.

    The persistent provider claim has no TTL. This interval is a heartbeat cadence,
    not a lease lifetime and not an expiry-renewal schedule.
    """
    if type(heartbeat_interval_ms) is not int or not 5_000 <= heartbeat_interval_ms <= 120_000:
        raise ValueError(
            "Provider ownership heartbeat interval must be an integer from 5000 to 120000 ms."
        )
    maximum = WEBSOCKET_PROVIDER_LEASE_HEARTBEAT_MAX_SECONDS
    if isinstance(maximum, bool) or not isinstance(maximum, (int, float)):
        raise ValueError("Provider lease heartbeat maximum must be a positive number.")
    maximum = float(maximum)
    if not math.isfinite(maximum) or maximum <= 0:
        raise ValueError("Provider lease heartbeat maximum must be a positive number.")
    return min(heartbeat_interval_ms / 3000.0, maximum)


def _websocket_lease_refresh_interval_seconds(
    connection_id: str,
    lease_ttl_seconds: float,
) -> float:
    """Stable per-connection refresh cadence, strictly below half the lease TTL."""
    if not isinstance(connection_id, str) or not connection_id.strip():
        raise ValueError("connection_id must be a non-empty string.")
    if isinstance(lease_ttl_seconds, bool) or not isinstance(lease_ttl_seconds, (int, float)):
        raise ValueError("lease_ttl_seconds must be a finite positive number.")
    try:
        ttl = float(lease_ttl_seconds)
    except (OverflowError, TypeError, ValueError) as exc:
        raise ValueError("lease_ttl_seconds must be a finite positive number.") from exc
    if not math.isfinite(ttl) or ttl <= 0:
        raise ValueError("lease_ttl_seconds must be a finite positive number.")
    base_interval = ttl / 3.0
    max_jitter = base_interval / 3.0
    digest = hashlib.sha256(
        f"dezzta-websocket-lease-refresh-v1:capacity:{connection_id}".encode("utf-8")
    ).digest()
    jitter_fraction = int.from_bytes(digest[:8], "big") / ((1 << 64) - 1)
    return base_interval + max_jitter * jitter_fraction


def _websocket_lease_deadline_from_start(
    started_at: float,
    lease_ttl_seconds: float,
    safety_margin_seconds: float,
) -> float:
    """Calculate a conservative deadline from request start, not response time."""
    values = (started_at, lease_ttl_seconds, safety_margin_seconds)
    if any(isinstance(value, bool) or not isinstance(value, (int, float)) for value in values):
        raise ValueError("WebSocket lease deadline inputs must be finite numbers.")
    try:
        started, ttl, margin = (float(value) for value in values)
    except (OverflowError, TypeError, ValueError) as exc:
        raise ValueError("WebSocket lease deadline inputs must be finite numbers.") from exc
    if not all(math.isfinite(value) for value in (started, ttl, margin)):
        raise ValueError("WebSocket lease deadline inputs must be finite numbers.")
    if ttl <= 0 or margin < 0 or margin >= ttl:
        raise ValueError("WebSocket lease TTL and safety margin are invalid.")
    return started + ttl - margin





def _websocket_lease_next_refresh_at(
    completed_at: float,
    lease_deadline: float,
    preferred_interval_seconds: float,
) -> float:
    """Schedule renewal after completion but before half the remaining lease."""
    values = (completed_at, lease_deadline, preferred_interval_seconds)
    if any(isinstance(value, bool) or not isinstance(value, (int, float)) for value in values):
        raise ValueError("WebSocket refresh scheduling inputs must be finite numbers.")
    try:
        completed, deadline, preferred = (float(value) for value in values)
    except (OverflowError, TypeError, ValueError) as exc:
        raise ValueError("WebSocket refresh scheduling inputs must be finite numbers.") from exc
    if not all(math.isfinite(value) for value in (completed, deadline, preferred)):
        raise ValueError("WebSocket refresh scheduling inputs must be finite numbers.")
    remaining = deadline - completed
    if remaining <= 0 or preferred <= 0:
        raise ValueError("WebSocket refresh must be scheduled before lease expiry.")
    next_refresh = completed + min(preferred, remaining / 2.0)
    if next_refresh <= completed or next_refresh >= deadline:
        raise ValueError("WebSocket refresh deadline is below monotonic clock precision.")
    return next_refresh


class WebSocketServerControlRequest(BaseModel):
    """Strict owner-only switch mutation; extra client fields are rejected."""

    model_config = ConfigDict(extra="forbid")

    enabled: StrictBool


class AlertDeviceRegistrationRequest(BaseModel):
    """Strict client payload; account ownership is never client-selectable."""

    model_config = ConfigDict(extra="forbid")

    installation_id: StrictStr = Field(min_length=1, max_length=128)
    fcm_token: StrictStr = Field(min_length=1, max_length=4096)


def _is_after_replay_boundary(cursor: object, boundary: int) -> bool:
    """Keep only live notifications newer than a completed durable replay.

    Queue cursors are decimal strings on the wire. Accept integers too for
    focused tests; preserve unknown shapes conservatively.
    """
    if isinstance(cursor, int) and not isinstance(cursor, bool):
        return cursor > boundary
    if isinstance(cursor, str) and cursor.isascii() and cursor.isdigit():
        return int(cursor) > boundary
    return True

def _allow_websocket_ping(ping_timestamps: deque[float], now: float) -> bool:
    cutoff = now - WEBSOCKET_PING_WINDOW_SECONDS
    while ping_timestamps and ping_timestamps[0] <= cutoff:
        ping_timestamps.popleft()
    if len(ping_timestamps) >= WEBSOCKET_MAX_PINGS_PER_WINDOW:
        return False
    ping_timestamps.append(now)
    return True


def _parse_ns(value: str | None, name: str) -> int | None:
    if value is None:
        return None
    if not value.isdigit():
        raise HTTPException(status_code=422, detail=f"{name} must be a non-negative integer of nanoseconds.")
    timestamp_ns = int(value)
    if timestamp_ns > MAX_NANOSECOND_TIMESTAMP:
        raise HTTPException(
            status_code=422,
            detail=f"{name} exceeds the supported signed 64-bit nanosecond range.",
        )
    return timestamp_ns


def _calendar_identity_matches(
    instrument,
    *,
    timeframe: str,
    bucket_policy: str,
    calendar_id: str,
    calendar_version: str,
    calendar_registry,
) -> bool:
    """Require an exact loaded calendar release for CME series identity."""
    if bucket_policy != BUCKET_POLICY_CME_SESSION_V1:
        return not calendar_id and not calendar_version
    if (
        timeframe not in {"1d", "1w", "1M", "3M"}
        or instrument.asset_class != "future"
        or instrument.instrument_type != "future"
        or not instrument.session_calendar_id
        or calendar_id != instrument.session_calendar_id
        or not calendar_version
    ):
        return False
    return calendar_registry.get(calendar_id, calendar_version) is not None


def create_app(
    settings: Settings | None = None,
    *,
    live_source_factory=None,
    historical_source_factory=None,
    shared_guard=None,
    replica_runtime_factory=None,
    publisher_runtime_factory=None,
    biquote_quote_runtime_factory=None,
    biquote_quote_source_approved: bool = False,
) -> FastAPI:
    if replica_runtime_factory is not None and not callable(replica_runtime_factory):
        raise TypeError("replica_runtime_factory must be callable when provided.")
    if publisher_runtime_factory is not None and not callable(publisher_runtime_factory):
        raise TypeError("publisher_runtime_factory must be callable when provided.")
    if biquote_quote_runtime_factory is not None and not callable(biquote_quote_runtime_factory):
        raise TypeError("biquote_quote_runtime_factory must be callable when provided.")
    if type(biquote_quote_source_approved) is not bool:
        raise TypeError("biquote_quote_source_approved must be a boolean.")
    if biquote_quote_source_approved and biquote_quote_runtime_factory is None:
        from app.providers.biquote_runtime import create_biquote_quote_runtime
        biquote_quote_runtime_factory = create_biquote_quote_runtime
    if replica_runtime_factory is not None and publisher_runtime_factory is not None:
        raise ValueError("Source publisher and gateway replica runtimes must use separate app roles.")
    config = settings or Settings.from_environment()
    # Enforce the provider cost/licensing boundary before any optional relay
    # infrastructure validation or initialization can run.
    if config.app_env.strip().lower() == "production" and (
        live_source_factory is not None or historical_source_factory is not None
    ):
        raise ValueError(
            "Production market-data providers are blocked until a source is "
            "explicitly approved for permanent zero-cost use and application "
            "display/redistribution rights."
        )
    validate_ohlcv_runtime_binding(
        os.environ,
        publisher_runtime_factory=publisher_runtime_factory,
        replica_runtime_factory=replica_runtime_factory,
    )
    if config.app_env.strip().lower() == "production" and (
        biquote_quote_runtime_factory is not None and not biquote_quote_source_approved
    ):
        raise ValueError(
            "Production BIQUOTE quote source is blocked until zero-cost use and "
            "application display rights are explicitly approved."
        )
    websocket_server_instance_id = uuid4().hex
    request_metrics = RequestMetrics()
    websocket_metrics = WebSocketMetrics()
    metrics_collector = SQLiteMetricsCollector(config.observability_metrics_db_path) if config.observability_metrics_token else None
    metrics_worker_id = uuid4().hex
    if shared_guard is None and config.redis_url:
        shared_guard = RedisSharedGuard(
            config.redis_url,
            http_per_client_per_minute=config.http_rate_limit_per_client,
            http_global_per_minute=config.http_rate_limit_global,
            websocket_global_limit=config.websocket_connection_limit_global,
            websocket_per_account_limit=config.websocket_connection_limit_per_account,
            websocket_lease_seconds=config.websocket_lease_seconds,
            redis_tls_ca_certs=config.redis_tls_ca_certs,
        )
    websocket_ticket_store = shared_guard if shared_guard is not None else InMemoryWebSocketTicketStore()
    server_control_methods = (
        "ensure_websocket_server_state",
        "get_websocket_server_state",
        "set_websocket_server_enabled",
    )
    has_shared_server_control = shared_guard is not None and all(
        callable(getattr(shared_guard, method, None)) for method in server_control_methods
    )
    if config.app_env.strip().lower() == "production" and not has_shared_server_control:
        raise ValueError("Production WebSocket Server Master requires the shared Redis control store.")
    websocket_server_control = (
        shared_guard
        if has_shared_server_control
        else InMemoryWebSocketServerControl(
            enabled=config.app_env.strip().lower() != "production"
        )
    )
    ack_redis_client = getattr(shared_guard, "redis_client", None)
    if config.websocket_consumer_ack_enabled and ack_redis_client is None:
        raise ValueError("WebSocket consumer ACK requires the shared Redis security client.")
    ack_receipt_store = (
        SQLiteOhlcvConsumerReceiptStore(config.instrument_registry_db_path)
        if config.websocket_consumer_ack_enabled
        else None
    )
    max_ohlcv_response_bars = min(
        max(1, config.ohlcv_max_response_bars),
        MAX_OHLCV_RESPONSE_BARS,
    )
    catalog = InstrumentCatalog(config.allowed_roots)
    instrument_registry = SQLiteInstrumentRegistry(config.instrument_registry_db_path)
    # Durable alert storage is initialized, but no public alert routes are
    # enabled until Firebase identity and instrument entitlements are verified.
    price_alert_store = SQLitePriceAlertStore(config.instrument_registry_db_path)
    incident_store = SQLiteIncidentStore(config.instrument_registry_db_path)
    # Device-token persistence is opt-in and requires an owner-injected key.
    # Delivery worker is separately opt-in and is started only in lifespan.
    alert_device_store = (
        SQLiteAlertDeviceStore(
            config.instrument_registry_db_path,
            encryption_key=config.alert_device_encryption_key,
        )
        if config.alert_device_store_enabled
        else None
    )
    instrument_entitlements = SQLiteInstrumentEntitlementStore(config.instrument_registry_db_path)
    identity_verifier = FirebaseIdentityVerifier(config.firebase_project_id)
    ohlcv_pipeline = OhlcvPipeline()
    resolver = InstrumentResolver()
    stream_hub = OhlcvStreamHub()
    # This adapter is intentionally local-only and is acquired solely by the
    # explicitly named offline-fixture WebSocket series. It performs no I/O.
    offline_provider_adapter = InMemoryOfflineProviderAdapter()
    provider_demand_coordinator = ProviderDemandCoordinator(offline_provider_adapter)
    # Pair demand is a shared control-plane lease. A validated, authenticated
    # socket owns one lease; multiple timeframes/consumers for the same
    # canonical provider+venue+dataset+instrument count as one active pair.
    # Pair-demand protection requires the Redis scripting capability used
    # by its atomic lease operations. Test doubles and degraded guards may not
    # expose it; keep the registry unavailable in that case so production
    # subscriptions fail closed at the existing admission check below.
    pair_demand_redis_client = getattr(shared_guard, "redis_client", None)
    pair_demand_registry = (
        RedisPairDemandRegistry(
            pair_demand_redis_client,
            ttl_ms=max(15_000, min(120_000, config.websocket_lease_seconds * 1000)),
        )
        if callable(getattr(pair_demand_redis_client, "eval", None)) else None
    )
    if biquote_quote_runtime_factory is not None and (
        pair_demand_registry is None or shared_guard is None
    ):
        raise ValueError(
            "BIQUOTE quote runtime requires shared Redis ticket, capacity and pair-demand protection."
        )
    ohlcv_store = SQLiteOhlcvStore(config.instrument_registry_db_path)
    publisher_wakeup = asyncio.Event()
    publisher_event_loop = None
    publisher_status = {
        "enabled": publisher_runtime_factory is not None,
        "state": "disabled" if publisher_runtime_factory is None else "not_started",
        "last_batch": None,
        "last_error_code": None,
    }

    def publish_persisted_bar(bar) -> None:
        # Resolve the exact revision: derived-timeframe persistence may occur
        # before the source bar's notification callback.
        event = ohlcv_store.outbox_event_for_bar(bar)
        if event is None:
            raise RuntimeError("Persisted OHLCV outbox event is missing.")
        stream_hub.publish(
            bar,
            durable_cursor=event["cursor"],
            durable_event_id=event["eventId"],
        )
        # Provider callbacks may originate outside the ASGI event-loop thread.
        if publisher_event_loop is not None:
            publisher_event_loop.call_soon_threadsafe(publisher_wakeup.set)

    coverage_tracker = SQLiteCoverageTracker(config.instrument_registry_db_path)
    session_calendar_registry, session_calendar_status = load_session_calendar_runtime(
        artifact_path=config.session_calendar_artifact_path,
        expected_sha256=config.session_calendar_sha256,
        expected_version=config.session_calendar_version,
        releases=config.session_calendar_releases,
    )
    session_bar_validator = build_provider_session_bar_validator(
        instrument_registry,
        session_calendar_registry,
        calendar_version=config.session_calendar_version,
        calendar_versions={
            item["calendar_id"]: item["version"]
            for item in session_calendar_status.get("releases", ())
        },
    )
    ingestion = OhlcvIngestionService(
        pipeline=ohlcv_pipeline, resolver=resolver, coverage=coverage_tracker,
        dataset=config.databento_dataset, queue_max=config.ohlcv_queue_max,
        on_bar_applied=publish_persisted_bar,
        persistence=ohlcv_store,
        bar_validator=session_bar_validator,
        session_calendars=session_calendar_registry,
    )
    # ZERO COST boundary: environment credentials must never auto-activate a
    # paid market-data SDK. A source factory may only be injected explicitly
    # after its permanent-zero-cost terms and application display rights pass review.
    definition_sync = DatabentoDefinitionSynchronizer(
        config.instrument_registry_db_path,
        instrument_registry,
        catalog,
        resolver,
        provider="databento",
        dataset=config.databento_dataset,
    )
    provider = ProviderManager(
        config, ingestion, catalog,
        live_factory=live_source_factory,
        historical_factory=historical_source_factory,
        definition_sync=definition_sync,
    )

    # Replica mode is strictly opt-in through an owner-injected runtime factory.
    # Without it, the existing source-SQLite/provider mode remains unchanged.
    replica_worker = None

    def current_websocket_feed_state() -> str:
        if replica_worker is None:
            return provider.state
        worker_state = replica_worker.state.get("state")
        if worker_state in {"starting", "running"}:
            return "connected"
        if worker_state in {"degraded", "resnapshot_required", "stopping"}:
            return "degraded"
        return "disconnected"

    alert_delivery_status = {
        "enabled": config.alert_delivery_worker_enabled,
        "state": "disabled" if not config.alert_delivery_worker_enabled else "not_started",
        "last_batch": None,
        "last_error_code": None,
    }

    # Local operator alerts are emitted to the application logger only. No
    # external notification provider is required for this operational signal.
    alert_reporter = LocalAlertReporter(
        logging.getLogger("dezzta.alert_operations"), incident_store=incident_store
    )
    incident_logger = logging.getLogger("dezzta.incidents")
    websocket_control_wakeup = asyncio.Event()
    websocket_connections: set[WebSocket] = set()

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        nonlocal replica_worker, publisher_event_loop
        worker_stop = asyncio.Event()
        worker_task = None
        demand_recovery_task = None
        incident_task = None
        metrics_task = None
        publisher_task = None
        publisher_instance = None
        publisher_redis_client = None
        provider_started = False
        websocket_control_task = None
        provider_lifecycle_lock = asyncio.Lock()
        # Redis lease mutations can be initiated by both the lifecycle poller and
        # the independent heartbeat. Serialize those network operations without
        # holding this lock across provider.start(), so slow SDK startup never
        # blocks heartbeat renewal.
        provider_lease_operation_lock = asyncio.Lock()
        provider_lifecycle_ready = asyncio.Event()
        replica_redis_client = None
        ownership_lease = None
        provider_ownership_lease = None
        provider_lease_heartbeat_task = None
        provider_lease_heartbeat_stop = asyncio.Event()
        provider_lease_heartbeat_wakeup = asyncio.Event()
        biquote_runtime = None
        biquote_source_lifecycle = None
        biquote_source_task = None
        biquote_source_status = {
            "enabled": biquote_quote_runtime_factory is not None,
            "state": "disabled" if biquote_quote_runtime_factory is None else "not_started",
            "last_error_code": None,
        }

        async def biquote_source_runner() -> None:
            run_task = asyncio.create_task(
                biquote_source_lifecycle.run(),
                name="dezzta-biquote-source-lifecycle",
            )
            try:
                while not run_task.done():
                    if biquote_source_lifecycle.status.get("ownership_acquired"):
                        biquote_source_status.update({
                            "state": "running",
                            "last_error_code": None,
                        })
                    await asyncio.sleep(0.25)
                await run_task
                biquote_source_status.update({"state": "stopped", "last_error_code": None})
            except Exception as exc:
                biquote_source_status.update({
                    "state": "degraded",
                    "last_error_code": type(exc).__name__[:64],
                })
                try:
                    if biquote_runtime is not None:
                        await biquote_runtime.close()
                except Exception as close_exc:
                    biquote_source_status.update({
                        "state": "shutdown_unconfirmed",
                        "last_error_code": type(close_exc).__name__[:64],
                    })
                logging.getLogger("dezzta.biquote.source").error(
                    "BIQUOTE source lifecycle stopped safely (%s).",
                    type(exc).__name__,
                )

        async def provider_lease_heartbeat_loop() -> None:
            """Renew the upstream-owner lease independently of the control poller."""
            logger = logging.getLogger("dezzta.websocket_provider_lease")
            while not provider_lease_heartbeat_stop.is_set():
                lease = provider_ownership_lease
                if lease is None or not lease.acquired:
                    try:
                        await asyncio.wait_for(
                            provider_lease_heartbeat_wakeup.wait(), timeout=0.25
                        )
                    except asyncio.TimeoutError:
                        pass
                    provider_lease_heartbeat_wakeup.clear()
                    continue
                interval = _websocket_provider_lease_heartbeat_interval_seconds(
                    lease.heartbeat_interval_ms
                )
                try:
                    await asyncio.wait_for(
                        provider_lease_heartbeat_stop.wait(), timeout=interval
                    )
                    return
                except asyncio.TimeoutError:
                    pass
                if lease is not provider_ownership_lease or not lease.acquired:
                    continue
                try:
                    async with provider_lease_operation_lock:
                        if lease is not provider_ownership_lease or not lease.acquired:
                            continue
                        renewed = await lease.renew()
                except Exception as exc:
                    # A Redis timeout makes ownership uncertain. Fail closed and
                    # wake lifecycle reconciliation; never keep a stale ON lease.
                    lease.mark_lost()
                    websocket_control_wakeup.set()
                    logger.error(
                        "Provider ownership heartbeat lost Redis confirmation (%s).",
                        type(exc).__name__,
                    )
                    continue
                if not renewed:
                    websocket_control_wakeup.set()
                    logger.error("Provider ownership heartbeat could not renew its lease.")

        async def reconcile_provider_lifecycle(enabled: bool) -> None:
            """Make the shared Server Master state authoritative for upstream lifecycle."""
            nonlocal provider_started, provider_ownership_lease
            if replica_runtime_factory is not None:
                return
            async with provider_lifecycle_lock:
                status = provider.status()
                production = config.app_env.strip().lower() == "production"
                async def refresh_production_start_permission() -> bool:
                    nonlocal enabled
                    if not production or not enabled:
                        return enabled
                    # Revalidate after lease acquisition as well as before it. The
                    # Redis owner claim can take time; a Server Master OFF transition
                    # during that interval must not authorize a stale provider start.
                    try:
                        latest_server_state = await websocket_server_control.get_websocket_server_state()
                        enabled = _websocket_server_control_allows_provider_start(
                            latest_server_state,
                            production=True,
                        )
                    except Exception:
                        enabled = False
                    return enabled

                await refresh_production_start_permission()
                if (
                    production
                    and provider_ownership_lease is not None
                    and provider_ownership_lease.lost
                ):
                    if (
                        provider_started
                        or not isinstance(status, dict)
                        or status.get("state") != "disconnected"
                        or status.get("detail") == "source_stop_unconfirmed"
                    ):
                        await provider.stop()
                        provider_started = False
                        status = provider.status()
                    if (
                        not isinstance(status, dict)
                        or status.get("state") != "disconnected"
                        or status.get("detail") == "source_stop_unconfirmed"
                    ):
                        return
                    # The persistent claim is released only after the upstream
                    # stop has been confirmed. If Redis is still unavailable,
                    # keep the claim and fail closed rather than admit a successor.
                    async with provider_lease_operation_lock:
                        released = await provider_ownership_lease.release()
                    if not released:
                        return
                    provider_ownership_lease = None
                if production:
                    if shared_guard is None:
                        enabled = False
                    else:
                        if provider_ownership_lease is None:
                            provider_ownership_lease = RedisProviderOwnershipLease(
                                shared_guard.redis_client,
                                owner_name="production-upstream-provider",
                                heartbeat_interval_ms=45_000,
                            )
                        try:
                            async with provider_lease_operation_lock:
                                owns_provider = (
                                    await provider_ownership_lease.renew()
                                    if provider_ownership_lease.acquired
                                    else await provider_ownership_lease.acquire()
                                )
                        except Exception:
                            if provider_started or (
                                isinstance(status, dict)
                                and status.get("detail") == "source_stop_unconfirmed"
                            ):
                                await provider.stop()
                                provider_started = False
                            raise
                        if owns_provider:
                            # Wake only the independent heartbeat. This control
                            # loop is already reconciling the current desired state;
                            # waking itself here creates a tight poll/reconcile loop.
                            provider_lease_heartbeat_wakeup.set()
                        if not owns_provider:
                            if provider_started or (
                                isinstance(status, dict)
                                and status.get("detail") == "source_stop_unconfirmed"
                            ):
                                await provider.stop()
                                provider_started = False
                            return
                stop_unconfirmed = (
                    isinstance(status, dict)
                    and status.get("detail") == "source_stop_unconfirmed"
                )
                if stop_unconfirmed:
                    # Retry shutdown even when start() never returned and the
                    # local provider_started flag is still false.
                    await provider.stop()
                    provider_started = False
                    status = provider.status()
                    if (
                        isinstance(status, dict)
                        and status.get("detail") == "source_stop_unconfirmed"
                    ):
                        return
                    stop_unconfirmed = False
                    if enabled and await refresh_production_start_permission():
                        await provider.start()
                        provider_started = True
                        return
                if enabled and not provider_started:
                    # This is the final shared-state read before opening the
                    # upstream socket, after lifecycle lock and ownership claim.
                    if await refresh_production_start_permission():
                        await provider.start()
                        provider_started = True
                elif not enabled and (
                    provider_started or stop_unconfirmed
                ):
                    # Retain ownership until the upstream SDK confirms shutdown.
                    await provider.stop()
                    provider_started = False
                if (
                    not enabled
                    and provider_ownership_lease is not None
                    and provider_ownership_lease.acquired
                ):
                    final_status = provider.status()
                    if (
                        isinstance(final_status, dict)
                        and final_status.get("detail") != "source_stop_unconfirmed"
                        and final_status.get("state") == "disconnected"
                    ):
                        async with provider_lease_operation_lock:
                            released = await provider_ownership_lease.release()
                        if released:
                            provider_ownership_lease = None
                        else:
                            return

        async def websocket_server_control_loop() -> None:
            """Poll once per process, drain sockets, then reconcile provider state."""
            while not worker_stop.is_set():
                if not provider_lifecycle_ready.is_set():
                    try:
                        await asyncio.wait_for(provider_lifecycle_ready.wait(), timeout=0.1)
                    except asyncio.TimeoutError:
                        pass
                    continue
                # Clear before reading shared state. A concurrent owner write after
                # this point leaves the event set and wakes this process immediately.
                websocket_control_wakeup.clear()
                state = None
                try:
                    state = await websocket_server_control.get_websocket_server_state()
                    enabled = _websocket_server_control_allows_provider_start(
                        state,
                        production=config.app_env.strip().lower() == "production",
                    )
                except Exception:
                    # Loss of the shared control plane must close the gateway and
                    # stop any local upstream; never preserve a stale ON decision.
                    enabled = False
                if not enabled:
                    for connection in tuple(websocket_connections):
                        try:
                            await connection.close(
                                code=1012,
                                reason="WebSocket server disabled or control unavailable",
                            )
                        except Exception:
                            pass
                lifecycle_confirmed = False
                try:
                    await reconcile_provider_lifecycle(enabled)
                    lifecycle_confirmed = True
                except Exception as exc:
                    logging.getLogger("dezzta.websocket_control").error(
                        "Provider lifecycle reconciliation is pending (%s).",
                        type(exc).__name__,
                    )
                heartbeat = getattr(shared_guard, "heartbeat_websocket_server_instance", None)
                if (
                    lifecycle_confirmed
                    and isinstance(state, dict)
                    and type(state.get("revision")) is int
                    and callable(heartbeat)
                ):
                    provider_status = provider.status()
                    provider_stopped = (
                        not enabled
                        and not provider_started
                        and isinstance(provider_status, dict)
                        and provider_status.get("state") == "disconnected"
                        and provider_status.get("detail") != "source_stop_unconfirmed"
                        and _biquote_source_shutdown_confirmed(biquote_runtime)
                        and not websocket_connections
                    )
                    try:
                        await heartbeat(
                            websocket_server_instance_id,
                            state["revision"],
                            ack_revision=state["revision"] if provider_stopped else None,
                            provider_stopped=provider_stopped,
                        )
                    except Exception as exc:
                        logging.getLogger("dezzta.websocket_control").error(
                            "WebSocket replica acknowledgement could not be persisted (%s).",
                            type(exc).__name__,
                        )
                try:
                    await asyncio.wait_for(
                        websocket_control_wakeup.wait(),
                        timeout=WEBSOCKET_SERVER_CONTROL_POLL_SECONDS,
                    )
                except asyncio.TimeoutError:
                    pass

        try:
            if shared_guard is not None:
                await shared_guard.start()
            await websocket_server_control.ensure_websocket_server_state(
                default_enabled=config.app_env.strip().lower() != "production"
            )
            if biquote_quote_runtime_factory is not None:
                biquote_runtime = biquote_quote_runtime_factory(
                    shared_guard.redis_client,
                    instrument_registry,
                )
                if inspect.isawaitable(biquote_runtime):
                    biquote_runtime = await biquote_runtime
                if (
                    biquote_runtime is None
                    or not callable(getattr(biquote_runtime, "close", None))
                    or not callable(getattr(getattr(biquote_runtime, "owner", None), "set_pair", None))
                    or not callable(getattr(getattr(biquote_runtime, "gateway", None), "stream", None))
                ):
                    raise RuntimeError("BIQUOTE runtime factory returned an incompatible runtime.")
                biquote_supervisor = BiquoteQuoteDemandSupervisor(
                    biquote_runtime.owner,
                    pair_demand_registry,
                    server_master_state=websocket_server_control.get_websocket_server_state,
                    production=config.app_env.strip().lower() == "production",
                )
                biquote_lease = RedisProviderOwnershipLease(
                    shared_guard.redis_client,
                    owner_name="production-biquote-quote-source",
                    heartbeat_interval_ms=45_000,
                )
                biquote_source_lifecycle = BiquoteSourceLifecycle(
                    biquote_lease,
                    biquote_supervisor,
                    biquote_runtime,
                )
                application.state.biquote_quote_runtime = biquote_runtime
                application.state.biquote_quote_status = biquote_source_status
                application.include_router(create_biquote_quote_router(
                    gateway=biquote_runtime.gateway,
                    ticket_store=websocket_ticket_store,
                    server_control=websocket_server_control,
                    pair_demand_registry=pair_demand_registry,
                    instrument_registry=instrument_registry,
                    instrument_entitlements=instrument_entitlements,
                    shared_guard=shared_guard,
                    allowed_origins=config.cors_allowed_origins,
                    production=config.app_env.strip().lower() == "production",
                    active_connections=websocket_connections,
                    lease_seconds=config.websocket_lease_seconds,
                ))
                biquote_source_status.update({"state": "starting", "last_error_code": None})
                biquote_source_task = asyncio.create_task(
                    biquote_source_runner(),
                    name="dezzta-biquote-source-owner",
                )
            websocket_control_task = asyncio.create_task(
                websocket_server_control_loop(),
                name="dezzta-websocket-server-control",
            )
            if config.app_env.strip().lower() == "production" and shared_guard is not None:
                provider_lease_heartbeat_task = asyncio.create_task(
                    provider_lease_heartbeat_loop(),
                    name="dezzta-websocket-provider-lease-heartbeat",
                )
            if publisher_runtime_factory is not None:
                runtime = publisher_runtime_factory(ohlcv_store)
                if inspect.isawaitable(runtime):
                    runtime = await runtime
                if not isinstance(runtime, dict):
                    raise RuntimeError("Publisher runtime factory must return a mapping.")
                publisher_instance = runtime.get("publisher")
                publisher_redis_client = runtime.get("redis_client")
                publisher_stream_key = runtime.get("stream_key")
                appender = getattr(publisher_instance, "appender", None)
                checkpoint = getattr(publisher_instance, "checkpoint", None)
                if (
                    not callable(getattr(publisher_instance, "publish_available", None))
                    or publisher_redis_client is None
                    or not isinstance(publisher_stream_key, str)
                    or not publisher_stream_key.strip()
                    or getattr(publisher_instance, "source_store", None) is not ohlcv_store
                    or getattr(checkpoint, "source_store", None) is not ohlcv_store
                    or getattr(checkpoint, "stream_key", None) != publisher_stream_key
                    or not callable(getattr(checkpoint, "state", None))
                    or getattr(appender, "redis", None) is not publisher_redis_client
                    or getattr(appender, "stream_key", None) != publisher_stream_key
                    or getattr(appender, "source_id", None) != ohlcv_store.source_id()
                ):
                    raise RuntimeError("Publisher runtime does not match its source store, checkpoint, dedicated Redis client and stream.")
                checkpoint_state = await asyncio.to_thread(checkpoint.state)
                if (
                    not isinstance(checkpoint_state, dict)
                    or checkpoint_state.get("stream_key") != publisher_stream_key
                    or checkpoint_state.get("source_id") != ohlcv_store.source_id()
                ):
                    raise RuntimeError("Publisher checkpoint is missing or does not match the source snapshot and stream.")
                await asyncio.to_thread(publisher_redis_client.ping)
                publisher_event_loop = asyncio.get_running_loop()
                publisher_status.update({
                    "enabled": True,
                    "state": "starting",
                    "last_error_code": None,
                })
                application.state.ohlcv_publisher = publisher_instance
                application.state.ohlcv_publisher_redis_client = publisher_redis_client
                application.state.ohlcv_publisher_stream_key = publisher_stream_key

                async def source_publisher_loop() -> None:
                    retry_seconds = 1.0
                    while not worker_stop.is_set():
                        publisher_wakeup.clear()
                        try:
                            batch = await asyncio.to_thread(
                                publisher_instance.publish_available
                            )
                            publisher_status["state"] = "running"
                            publisher_status["last_error_code"] = None
                            publisher_status["last_batch"] = {
                                key: batch[key]
                                for key in (
                                    "status", "published", "verified_existing",
                                    "published_cursor", "high_water", "has_more",
                                )
                                if key in batch
                            }
                            retry_seconds = 1.0
                            if batch.get("has_more"):
                                continue
                        except PublisherResnapshotRequired as exc:
                            publisher_status["state"] = "resnapshot_required"
                            publisher_status["last_error_code"] = type(exc).__name__
                            logging.getLogger("dezzta.websocket_publisher").error(
                                "OHLCV publisher requires a fresh globally installed snapshot."
                            )
                            return
                        except Exception as exc:
                            publisher_status["state"] = "degraded"
                            publisher_status["last_error_code"] = type(exc).__name__[:64]
                            logging.getLogger("dezzta.websocket_publisher").warning(
                                "OHLCV publisher batch failed; durable outbox remains authoritative."
                            )
                            try:
                                await asyncio.wait_for(
                                    worker_stop.wait(), timeout=retry_seconds
                                )
                            except asyncio.TimeoutError:
                                pass
                            retry_seconds = min(retry_seconds * 2.0, 30.0)
                            continue
                        try:
                            await asyncio.wait_for(
                                publisher_wakeup.wait(), timeout=1.0
                            )
                        except asyncio.TimeoutError:
                            pass
                    if publisher_status["state"] != "resnapshot_required":
                        publisher_status["state"] = "stopped"

                publisher_task = asyncio.create_task(
                    source_publisher_loop(), name="dezzta-ohlcv-source-publisher"
                )
            if replica_runtime_factory is None:
                # Read the authoritative state before starting any upstream source.
                # A production default of OFF must never create a transient feed.
                try:
                    initial_server_state = await websocket_server_control.get_websocket_server_state()
                except Exception:
                    initial_server_state = {"enabled": False}
                initial_enabled = _websocket_server_control_allows_provider_start(
                    initial_server_state,
                    production=config.app_env.strip().lower() == "production",
                )
                await reconcile_provider_lifecycle(initial_enabled)
            else:
                runtime = replica_runtime_factory()
                if inspect.isawaitable(runtime):
                    runtime = await runtime
                if not isinstance(runtime, dict):
                    raise RuntimeError("Replica runtime factory must return a mapping.")
                replica_store = runtime.get("replica_store")
                consumer = runtime.get("consumer")
                replica_redis_client = runtime.get("redis_client")
                stream_key = runtime.get("stream_key")
                if not isinstance(replica_store, SQLiteOhlcvReplicaStore):
                    raise RuntimeError("Replica runtime requires a SQLiteOhlcvReplicaStore.")
                if replica_redis_client is None:
                    raise RuntimeError("Replica runtime requires its dedicated Redis client.")
                if not isinstance(stream_key, str) or not stream_key.strip():
                    raise RuntimeError("Replica runtime requires a non-empty stream key.")
                if (
                    not callable(getattr(consumer, "consume_once", None))
                    or not callable(getattr(consumer, "ensure_group", None))
                    or not hasattr(consumer, "on_event_applied")
                    or getattr(consumer, "replica_store", replica_store) is not replica_store
                    or getattr(consumer, "redis", replica_redis_client) is not replica_redis_client
                    or getattr(consumer, "stream_key", stream_key) != stream_key
                ):
                    raise RuntimeError("Replica consumer does not match its runtime store/client/stream.")
                hydration = hydrate_replica_pipeline(replica_store, ohlcv_pipeline)
                # One generation-scoped owner per local replica identity. The
                # Redis lease is acquired before group access or consumption.
                from app.ohlcv_redis_lease import RedisOhlcvConsumerLease
                group_name = getattr(consumer, "group_name", None)
                if not isinstance(group_name, str) or not group_name:
                    raise RuntimeError("Replica consumer requires a generation-scoped group name.")
                ownership_lease = RedisOhlcvConsumerLease(
                    replica_redis_client, group_name=group_name,
                )
                await asyncio.to_thread(ownership_lease.acquire)
                consumer.ownership_guard = ownership_lease
                # Prove Redis connectivity and group readiness before the app
                # accepts traffic; the worker must not hide a failed bootstrap.
                await asyncio.to_thread(consumer.ensure_group)
                dispatcher = EventLoopCallbackDispatcher(
                    asyncio.get_running_loop(),
                    lambda event: forward_replica_event(event, ohlcv_pipeline, stream_hub),
                )
                replica_worker = RedisOhlcvGatewayWorker(
                    consumer, dispatcher, ownership_lease=ownership_lease,
                )
                replica_worker.start()
                application.state.ohlcv_replica_store = replica_store
                application.state.ohlcv_replica_redis_client = replica_redis_client
                application.state.ohlcv_replica_stream_key = stream_key
                application.state.ohlcv_replica_worker = replica_worker
                application.state.ohlcv_replica_hydration = hydration

            # The watchdog may now reconcile ON/OFF changes after source or replica
            # bootstrap has completed its own validation.
            provider_lifecycle_ready.set()

            async def incident_escalation_loop() -> None:
                while not worker_stop.is_set():
                    try:
                        due = await asyncio.to_thread(incident_store.escalate_due)
                        for item in due:
                            incident_logger.error(json.dumps({
                                "event": "operator_incident_escalated", **item,
                            }, separators=(",", ":"), sort_keys=True))
                    except Exception as exc:
                        incident_logger.error(json.dumps({
                            "event": "operator_incident_escalation_failed",
                            "error_code": type(exc).__name__[:64],
                        }, separators=(",", ":"), sort_keys=True))
                    try:
                        await asyncio.wait_for(worker_stop.wait(), timeout=15.0)
                    except asyncio.TimeoutError:
                        pass

            incident_task = asyncio.create_task(
                incident_escalation_loop(), name="dezzta-incident-escalation"
            )
            if metrics_collector is not None:
                async def metrics_flush_loop() -> None:
                    phase_delay = int(metrics_worker_id[:8], 16) % 15
                    try:
                        await asyncio.wait_for(worker_stop.wait(), timeout=phase_delay)
                    except asyncio.TimeoutError:
                        pass
                    retry_seconds = 1.0
                    while not worker_stop.is_set():
                        try:
                            await asyncio.to_thread(
                                metrics_collector.flush, metrics_worker_id,
                                request_metrics.snapshot(), websocket_metrics.snapshot(),
                            )
                            application.state.metrics_collector_status.update({
                                "state": "running", "last_error_code": None,
                            })
                            retry_seconds = 1.0
                        except Exception as exc:
                            application.state.metrics_collector_status.update({
                                "state": "degraded", "last_error_code": type(exc).__name__[:64],
                            })
                            logging.getLogger("dezzta.metrics").warning(
                                "Metrics snapshot flush failed; application traffic remains unaffected."
                            )
                        timeout = retry_seconds if application.state.metrics_collector_status["state"] == "degraded" else 15.0
                        try:
                            await asyncio.wait_for(worker_stop.wait(), timeout=timeout)
                        except asyncio.TimeoutError:
                            pass
                        if application.state.metrics_collector_status["state"] == "degraded":
                            retry_seconds = min(retry_seconds * 2.0, 15.0)
                    # One bounded final checkpoint on graceful shutdown.
                    try:
                        await asyncio.wait_for(asyncio.to_thread(
                            metrics_collector.flush, metrics_worker_id,
                            request_metrics.snapshot(), websocket_metrics.snapshot(),
                        ), timeout=1.0)
                    except Exception as exc:
                        logging.getLogger("dezzta.metrics").warning(
                            "Final metrics checkpoint did not complete during shutdown (%s).",
                            type(exc).__name__,
                        )
                metrics_task = asyncio.create_task(metrics_flush_loop(), name="dezzta-metrics-flush")

            if config.alert_delivery_worker_enabled:
                if alert_device_store is None:
                    raise RuntimeError("Alert delivery worker requires the encrypted device store.")
                event_sender = build_isolated_alert_event_sender(
                    database_path=alert_device_store.database_path,
                    encryption_key=config.alert_device_encryption_key,
                    project_id=config.firebase_project_id,
                )

                async def alert_delivery_loop() -> None:
                    alert_delivery_status["state"] = "running"
                    while not worker_stop.is_set():
                        try:
                            batch = await asyncio.to_thread(
                                run_alert_delivery_batch,
                                price_alert_store,
                                event_sender,
                                clock_ns=time.time_ns,
                                lease_duration_ns=(
                                    config.alert_delivery_lease_seconds * 1_000_000_000
                                ),
                                batch_size=config.alert_delivery_batch_size,
                                max_attempts=config.alert_delivery_max_attempts,
                            )
                            alert_delivery_status["last_batch"] = {
                                "claimed": batch.claimed,
                                "delivered": batch.delivered,
                                "retry_scheduled": batch.retry_scheduled,
                                "terminal_failed": batch.terminal_failed,
                                "lease_lost": batch.lease_lost,
                            }
                            alert_reporter.report_batch(
                                claimed=batch.claimed,
                                delivered=batch.delivered,
                                retry_scheduled=batch.retry_scheduled,
                                terminal_failed=batch.terminal_failed,
                                lease_lost=batch.lease_lost,
                            )
                            alert_delivery_status["last_error_code"] = None
                        except Exception as exc:
                            # Keep operational visibility without logging raw
                            # provider errors, credentials, or device tokens.
                            alert_delivery_status["last_error_code"] = (
                                exc.__class__.__name__[:64]
                            )
                            alert_reporter.report_error(exc)
                        try:
                            await asyncio.wait_for(
                                worker_stop.wait(),
                                timeout=config.alert_delivery_poll_interval_seconds,
                            )
                        except asyncio.TimeoutError:
                            pass
                    alert_delivery_status["state"] = "stopped"

                worker_task = asyncio.create_task(
                    alert_delivery_loop(),
                    name="dezzta-alert-delivery",
                )
            async def offline_demand_recovery_loop() -> None:
                logger = logging.getLogger("dezzta.provider_demand")
                while not worker_stop.is_set():
                    try:
                        recovered = await provider_demand_coordinator.retry_pending_releases()
                        if recovered:
                            logger.info(
                                "Recovered %s offline provider-demand lease(s).",
                                recovered,
                            )
                    except Exception:
                        logger.exception("Offline provider-demand recovery tick failed.")
                    try:
                        await asyncio.wait_for(worker_stop.wait(), timeout=1.0)
                    except asyncio.TimeoutError:
                        pass

            demand_recovery_task = asyncio.create_task(
                offline_demand_recovery_loop(),
                name="dezzta-offline-demand-recovery",
            )
            await asyncio.sleep(0)
            yield
        finally:
            for connection in tuple(websocket_connections):
                try:
                    await connection.close(code=1012, reason="WebSocket application shutting down")
                except Exception:
                    pass
            worker_stop.set()
            websocket_control_wakeup.set()
            if websocket_control_task is not None:
                try:
                    await asyncio.wait_for(asyncio.shield(websocket_control_task), timeout=12.0)
                except asyncio.TimeoutError:
                    websocket_control_task.cancel()
                    await asyncio.gather(websocket_control_task, return_exceptions=True)
                except Exception:
                    logging.getLogger("dezzta.websocket_control").exception(
                        "WebSocket control supervisor did not stop cleanly."
                    )
            if biquote_source_lifecycle is not None:
                try:
                    await biquote_source_lifecycle.stop()
                    if biquote_source_task is not None:
                        await asyncio.wait_for(asyncio.shield(biquote_source_task), timeout=15.0)
                except Exception as exc:
                    biquote_source_status.update({
                        "state": "shutdown_unconfirmed",
                        "last_error_code": type(exc).__name__[:64],
                    })
                    logging.getLogger("dezzta.biquote.source").error(
                        "BIQUOTE shutdown remains unconfirmed; exclusive source claim is retained."
                    )
            if demand_recovery_task is not None:
                try:
                    await asyncio.wait_for(demand_recovery_task, timeout=2.0)
                except asyncio.TimeoutError:
                    logging.getLogger("dezzta.provider_demand").warning(
                        "Offline provider-demand recovery loop exceeded shutdown deadline."
                    )
            publisher_wakeup.set()
            if incident_task is not None:
                await incident_task
            if metrics_task is not None:
                try:
                    await asyncio.wait_for(metrics_task, timeout=2.0)
                except asyncio.TimeoutError:
                    logging.getLogger("dezzta.metrics").warning("Metrics flush loop exceeded shutdown deadline.")
            if worker_task is not None:
                await worker_task
            async def release_replica_lease_safely() -> None:
                if ownership_lease is None:
                    return
                try:
                    released = await asyncio.to_thread(ownership_lease.release)
                except Exception:
                    released = False
                if not released:
                    logging.getLogger("dezzta.websocket_replica").warning(
                        "Replica ownership lease release was not confirmed; Redis TTL expiry is the fallback."
                    )

            async def close_replica_redis_client_safely() -> None:
                close_client = getattr(replica_redis_client, "close", None)
                if not callable(close_client):
                    return
                try:
                    if inspect.iscoroutinefunction(close_client):
                        await close_client()
                    else:
                        await asyncio.to_thread(close_client)
                except Exception:
                    logging.getLogger("dezzta.websocket_replica").exception(
                        "Replica Redis client close failed."
                    )

            # Registry removal requires a successful provider.stop() and a verified disconnected state.
            # Never infer shutdown merely from the absence of local client sockets.
            provider_shutdown_confirmed = False
            if replica_worker is not None:
                stopped = await replica_worker.stop_async(timeout_seconds=3.0)
                if stopped:
                    await release_replica_lease_safely()
                    await close_replica_redis_client_safely()
                    if replica_runtime_factory is not None:
                        provider_shutdown_confirmed = not websocket_connections
                else:
                    logging.getLogger("dezzta.websocket_replica").error(
                        "Replica worker did not stop within the shutdown deadline; Redis client left open."
                    )
                replica_worker = None
                application.state.ohlcv_replica_worker = None
            elif replica_redis_client is not None or ownership_lease is not None:
                await release_replica_lease_safely()
                await close_replica_redis_client_safely()
            if publisher_task is not None:
                done, _ = await asyncio.wait({publisher_task}, timeout=15.0)
                if publisher_task in done:
                    publisher_event_loop = None
                    if publisher_redis_client is not None:
                        close_client = getattr(publisher_redis_client, "close", None)
                        if callable(close_client):
                            try:
                                if inspect.iscoroutinefunction(close_client):
                                    await close_client()
                                else:
                                    await asyncio.to_thread(close_client)
                            except Exception:
                                logging.getLogger("dezzta.websocket_publisher").exception(
                                    "Publisher Redis client close failed."
                                )
                else:
                    logging.getLogger("dezzta.websocket_publisher").error(
                        "Publisher did not stop within the shutdown deadline; Redis client left open."
                    )
                application.state.ohlcv_publisher = None
                application.state.ohlcv_publisher_redis_client = None
            elif publisher_redis_client is not None:
                publisher_event_loop = None
                close_client = getattr(publisher_redis_client, "close", None)
                if callable(close_client):
                    if inspect.iscoroutinefunction(close_client):
                        await close_client()
                    else:
                        await asyncio.to_thread(close_client)
            if replica_runtime_factory is None:
                try:
                    # stop() is safe when already stopped and also retries a
                    # retained source handle after an unconfirmed prior stop.
                    await provider.stop()
                    final_status = provider.status()
                    provider_shutdown_confirmed = (
                        isinstance(final_status, dict)
                        and final_status.get("detail") != "source_stop_unconfirmed"
                        and final_status.get("state") == "disconnected"
                        and not websocket_connections
                    )
                    if (
                        provider_ownership_lease is not None
                        and isinstance(final_status, dict)
                        and final_status.get("detail") != "source_stop_unconfirmed"
                        and final_status.get("state") == "disconnected"
                    ):
                        async with provider_lease_operation_lock:
                            released = await provider_ownership_lease.release()
                        if released:
                            provider_ownership_lease = None
                        else:
                            logging.getLogger("dezzta.websocket_provider_lease").error(
                                "Provider ownership release was not confirmed during shutdown."
                            )
                except Exception:
                    logging.getLogger("dezzta.provider").exception(
                        "Provider shutdown was not confirmed; upstream handle remains retained for recovery."
                    )
            if provider_shutdown_confirmed:
                remove_instance = getattr(shared_guard, "remove_websocket_server_instance", None)
                if callable(remove_instance):
                    try:
                        await remove_instance(websocket_server_instance_id, provider_stopped=True)
                    except Exception:
                        logging.getLogger("dezzta.websocket_control").exception(
                            "Stopped WebSocket replica could not be removed from the acknowledgement registry."
                        )
            provider_lease_heartbeat_stop.set()
            if provider_lease_heartbeat_task is not None:
                await asyncio.gather(provider_lease_heartbeat_task, return_exceptions=True)
            if shared_guard is not None:
                await shared_guard.close()

    application = FastAPI(
        title="DEZZTA CHART Backend",
        version="0.3.0",
        description="Secure backend foundation for DEZZTA CHART market data.",
        lifespan=lifespan,
    )

    @application.exception_handler(Exception)
    async def sanitized_internal_error(request, exc):
        """Return a non-sensitive 500 body with the middleware correlation ID."""
        request_id = getattr(request.state, "request_id", None) or uuid4().hex
        return JSONResponse(
            status_code=500,
            content={"detail": "Internal server error."},
            headers={
                "X-Request-ID": request_id,
                "Cache-Control": "private, no-store, max-age=0",
                "Pragma": "no-cache",
                "X-Content-Type-Options": "nosniff",
                "X-Frame-Options": "DENY",
                "Referrer-Policy": "no-referrer",
            },
        )
    application.state.ohlcv_pipeline = ohlcv_pipeline
    application.state.ohlcv_stream_hub = stream_hub
    application.state.offline_provider_adapter = offline_provider_adapter
    application.state.provider_demand_coordinator = provider_demand_coordinator
    application.state.pair_demand_registry = pair_demand_registry
    application.state.ohlcv_store = ohlcv_store
    application.state.ohlcv_consumer_receipt_store = ack_receipt_store
    application.state.ohlcv_replica_store = None
    application.state.ohlcv_replica_redis_client = None
    application.state.ohlcv_replica_stream_key = None
    application.state.ohlcv_replica_worker = None
    application.state.ohlcv_replica_hydration = None
    application.state.ohlcv_publisher = None
    application.state.ohlcv_publisher_redis_client = None
    application.state.ohlcv_publisher_stream_key = None
    application.state.ohlcv_publisher_status = publisher_status
    application.state.ohlcv_publisher_wakeup = publisher_wakeup
    application.state.coverage_tracker = coverage_tracker
    application.state.ingestion = ingestion
    application.state.session_calendar_registry = session_calendar_registry
    application.state.session_calendar_status = session_calendar_status
    application.state.provider = provider
    application.state.definition_sync = definition_sync
    application.state.resolver = resolver
    application.state.catalog = catalog
    # Internal persistence adapter only. Public write routes stay disabled until
    # Firebase identity and per-instrument entitlement checks are implemented.
    application.state.instrument_registry = instrument_registry
    application.state.price_alert_store = price_alert_store
    application.state.alert_device_store = alert_device_store
    application.state.alert_delivery_status = alert_delivery_status
    application.state.incident_store = incident_store
    application.state.instrument_entitlements = instrument_entitlements
    application.state.identity_verifier = identity_verifier
    application.state.shared_guard = shared_guard
    application.state.websocket_server_control = websocket_server_control
    application.state.websocket_server_control_wakeup = websocket_control_wakeup
    application.state.websocket_connections = websocket_connections
    application.state.ohlcv_ack_redis_client = ack_redis_client
    application.state.websocket_ticket_store = websocket_ticket_store
    application.state.biquote_quote_status = {
        "enabled": biquote_quote_runtime_factory is not None,
        "state": "disabled" if biquote_quote_runtime_factory is None else "not_started",
        "last_error_code": None,
    }
    application.state.shared_guard_enabled = shared_guard is not None
    application.state.request_metrics = request_metrics
    application.state.websocket_metrics = websocket_metrics
    application.state.metrics_collector = metrics_collector
    application.state.metrics_collector_status = {"enabled": metrics_collector is not None, "state": "disabled" if metrics_collector is None else "starting", "last_error_code": None}

    application.add_middleware(WebSocketMetricsMiddleware, metrics=websocket_metrics)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=list(config.cors_allowed_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE"] if alert_device_store is not None else ["GET", "POST"],
        allow_headers=["Content-Type", "Authorization"],
    )

    http_logger = logging.getLogger("dezzta.http")

    def observe_http_request(request, status_code: int, started_ns: int, route_override: str | None = None) -> str:
        duration_ms = max(0.0, (time.monotonic_ns() - started_ns) / 1_000_000)
        matched_route = request.scope.get("route")
        route = route_override or getattr(matched_route, "path", "unmatched")
        request_id = uuid4().hex
        if request.url.path not in {"/internal/metrics", "/internal/alert-delivery"} and not request.url.path.startswith("/internal/incidents"):
            request_metrics.record(request.method, route, status_code, duration_ms)
            # Deliberately omit raw URL, query, path parameters, headers and client address.
            http_logger.info(json.dumps({
                "event": "http_request", "request_id": request_id,
                "method": request.method, "route": route,
                "status_class": f"{status_code // 100}xx",
                "duration_ms": round(duration_ms, 3),
            }, separators=(",", ":"), sort_keys=True))
        return request_id

    @application.middleware("http")
    async def api_security_headers(request, call_next):
        started_ns = time.monotonic_ns()
        if shared_guard is not None and request.url.path.startswith("/v1/"):
            client_identity = request.client.host if request.client is not None else "unknown"
            try:
                allowed, retry_after = await shared_guard.allow_http(client_identity or "unknown")
            except Exception:
                response = JSONResponse(status_code=503, content={"detail": "Shared request protection is temporarily unavailable."}, headers={
                    "Retry-After": "5", "Cache-Control": "private, no-store, max-age=0",
                    "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
                    "Referrer-Policy": "no-referrer",
                    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
                    "Pragma": "no-cache", "Expires": "0",
                })
                response.headers["X-Request-ID"] = observe_http_request(request, 503, started_ns, "security_guard")
                return response
            if not allowed:
                response = JSONResponse(status_code=429, content={"detail": "Request rate limit exceeded."}, headers={
                    "Retry-After": str(retry_after), "Cache-Control": "private, no-store, max-age=0",
                    "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
                    "Referrer-Policy": "no-referrer",
                    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
                    "Pragma": "no-cache", "Expires": "0",
                })
                response.headers["X-Request-ID"] = observe_http_request(request, 429, started_ns, "security_guard")
                return response
        try:
            response = await call_next(request)
        except Exception:
            # Preserve the same request correlation ID in the sanitized 500 response.
            request.state.request_id = observe_http_request(request, 500, started_ns)
            raise
        response.headers["X-Request-ID"] = observe_http_request(request, response.status_code, started_ns)
        if request.url.path == "/health" or request.url.path.startswith("/v1/"):
            response.headers["X-Content-Type-Options"] = "nosniff"
            response.headers["X-Frame-Options"] = "DENY"
            response.headers["Referrer-Policy"] = "no-referrer"
            response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
            response.headers["Cache-Control"] = "private, no-store, max-age=0"
            response.headers["Pragma"] = "no-cache"
            response.headers["Expires"] = "0"
        return response

    async def require_verified_principal(
        authorization: str | None = Header(default=None),
    ) -> VerifiedPrincipal:
        """Resolve account identity exclusively from a verified Bearer token."""
        if not isinstance(authorization, str) or not authorization.startswith("Bearer "):
            raise HTTPException(
                status_code=401,
                detail="Bearer authentication is required.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        token = authorization[7:].strip()
        if not token or " " in token:
            raise HTTPException(
                status_code=401,
                detail="Bearer authentication is required.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        try:
            # Firebase Admin verification can perform network I/O (including revocation checks).
            # Keep this synchronous SDK call off the ASGI event loop.
            return await asyncio.to_thread(application.state.identity_verifier.verify, token)
        except IdentityProviderUnavailable as exc:
            raise HTTPException(
                status_code=503,
                detail="Identity verification is temporarily unavailable.",
            ) from exc
        except IdentityVerificationError as exc:
            raise HTTPException(
                status_code=401,
                detail="Identity token is invalid or expired.",
                headers={"WWW-Authenticate": "Bearer"},
            ) from exc

    @application.get("/v1/auth/session", tags=["authentication"])
    async def auth_session(
        principal: VerifiedPrincipal = Depends(require_verified_principal),
    ) -> dict[str, object]:
        """Return the authenticated account subject; never accept client owner IDs."""
        return {
            "authenticated": True,
            "subject": principal.subject,
            "issuer": principal.issuer,
            "audience": principal.audience,
        }

    async def require_websocket_server_owner(
        principal: VerifiedPrincipal = Depends(require_verified_principal),
    ) -> VerifiedPrincipal:
        """Only the configured Firebase UID may read or mutate the global switch."""
        configured_owner = config.websocket_server_owner_uid
        if not configured_owner:
            raise HTTPException(
                status_code=503,
                detail="WebSocket Server Master owner is not configured.",
            )
        if not hmac.compare_digest(principal.subject, configured_owner):
            raise HTTPException(status_code=403, detail="WebSocket Server Master owner access required.")
        return principal

    async def owner_websocket_server_state() -> dict[str, object]:
        production = config.app_env.strip().lower() == "production"
        snapshot_reader = getattr(shared_guard, "get_websocket_server_control_snapshot", None)
        snapshot_instances = None
        if production and callable(snapshot_reader):
            try:
                snapshot = await snapshot_reader()
                if not isinstance(snapshot, dict) or set(snapshot) != {"state", "instances"}:
                    raise RuntimeError("Shared Server Master snapshot is malformed.")
                state = snapshot["state"]
                snapshot_instances = snapshot["instances"]
                if not isinstance(state, dict) or not isinstance(snapshot_instances, list):
                    raise RuntimeError("Shared Server Master snapshot is malformed.")
            except Exception as exc:
                raise HTTPException(
                    status_code=503,
                    detail="WebSocket Server Master snapshot is temporarily unavailable.",
                ) from exc
        else:
            try:
                state = await websocket_server_control.get_websocket_server_state()
            except Exception as exc:
                raise HTTPException(
                    status_code=503,
                    detail="WebSocket Server Master state is temporarily unavailable.",
                ) from exc
        if production and state.get("scope") != "shared":
            raise HTTPException(
                status_code=503,
                detail="Production WebSocket Server Master requires shared state.",
            )
        response = {"schema_version": 1, **state}
        list_instances = getattr(shared_guard, "get_websocket_server_instances", None)
        if production and callable(list_instances):
            try:
                instances = (
                    snapshot_instances
                    if snapshot_instances is not None
                    else await list_instances()
                )
            except Exception as exc:
                raise HTTPException(
                    status_code=503,
                    detail="WebSocket replica acknowledgement state is temporarily unavailable.",
                ) from exc
            revision = state.get("revision")
            acknowledged = [
                item for item in instances
                if item.get("ack_revision") == revision
                and item.get("provider_stopped") is True
            ]
            pending = [
                item["instance_id"] for item in instances
                if item.get("ack_revision") != revision
                or item.get("provider_stopped") is not True
            ]
            if state.get("enabled") is True:
                effective_state = "enabled"
            elif instances and not pending:
                effective_state = "provider_stopped_confirmed"
            else:
                effective_state = "provider_stop_pending"
                if not instances:
                    pending = ["no_registered_instances"]
            response.update({
                "effectiveState": effective_state,
                "registeredInstanceCount": len(instances),
                "acknowledgedInstances": len(acknowledged),
                "pendingInstances": pending,
            })
        return response

    @application.get("/v1/owner/websocket/server", tags=["owner-control"])
    async def get_owner_websocket_server_state(
        principal: VerifiedPrincipal = Depends(require_websocket_server_owner),
    ) -> dict[str, object]:
        return await owner_websocket_server_state()

    @application.post("/v1/owner/websocket/server", tags=["owner-control"])
    async def set_owner_websocket_server_state(
        payload: WebSocketServerControlRequest,
        principal: VerifiedPrincipal = Depends(require_websocket_server_owner),
    ) -> dict[str, object]:
        try:
            updated_state = await websocket_server_control.set_websocket_server_enabled(payload.enabled)
            websocket_control_wakeup.set()
            if payload.enabled is False:
                # Drain local sockets synchronously before checking replica ACKs.
                for connection in tuple(websocket_connections):
                    try:
                        await connection.close(code=1012, reason="WebSocket server disabled")
                    except Exception:
                        pass
                if (
                    config.app_env.strip().lower() == "production"
                    and callable(getattr(shared_guard, "get_websocket_server_instances", None))
                ):
                    deadline = asyncio.get_running_loop().time() + WEBSOCKET_SERVER_CONTROL_ACK_TIMEOUT_SECONDS
                    while asyncio.get_running_loop().time() < deadline:
                        current = await owner_websocket_server_state()
                        if current.get("revision") != updated_state.get("revision"):
                            break
                        if current.get("effectiveState") == "provider_stopped_confirmed":
                            break
                        await asyncio.sleep(0.2)
        except Exception as exc:
            raise HTTPException(
                status_code=503,
                detail="WebSocket Server Master state could not be updated.",
            ) from exc
        return await owner_websocket_server_state()

    @application.get("/v1/biquote/instruments", tags=["market-data"])
    async def list_biquote_instruments(
        principal: VerifiedPrincipal = Depends(require_verified_principal),
    ) -> dict[str, object]:
        if biquote_quote_runtime_factory is None:
            raise HTTPException(
                status_code=503,
                detail="BIQUOTE quote streaming is not configured on this application.",
            )
        try:
            instruments = await asyncio.to_thread(
                list_authorized_biquote_instruments,
                application.state.instrument_registry,
                application.state.instrument_entitlements,
                subject=principal.subject,
            )
        except Exception as exc:
            raise HTTPException(
                status_code=503,
                detail="BIQUOTE instrument catalog is temporarily unavailable.",
            ) from exc
        return {
            "provider": "biquote",
            "dataset": "INDICATIVE",
            "quoteType": "indicative",
            "instruments": instruments,
        }

    @application.post("/v1/auth/websocket-ticket", tags=["authentication"])
    async def issue_websocket_ticket(
        request: Request,
        payload: dict[str, object] | None = None,
        principal: VerifiedPrincipal = Depends(require_verified_principal),
    ) -> dict[str, object]:
        origin = request.headers.get("origin")
        if origin is not None and origin not in config.cors_allowed_origins:
            raise HTTPException(status_code=403, detail="Origin not allowed.")
        issuer = getattr(application.state.websocket_ticket_store, "issue_websocket_ticket", None)
        if not callable(issuer):
            raise HTTPException(status_code=503, detail="WebSocket ticket protection is temporarily unavailable.")
        if isinstance(payload, dict) and payload.get("purpose") == BIQUOTE_QUOTE_TICKET_PURPOSE:
            if biquote_quote_runtime_factory is None:
                raise HTTPException(
                    status_code=503,
                    detail="BIQUOTE quote streaming is not configured on this application.",
                )
            try:
                quote_identity, _, _ = await asyncio.to_thread(
                    resolve_biquote_quote_access,
                    application.state.instrument_registry,
                    payload.get("quote"),
                )
            except (BiquoteQuoteAccessDenied, ValueError):
                raise HTTPException(
                    status_code=422,
                    detail="Canonical BIQUOTE quote identity or active provider mapping is invalid.",
                ) from None

            def quote_ticket_is_authorized() -> bool:
                instrument = application.state.instrument_registry.get_instrument(
                    quote_identity["canonicalInstrumentId"]
                )
                if instrument is None or not instrument.is_active:
                    return False
                return application.state.instrument_entitlements.has_access(
                    subject=principal.subject,
                    canonical_instrument_id=quote_identity["canonicalInstrumentId"],
                )

            try:
                authorized = await asyncio.to_thread(quote_ticket_is_authorized)
            except Exception:
                authorized = False
            if not authorized:
                raise HTTPException(status_code=403, detail="Instrument access denied.")
            try:
                ticket = await issuer(
                    principal.subject,
                    origin=origin,
                    purpose=BIQUOTE_QUOTE_TICKET_PURPOSE,
                    quote_identity=quote_identity,
                )
            except Exception as exc:
                raise HTTPException(
                    status_code=503,
                    detail="WebSocket ticket protection is temporarily unavailable.",
                ) from exc
            return {
                "ticket": ticket,
                "expiresIn": WEBSOCKET_TICKET_TTL_SECONDS,
                "purpose": BIQUOTE_QUOTE_TICKET_PURPOSE,
                "quoteIdentity": quote_identity,
            }

        series_identity = None
        try:
            if payload is None:
                if config.app_env.strip().lower() == "production":
                    raise ValueError("Canonical OHLCV series identity is required.")
                series_identity = None
            else:
                raw_series = payload.get("series")
                canonical_id = payload.get("canonicalInstrumentId")
                if not isinstance(raw_series, dict):
                    raise ValueError("Canonical OHLCV series identity is required.")
                series_identity = normalize_ohlcv_ticket_identity({
                    **raw_series,
                    "canonicalInstrumentId": canonical_id,
                })
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="Canonical OHLCV series identity is invalid.") from exc
        except Exception as exc:
            raise HTTPException(status_code=503, detail="WebSocket ticket protection is temporarily unavailable.") from exc
        if series_identity is not None and not websocket_timeframe_allowed(
            str(series_identity["timeframe"]),
            second_timeframes_enabled=config.websocket_live_second_timeframes_enabled,
            allowed_second_timeframes=config.websocket_live_second_timeframes,
        ):
            raise HTTPException(
                status_code=403,
                detail="Second-based live WebSocket timeframes are disabled.",
            )
        if series_identity is not None:
            def ticket_series_is_authorized() -> bool:
                mapping = application.state.instrument_registry.resolve_provider_mapping(
                    provider=str(series_identity["provider"]),
                    dataset=str(series_identity["dataset"]),
                    publisher_id=int(series_identity["publisherId"]),
                    instrument_id=int(series_identity["instrumentId"]),
                    timestamp_ns=time.time_ns(),
                )
                canonical_id = str(series_identity["canonicalInstrumentId"])
                if (
                    mapping is None
                    or mapping.raw_symbol != str(series_identity["rawSymbol"]).strip().upper()
                    or mapping.canonical_id != canonical_id
                ):
                    return False
                instrument = application.state.instrument_registry.get_instrument(canonical_id)
                if instrument is None or not instrument.is_active:
                    return False
                if not _calendar_identity_matches(
                    instrument,
                    timeframe=str(series_identity["timeframe"]),
                    bucket_policy=str(series_identity["bucketPolicy"]),
                    calendar_id=str(series_identity["calendarId"]),
                    calendar_version=str(series_identity["calendarVersion"]),
                    calendar_registry=application.state.session_calendar_registry,
                ):
                    return False
                return application.state.instrument_entitlements.has_access(
                    subject=principal.subject,
                    canonical_instrument_id=canonical_id,
                )
            try:
                ticket_authorized = await asyncio.to_thread(ticket_series_is_authorized)
            except Exception:
                ticket_authorized = False
            if not ticket_authorized:
                raise HTTPException(status_code=403, detail="Instrument access denied.")
        try:
            if series_identity is None:
                ticket = await issuer(principal.subject, origin=origin)
            else:
                ticket = await issuer(principal.subject, origin=origin, series_identity=series_identity)
        except Exception as exc:
            raise HTTPException(status_code=503, detail="WebSocket ticket protection is temporarily unavailable.") from exc
        return {"ticket": ticket, "expiresIn": WEBSOCKET_TICKET_TTL_SECONDS, "purpose": WEBSOCKET_TICKET_PURPOSE}

    if alert_device_store is not None:
        @application.post(
            "/v1/alerts/devices",
            status_code=201,
            tags=["alerts"],
        )
        async def register_alert_device(
            payload: AlertDeviceRegistrationRequest,
            principal: VerifiedPrincipal = Depends(require_verified_principal),
        ) -> dict[str, object]:
            """Register or rotate a device token for the verified account only."""
            try:
                stored = alert_device_store.register(
                    owner_id=principal.subject,
                    installation_id=payload.installation_id,
                    fcm_token=payload.fcm_token,
                )
            except AlertDeviceQuotaExceeded as exc:
                raise HTTPException(
                    status_code=409,
                    detail="The account has reached its active alert-device limit.",
                ) from exc
            except ValueError as exc:
                raise HTTPException(
                    status_code=422,
                    detail="Alert-device registration details are invalid.",
                ) from exc
            return {
                "registered": True,
                "installation_id": stored.installation_id,
                "created_at_utc": stored.created_at_utc,
                "updated_at_utc": stored.updated_at_utc,
            }

        @application.delete(
            "/v1/alerts/devices/{installation_id}",
            tags=["alerts"],
        )
        async def revoke_alert_device(
            installation_id: str = ApiPath(min_length=1, max_length=128),
            principal: VerifiedPrincipal = Depends(require_verified_principal),
        ) -> dict[str, object]:
            """Revoke only a device belonging to the verified account."""
            try:
                revoked = alert_device_store.revoke(
                    owner_id=principal.subject,
                    installation_id=installation_id,
                )
            except ValueError as exc:
                raise HTTPException(
                    status_code=422,
                    detail="Alert-device identifier is invalid.",
                ) from exc
            return {"installation_id": installation_id, "revoked": revoked}

    @application.get("/health", tags=["operations"])
    async def health() -> dict[str, str]:
        """Liveness endpoint; deliberately reveals no secrets or feed state."""
        return {"status": "ok", "service": "dezzta-chart-backend"}

    @application.get("/ready", tags=["operations"], include_in_schema=False)
    async def readiness() -> JSONResponse:
        """Report market-data runtime readiness separately from process liveness.

        A healthy HTTP process is not necessarily a ready market-data node.
        This endpoint intentionally returns 503 until the configured source
        publisher and provider, or gateway replica consumer, are operational.
        It never exposes connection strings, credentials, account IDs or
        provider payloads.
        """
        if replica_runtime_factory is not None:
            runtime_role = "gateway"
            worker_state = (
                replica_worker.state.get("state")
                if replica_worker is not None
                else "not_started"
            )
            ready = worker_state == "running"
            reason = None if ready else "replica_worker_not_running"
            runtime_state = worker_state
        elif publisher_runtime_factory is not None:
            runtime_role = "source"
            runtime_state = publisher_status["state"]
            provider_status = provider.status()
            provider_connected = provider_status.get("connected") is True
            provider_state = provider_status.get("state")
            provider_live = provider_state == "live"
            ready = (
                runtime_state == "running"
                and provider_connected
                and provider_live
            )
            reason = (
                None if ready
                else "publisher_not_running" if runtime_state != "running"
                else "provider_disconnected" if not provider_connected
                else "provider_not_live"
            )
        else:
            runtime_role = "local"
            runtime_state = "not_configured"
            ready = False
            reason = "production_market_data_runtime_not_configured"

        return JSONResponse(
            status_code=200 if ready else 503,
            content={
                "status": "ready" if ready else "not_ready",
                "service": "dezzta-chart-backend",
                "runtime_role": runtime_role,
                "runtime_state": runtime_state,
                "market_data_ready": ready,
                "reason": reason,
            },
            headers={
                "Cache-Control": "private, no-store, max-age=0",
                "Pragma": "no-cache",
                "X-Content-Type-Options": "nosniff",
            },
        )

    if config.observability_metrics_token:
        @application.get("/internal/metrics", tags=["operations"], include_in_schema=False)
        async def internal_metrics(
            authorization: str | None = Header(default=None),
        ) -> JSONResponse:
            """Expose bounded process-local metrics only to an injected operator token."""
            expected = f"Bearer {config.observability_metrics_token}"
            if not isinstance(authorization, str) or not hmac.compare_digest(authorization, expected):
                raise HTTPException(status_code=401, detail="Metrics authentication is required.",
                                    headers={"WWW-Authenticate": "Bearer"})
            content = {**request_metrics.snapshot(), "websocket": websocket_metrics.snapshot()}
            if metrics_collector is not None:
                try:
                    content["cluster"] = await asyncio.to_thread(metrics_collector.snapshot)
                    content["collector_status"] = dict(application.state.metrics_collector_status)
                except Exception as exc:
                    content["collector_status"] = {"enabled": True, "state": "degraded", "last_error_code": type(exc).__name__[:64]}
            return JSONResponse(content=content, headers={
                "Cache-Control": "private, no-store, max-age=0",
                "Pragma": "no-cache", "X-Content-Type-Options": "nosniff",
            })

        @application.get(
            "/internal/alert-delivery",
            tags=["operations"],
            include_in_schema=False,
        )
        async def internal_alert_delivery_status(
            authorization: str | None = Header(default=None),
        ) -> JSONResponse:
            """Expose sanitized process-local alert-worker status to the operator."""
            expected = f"Bearer {config.observability_metrics_token}"
            if not isinstance(authorization, str) or not hmac.compare_digest(authorization, expected):
                raise HTTPException(
                    status_code=401,
                    detail="Metrics authentication is required.",
                    headers={"WWW-Authenticate": "Bearer"},
                )
            return JSONResponse(
                content={
                    "schema_version": 1,
                    "scope": "process_local_since_start",
                    **dict(alert_delivery_status),
                },
                headers={
                    "Cache-Control": "private, no-store, max-age=0",
                    "Pragma": "no-cache",
                    "X-Content-Type-Options": "nosniff",
                },
            )

    if config.operator_incident_token:
        def require_operator_incident_token(authorization: str | None) -> None:
            expected = f"Bearer {config.operator_incident_token}"
            if not isinstance(authorization, str) or not hmac.compare_digest(authorization, expected):
                raise HTTPException(status_code=401, detail="Operator incident authentication is required.",
                                    headers={"WWW-Authenticate": "Bearer"})

        @application.get("/internal/incidents", tags=["operations"], include_in_schema=False)
        async def list_operator_incidents(
            limit: int = Query(default=50, ge=1, le=100),
            authorization: str | None = Header(default=None),
        ) -> JSONResponse:
            require_operator_incident_token(authorization)
            incidents = await asyncio.to_thread(incident_store.list_incidents, limit=limit)
            return JSONResponse(content={"schema_version": 1, "scope": "persistent_local_sqlite",
                                         "incidents": incidents},
                                headers={"Cache-Control": "private, no-store, max-age=0",
                                         "Pragma": "no-cache", "X-Content-Type-Options": "nosniff"})

        @application.post("/internal/incidents/{incident_id}/acknowledge", tags=["operations"], include_in_schema=False)
        async def acknowledge_operator_incident(
            incident_id: str = ApiPath(min_length=36, max_length=36),
            authorization: str | None = Header(default=None),
        ) -> JSONResponse:
            require_operator_incident_token(authorization)
            incident = await asyncio.to_thread(incident_store.acknowledge, incident_id)
            if incident is None:
                raise HTTPException(status_code=404, detail="Incident not found.")
            return JSONResponse(content=incident, headers={"Cache-Control": "private, no-store, max-age=0",
                                 "Pragma": "no-cache", "X-Content-Type-Options": "nosniff"})

        @application.post("/internal/incidents/{incident_id}/resolve", tags=["operations"], include_in_schema=False)
        async def resolve_operator_incident(
            incident_id: str = ApiPath(min_length=36, max_length=36),
            authorization: str | None = Header(default=None),
        ) -> JSONResponse:
            require_operator_incident_token(authorization)
            incident = await asyncio.to_thread(incident_store.resolve, incident_id)
            if incident is None:
                raise HTTPException(status_code=404, detail="Incident not found.")
            return JSONResponse(content=incident, headers={"Cache-Control": "private, no-store, max-age=0",
                                 "Pragma": "no-cache", "X-Content-Type-Options": "nosniff"})

    @application.get("/v1/market-data/status", tags=["market-data"])
    async def market_data_status() -> dict[str, object]:
        """Honest status. Top-level legacy keys describe the (unimplemented) MBO
        stream; the ``ohlcv`` block describes the OHLCV-1s provider ingestion."""
        ohlcv_status = provider.status()
        return {
            "provider": "databento",
            "dataset": config.databento_dataset,
            "schema": "mbo",
            "state": "disconnected",
            "connected": False,
            "ingestion_implemented": False,
            "ohlcv_pipeline_available": True,
            "ohlcv_provider_connected": ohlcv_status["connected"],
            "instruments": list(config.allowed_roots),
            "session_calendar": application.state.session_calendar_status,
            "ohlcv": ohlcv_status,
        }


    @application.get("/v1/ohlcv", tags=["market-data"])
    async def ohlcv_snapshot(
        dataset: str = Query(min_length=1, max_length=64),
        publisher_id: int = Query(ge=1, le=2_147_483_647),
        instrument_id: int = Query(ge=1, le=2_147_483_647),
        timeframe: str = Query(min_length=1, max_length=16),
        raw_symbol: str = Query(min_length=1, max_length=128),
        provider_name: str | None = Query(default=None, alias="provider", max_length=32),
        series_type: str | None = Query(default=None, max_length=32),
        start_ns: str | None = Query(default=None, max_length=19),
        end_ns: str | None = Query(default=None, max_length=19),
        limit: int | None = Query(default=None, ge=1, le=5_000),
        bucket_policy: str | None = Query(default=None, max_length=32),
        calendar_id: str = Query(default="", max_length=128),
        calendar_version: str = Query(default="", max_length=64),
        principal: VerifiedPrincipal = Depends(require_verified_principal),
    ) -> dict[str, object]:
        """Return an exact OHLCV series after Firebase identity and entitlement checks.

        The account subject is derived only from a verified Bearer token. The
        server resolves the provider mapping and checks the active canonical
        instrument plus the account's explicit entitlement before querying bars.
        """
        # Require one exact provider series and authorize it against the
        # verified account before reading any licensed market-data bars.
        if dataset.strip().upper() != config.databento_dataset.strip().upper():
            raise HTTPException(status_code=403, detail="Instrument access denied.")
        if provider_name is not None and provider_name.strip().lower() != "databento":
            raise HTTPException(status_code=403, detail="Instrument access denied.")

        normalized_symbol = raw_symbol.strip().upper()
        if not normalized_symbol:
            raise HTTPException(status_code=422, detail="raw_symbol is required.")
        try:
            bucket_start_ns(0, timeframe)
        except InvalidOhlcvBar as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        effective_bucket_policy = (
            bucket_policy if bucket_policy is not None else bucket_policy_for_timeframe(timeframe)
        )

        def authorized_series_type() -> str | None:
            mapping = application.state.instrument_registry.resolve_provider_mapping(
                provider="databento", dataset=dataset, publisher_id=publisher_id,
                instrument_id=instrument_id, timestamp_ns=time.time_ns(),
            )
            if (
                mapping is None or mapping.raw_symbol != normalized_symbol
                or (series_type is not None and mapping.series_type != series_type)
            ):
                return None
            instrument = application.state.instrument_registry.get_instrument(mapping.canonical_id)
            if instrument is None or not instrument.is_active:
                return None
            if effective_bucket_policy in SUPPORTED_BUCKET_POLICIES and not _calendar_identity_matches(
                instrument,
                timeframe=timeframe,
                bucket_policy=effective_bucket_policy,
                calendar_id=calendar_id,
                calendar_version=calendar_version,
                calendar_registry=application.state.session_calendar_registry,
            ):
                return None
            if not application.state.instrument_entitlements.has_access(
                subject=principal.subject, canonical_instrument_id=mapping.canonical_id,
            ):
                return None
            return mapping.series_type

        try:
            effective_series_type = await asyncio.to_thread(authorized_series_type)
        except Exception:
            effective_series_type = None
        if effective_series_type is None:
            raise HTTPException(status_code=403, detail="Instrument access denied.")

        if effective_bucket_policy not in SUPPORTED_BUCKET_POLICIES:
            raise HTTPException(status_code=422, detail="Unsupported OHLCV bucket identity.")
        start_value = _parse_ns(start_ns, "start_ns")
        end_value = _parse_ns(end_ns, "end_ns")
        if start_value is not None and end_value is not None and start_value >= end_value:
            raise HTTPException(status_code=422, detail="start_ns must be before end_ns.")

        effective_limit = min(limit or max_ohlcv_response_bars, max_ohlcv_response_bars)
        bars, total = ohlcv_pipeline.query(
            dataset=dataset.strip().upper(), publisher_id=publisher_id, instrument_id=instrument_id,
            timeframe=timeframe, provider="databento", raw_symbol=normalized_symbol,
            series_type=effective_series_type, bucket_policy=effective_bucket_policy,
            calendar_id=calendar_id, calendar_version=calendar_version,
            start_ns=start_value, end_ns=end_value, limit=effective_limit,
        )
        feed_state = provider.state
        if not bars:
            state = "unavailable"
            detail = (
                "No OHLCV bars are available; provider ingestion is not connected."
                if feed_state != "live"
                else "No OHLCV bars are available for this query yet."
            )
        else:
            state = "degraded" if feed_state in ("degraded", "recovering") else "ready"
            detail = None
        return {
            "type": "market_data.ohlcv.snapshot",
            "version": 1,
            "state": state,
            "feedState": feed_state,
            "timestampUnit": "nanoseconds",
            "priceRepresentation": "decimal-string",
            "count": len(bars),
            "truncated": total > len(bars),
            "bars": [
                {
                    "dataset": bar.dataset,
                    "provider": bar.provider,
                    "publisherId": bar.publisher_id,
                    "instrumentId": bar.instrument_id,
                    "rawSymbol": bar.raw_symbol,
                    "seriesType": bar.series_type,
                    "timeframe": bar.timeframe,
                    "bucketPolicy": bar.bucket_policy,
                    "calendarId": bar.calendar_id,
                    "calendarVersion": bar.calendar_version,
                    "tsStartNs": str(bar.ts_start_ns),
                    "open": decimal_to_string(bar.open),
                    "high": decimal_to_string(bar.high),
                    "low": decimal_to_string(bar.low),
                    "close": decimal_to_string(bar.close),
                    "volume": decimal_to_string(bar.volume),
                    "tsEventNs": str(bar.ts_event_ns),
                    "tsReceivedNs": str(bar.ts_received_ns),
                    "tsProviderOutNs": None if bar.ts_provider_out_ns is None else str(bar.ts_provider_out_ns),
                    "sequence": bar.sequence,
                    "sequenceOrigin": bar.sequence_origin,
                    "origin": bar.origin,
                    "completeness": bar.completeness,
                }
                for bar in bars
            ],
            "detail": detail,
        }

    @application.get("/v1/instruments", tags=["instruments"])
    async def instrument_catalog(root: str | None = None) -> dict[str, object]:
        """Return verified outright futures definitions currently in memory.

        An empty contract list is expected until a provider definition source
        is configured. No synthetic expiry or active contract is fabricated.
        """
        try:
            contracts = catalog.list_contracts(root)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

        snapshot = catalog.snapshot()
        if root:
            normalized_root = root.upper()
            snapshot["supported_products"] = [
                product
                for product in snapshot["supported_products"]
                if product["root"] == normalized_root
            ]
            snapshot["requested_root"] = normalized_root
        # Expose a canonical ID only when the durable registry has an
        # active provider mapping for this exact Databento contract at the
        # current time. Never derive IDs from symbols or provider integers.
        enriched_contracts = []
        for contract in contracts:
            mapping = instrument_registry.resolve_provider_mapping(
                provider="databento",
                dataset=contract["dataset"],
                publisher_id=contract["publisher_id"],
                instrument_id=contract["instrument_id"],
                timestamp_ns=time.time_ns(),
            )
            canonical_id = None
            session_calendar_id = None
            session_calendar_version = None
            if mapping is not None and mapping.raw_symbol == contract["raw_symbol"]:
                instrument = instrument_registry.get_instrument(mapping.canonical_id)
                if instrument is not None and instrument.is_active:
                    canonical_id = instrument.canonical_id
                    session_calendar_id = instrument.session_calendar_id
                    if session_calendar_id:
                        loaded_calendar = application.state.session_calendar_registry.get(
                            session_calendar_id
                        )
                        if loaded_calendar is not None:
                            session_calendar_version = loaded_calendar.version
            enriched_contracts.append({
                **contract,
                "canonical_instrument_id": canonical_id,
                "session_calendar_id": session_calendar_id,
                "session_calendar_version": session_calendar_version,
            })

        snapshot["contracts"] = enriched_contracts
        snapshot["contract_count"] = len(enriched_contracts)
        return snapshot

    @application.websocket("/ws/market-data")
    async def market_data_socket(websocket: WebSocket) -> None:
        # Independent supervisors can detect lease loss in the same event-loop
        # turn. Own the ASGI close transition once so a second supervisor cannot
        # send websocket.close after the connection has entered DISCONNECTED.
        close_requested = False

        async def close_websocket_once(*, code: int, reason: str) -> bool:
            nonlocal close_requested
            if close_requested:
                return False
            state_name = getattr(getattr(websocket, "application_state", None), "name", None)
            if state_name is not None and state_name not in {"CONNECTING", "CONNECTED"}:
                close_requested = True
                return False
            close_requested = True
            try:
                await websocket.close(code=code, reason=reason)
            except Exception:
                return False
            return True

        origin = websocket.headers.get("origin")
        if origin and origin not in config.cors_allowed_origins:
            await close_websocket_once(code=4403, reason="Origin not allowed")
            return

        # Production client sockets are served only by a fully bootstrapped
        # Redis-stream gateway. A source/publisher process or an API-only
        # process must never accept a live market-data socket and then emit
        # an apparently valid but disconnected stream.
        gateway_ready, gateway_state = _production_websocket_gateway_readiness(
            config.app_env,
            replica_runtime_factory,
            replica_worker,
        )
        if not gateway_ready:
            reason = (
                "Production market-data gateway is not configured"
                if gateway_state == "not_configured"
                else "Production market-data gateway is not ready"
            )
            await close_websocket_once(code=1013, reason=reason)
            return

        try:
            server_state = await websocket_server_control.get_websocket_server_state()
            if (
                config.app_env.strip().lower() == "production"
                and server_state.get("scope") != "shared"
            ):
                raise RuntimeError("Production WebSocket Server Master is not shared.")
        except Exception:
            await close_websocket_once(code=1013, reason="WebSocket server control unavailable")
            return
        if server_state.get("enabled") is not True:
            await close_websocket_once(code=1012, reason="WebSocket server is disabled")
            return

        connection_id = uuid4().hex
        if shared_guard is not None:
            try:
                reserved = await shared_guard.acquire_websocket(connection_id)
            except Exception:
                await close_websocket_once(code=1013, reason="Shared connection protection unavailable")
                return
            if not reserved:
                await close_websocket_once(code=1013, reason="WebSocket capacity reached")
                return

        principal = None
        ack_consumer_id = None
        lease_refresh_task = None
        pair_demand_lease: PairDemandLease | None = None
        try:
            await websocket.accept()
            websocket_connections.add(websocket)

            # Close the admission race where Server Master switches OFF after
            # the pre-accept check but before this socket enters the active set.
            # Once registered, later OFF transitions are handled by the process
            # supervisor; this read covers the gap before registration.
            try:
                latest_server_state = await websocket_server_control.get_websocket_server_state()
                if not _websocket_server_control_allows_provider_start(
                    latest_server_state,
                    production=config.app_env.strip().lower() == "production",
                ):
                    await close_websocket_once(
                        code=1012,
                        reason="WebSocket server disabled during connection admission",
                    )
                    return
            except Exception:
                await close_websocket_once(
                    code=1013,
                    reason="WebSocket server control unavailable during connection admission",
                )
                return

            try:
                auth_message = await asyncio.wait_for(
                    websocket.receive_json(),
                    timeout=5.0,
                )
            except (asyncio.TimeoutError, ValueError):
                await close_websocket_once(code=4401, reason="Authentication required")
                return
            except WebSocketDisconnect:
                return

            supplied_token = None
            ticket_auth = False
            ticket_series_identity = None
            if not isinstance(auth_message, dict) or auth_message.get("type") != "auth":
                await close_websocket_once(code=4401, reason="Authentication failed")
                return
            supplied_ticket = auth_message.get("ticket")
            if isinstance(supplied_ticket, str) and supplied_ticket:
                try:
                    raw_ticket_series = auth_message.get("series")
                    if raw_ticket_series is None and config.app_env.strip().lower() != "production":
                        ticket_series_identity = None
                    else:
                        if not isinstance(raw_ticket_series, dict):
                            raise ValueError("Canonical OHLCV series identity is required.")
                        ticket_series_identity = normalize_ohlcv_ticket_identity({
                            **raw_ticket_series,
                            "canonicalInstrumentId": auth_message.get("canonicalInstrumentId"),
                        })
                    if ticket_series_identity is None:
                        subject = await application.state.websocket_ticket_store.consume_websocket_ticket(
                            supplied_ticket, purpose=WEBSOCKET_TICKET_PURPOSE, origin=origin,
                        )
                    else:
                        subject = await application.state.websocket_ticket_store.consume_websocket_ticket(
                            supplied_ticket, purpose=WEBSOCKET_TICKET_PURPOSE, origin=origin,
                            expected_series_identity=ticket_series_identity,
                        )
                except ValueError:
                    await close_websocket_once(code=4400, reason="Canonical OHLCV ticket identity is invalid")
                    return
                except Exception:
                    await close_websocket_once(code=1013, reason="WebSocket ticket protection unavailable")
                    return
                if not isinstance(subject, str) or not subject:
                    await close_websocket_once(code=4401, reason="Authentication ticket is invalid or expired")
                    return
                principal = VerifiedPrincipal(subject=subject, issuer="", audience="", auth_time=0)
                ticket_auth = True
            else:
                supplied_token = auth_message.get("token")
                if config.app_env.strip().lower() == "production" or not isinstance(supplied_token, str) or not supplied_token:
                    await close_websocket_once(code=4401, reason="Authentication ticket is required")
                    return
                try:
                    principal = await asyncio.to_thread(application.state.identity_verifier.verify, supplied_token)
                except IdentityProviderUnavailable:
                    await close_websocket_once(code=1013, reason="Identity verification unavailable")
                    return
                except IdentityVerificationError:
                    await close_websocket_once(code=4401, reason="Authentication failed")
                    return
                except Exception:
                    await close_websocket_once(code=1013, reason="Identity verification unavailable")
                    return

            # The Redis lease and durable receipt namespace already includes the
            # verified Firebase subject. Use one stable ACK consumer per account;
            # never let an unauthenticated client field select another device's
            # lease/receipt namespace. Device-level fan-out requires a future
            # server-issued, account-bound installation credential.
            ack_consumer_id = "account-v1"

            lease_loop = asyncio.get_running_loop()
            lease_ttl = float(config.websocket_lease_seconds)
            if shared_guard is not None and (not math.isfinite(lease_ttl) or lease_ttl <= 0):
                await close_websocket_once(code=1013, reason="Invalid WebSocket capacity lease")
                return
            account_lease_started = lease_loop.time()
            if shared_guard is not None:
                try:
                    account_reserved = await shared_guard.acquire_websocket(
                        connection_id, principal.subject
                    )
                except Exception:
                    await close_websocket_once(code=1013, reason="Shared connection protection unavailable")
                    return
                if not account_reserved:
                    await close_websocket_once(code=1013, reason="Account WebSocket capacity reached")
                    return


            # Keep the shared Redis capacity lease alive even when the socket is idle.
            # Deadlines use monotonic time and are anchored before each Redis round trip.
            lease_safety_margin = min(1.0, lease_ttl * 0.1)
            lease_refresh_interval = (
                _websocket_lease_refresh_interval_seconds(connection_id, lease_ttl)
                if shared_guard is not None else float("inf")
            )
            lease_started = account_lease_started
            connection_lease_deadline = (
                _websocket_lease_deadline_from_start(lease_started, lease_ttl, lease_safety_margin)
                if shared_guard is not None else float("inf")
            )
            if shared_guard is not None and lease_loop.time() >= connection_lease_deadline:
                await close_websocket_once(code=1013, reason="WebSocket capacity lease acquisition arrived too late")
                return
            next_connection_lease_refresh = (
                _websocket_lease_next_refresh_at(
                    lease_loop.time(), connection_lease_deadline, lease_refresh_interval
                )
                if shared_guard is not None else float("inf")
            )
            lease_refresh_lock = asyncio.Lock()

            def consume_task_result(task: asyncio.Task) -> None:
                try:
                    task.exception()
                except (asyncio.CancelledError, Exception):
                    pass

            async def renew_connection_lease() -> bool:
                nonlocal connection_lease_deadline, next_connection_lease_refresh
                if shared_guard is None:
                    return True
                async with lease_refresh_lock:
                    if lease_loop.time() >= connection_lease_deadline:
                        await close_websocket_once(code=1013, reason="WebSocket capacity lease expired")
                        return False
                    # Another task may have renewed while this caller waited for the lock.
                    if lease_loop.time() < next_connection_lease_refresh:
                        return True
                    renewal_started = lease_loop.time()
                    try:
                        lease_valid = await shared_guard.renew_websocket(
                            connection_id, principal.subject
                        )
                    except Exception:
                        await close_websocket_once(code=1013, reason="Shared connection protection unavailable")
                        return False
                    if not lease_valid:
                        await close_websocket_once(code=1013, reason="WebSocket capacity lease expired")
                        return False
                    candidate_deadline = _websocket_lease_deadline_from_start(
                        renewal_started, lease_ttl, lease_safety_margin
                    )
                    renewal_completed = lease_loop.time()
                    if renewal_completed >= candidate_deadline:
                        await close_websocket_once(code=1013, reason="WebSocket capacity lease renewal arrived too late")
                        return False
                    try:
                        candidate_next_refresh = _websocket_lease_next_refresh_at(
                            renewal_completed, candidate_deadline, lease_refresh_interval
                        )
                    except ValueError:
                        await close_websocket_once(code=1013, reason="WebSocket lease refresh schedule unavailable")
                        return False
                    connection_lease_deadline = candidate_deadline
                    next_connection_lease_refresh = candidate_next_refresh
                    if pair_demand_lease is not None:
                        if pair_demand_registry is None:
                            await close_websocket_once(code=1013, reason="Pair demand protection unavailable")
                            return False
                        try:
                            pair_renewed = await pair_demand_registry.renew(pair_demand_lease)
                        except PairDemandUnavailable:
                            await close_websocket_once(code=1013, reason="Pair demand renewal unavailable")
                            return False
                        if not pair_renewed:
                            await close_websocket_once(code=1013, reason="Pair demand lease expired")
                            return False
                    return True

            async def send_with_connection_lease(payload: dict[str, object]) -> None:
                if shared_guard is None:
                    await websocket.send_json(payload)
                    return
                now = lease_loop.time()
                if now >= connection_lease_deadline:
                    await close_websocket_once(code=1013, reason="WebSocket capacity lease expired")
                    raise WebSocketDisconnect(code=1013)
                if now >= next_connection_lease_refresh:
                    if not await renew_connection_lease():
                        raise WebSocketDisconnect(code=1013)
                remaining = connection_lease_deadline - lease_loop.time()
                if remaining <= 0:
                    await close_websocket_once(code=1013, reason="WebSocket capacity lease expired")
                    raise WebSocketDisconnect(code=1013)
                send_task = asyncio.create_task(websocket.send_json(payload))
                done, _ = await asyncio.wait({send_task}, timeout=remaining)
                if send_task not in done:
                    send_task.cancel()
                    try:
                        await close_websocket_once(code=1013, reason="WebSocket send exceeded connection lease")
                    except Exception:
                        pass
                    send_task.add_done_callback(consume_task_result)
                    raise WebSocketDisconnect(code=1013)
                await send_task

            async def connection_lease_refresh_loop() -> None:
                while True:
                    delay = max(0.0, next_connection_lease_refresh - lease_loop.time())
                    await asyncio.sleep(delay)
                    # Server Master is checked once per backend process by the
                    # shared control supervisor; this loop only renews capacity.
                    if not await renew_connection_lease():
                        return

            if shared_guard is not None:
                lease_refresh_task = asyncio.create_task(connection_lease_refresh_loop())

            ack_protocol_enabled = (
                config.websocket_consumer_ack_enabled
                and ack_receipt_store is not None
                and ack_redis_client is not None
                and ack_consumer_id is not None
            )
            status_message = {
                "type": "market_data.status",
                "version": 1,
                "dataset": config.databento_dataset,
                "schema": "ohlcv",
                "instruments": list(config.allowed_roots),
                "quality": {
                    "state": current_websocket_feed_state(),
                    "lastEventTsNs": None if ingestion.last_event_ns is None else str(ingestion.last_event_ns),
                    "lastReceiveTsNs": None if ingestion.last_receive_ns is None else str(ingestion.last_receive_ns),
                    "detail": "Authenticated OHLCV subscription is available; no order-book stream is provided.",
                },
            }
            if ack_protocol_enabled:
                status_message["consumerAckProtocolVersion"] = 1
            await send_with_connection_lease(status_message)

            subscription = None
            demand_lease = None
            ack_lease = None
            ack_ledger = None
            ack_series_key = None
            try:
                try:
                    request = await asyncio.wait_for(websocket.receive_json(), timeout=10.0)
                except asyncio.TimeoutError:
                    await close_websocket_once(code=4408, reason="Subscription request timed out")
                    return
                if not isinstance(request, dict) or request.get("type") != "market_data.subscribe" or request.get("version") != 1:
                    await close_websocket_once(code=4400, reason="A version 1 OHLCV subscription is required")
                    return
                cursor_value = request.get("cursor")
                request_cursor: int | None = None
                if "cursor" in request:
                    if (
                        not isinstance(cursor_value, str)
                        or not cursor_value.isascii()
                        or not cursor_value.isdigit()
                        or len(cursor_value) > 19
                    ):
                        await close_websocket_once(code=4400, reason="Invalid durable replay cursor")
                        return
                    request_cursor = int(cursor_value)
                    if request_cursor > MAX_SQLITE_CURSOR:
                        await close_websocket_once(code=4400, reason="Invalid durable replay cursor")
                        return
                identity = request.get("series")
                if not isinstance(identity, dict):
                    await close_websocket_once(code=4400, reason="Exact OHLCV series identity is required")
                    return
                provider_id = identity.get("provider", "databento")
                dataset = identity.get("dataset")
                raw_symbol = identity.get("rawSymbol")
                series_type = identity.get("seriesType", "contract")
                timeframe = identity.get("timeframe")
                bucket_policy = identity.get("bucketPolicy")
                calendar_id = identity.get("calendarId", "")
                calendar_version = identity.get("calendarVersion", "")
                publisher_id = identity.get("publisherId")
                instrument_id = identity.get("instrumentId")
                canonical_id = request.get("canonicalInstrumentId")
                if (
                    not isinstance(provider_id, str)
                    or not provider_id.strip()
                    or len(provider_id) > MAX_WEBSOCKET_PROVIDER_LENGTH
                    or not provider_id.isascii()
                    or not all(char.isalnum() or char in "._-" for char in provider_id)
                    or provider_id != provider_id.lower()
                    or not isinstance(dataset, str)
                    or not dataset.strip()
                    or len(dataset) > MAX_WEBSOCKET_DATASET_LENGTH
                    or not dataset.isascii()
                    or not all(char.isalnum() or char in "._-" for char in dataset)
                    or not isinstance(series_type, str)
                    or series_type != "contract"
                    or not isinstance(raw_symbol, str) or not raw_symbol.strip()
                    or len(raw_symbol) > MAX_WEBSOCKET_RAW_SYMBOL_LENGTH
                    or not isinstance(timeframe, str)
                    or not timeframe or len(timeframe) > MAX_WEBSOCKET_TIMEFRAME_LENGTH
                    or (bucket_policy is not None and (
                        not isinstance(bucket_policy, str)
                        or bucket_policy not in SUPPORTED_BUCKET_POLICIES
                    ))
                    or not isinstance(publisher_id, int) or isinstance(publisher_id, bool) or publisher_id <= 0
                    or not isinstance(instrument_id, int) or isinstance(instrument_id, bool) or instrument_id <= 0
                    or not isinstance(canonical_id, str)
                    or len(canonical_id) != MAX_WEBSOCKET_CANONICAL_ID_LENGTH
                    or not canonical_id.strip()
                ):
                    await close_websocket_once(code=4400, reason="Invalid or unsupported OHLCV series identity")
                    return
                if not websocket_timeframe_allowed(
                    timeframe if isinstance(timeframe, str) else "",
                    second_timeframes_enabled=config.websocket_live_second_timeframes_enabled,
                    allowed_second_timeframes=config.websocket_live_second_timeframes,
                ):
                    await close_websocket_once(
                        code=4403,
                        reason="Second-based live WebSocket timeframes are disabled",
                    )
                    return

                if ticket_auth and ticket_series_identity is not None:
                    try:
                        requested_ticket_identity = normalize_ohlcv_ticket_identity({
                            "provider": provider_id,
                            "dataset": dataset,
                            "publisherId": publisher_id,
                            "instrumentId": instrument_id,
                            "seriesType": series_type,
                            "rawSymbol": raw_symbol,
                            "timeframe": timeframe,
                            "bucketPolicy": bucket_policy or bucket_policy_for_timeframe(timeframe),
                            "calendarId": calendar_id,
                            "calendarVersion": calendar_version,
                            "canonicalInstrumentId": canonical_id,
                        })
                    except ValueError:
                        await close_websocket_once(code=4400, reason="Invalid ticket-bound OHLCV identity")
                        return
                    if requested_ticket_identity != ticket_series_identity:
                        await close_websocket_once(code=4403, reason="WebSocket ticket is bound to another OHLCV series")
                        return

                # Use the canonical resolver spelling for both the snapshot
                # query and the live fan-out identity. Authorization already
                # compares normalized symbols; leaving the request spelling here
                # would otherwise authorize lowercase/whitespace variants but
                # silently subscribe them to a different stream key.
                provider_id = provider_id.strip()
                dataset = dataset.strip().upper()
                series_type = series_type.strip().lower()
                raw_symbol = raw_symbol.strip().upper()
                canonical_id = canonical_id.strip()

                try:
                    bucket_start_ns(0, timeframe)
                except InvalidOhlcvBar:
                    await close_websocket_once(code=4400, reason="Unsupported OHLCV timeframe")
                    return
                if bucket_policy is None:
                    bucket_policy = bucket_policy_for_timeframe(timeframe)

                def has_series_access() -> bool:
                    mapping = application.state.instrument_registry.resolve_provider_mapping(
                        provider=provider_id,
                        dataset=dataset,
                        publisher_id=publisher_id,
                        instrument_id=instrument_id,
                        timestamp_ns=time.time_ns(),
                    )
                    if (
                        mapping is None
                        or mapping.raw_symbol != raw_symbol.strip().upper()
                        or mapping.canonical_id != canonical_id.strip()
                    ):
                        return False
                    instrument = application.state.instrument_registry.get_instrument(canonical_id)
                    if instrument is None or not instrument.is_active:
                        return False
                    if bucket_policy in SUPPORTED_BUCKET_POLICIES and not _calendar_identity_matches(
                        instrument,
                        timeframe=timeframe,
                        bucket_policy=bucket_policy,
                        calendar_id=calendar_id,
                        calendar_version=calendar_version,
                        calendar_registry=application.state.session_calendar_registry,
                    ):
                        return False
                    return application.state.instrument_entitlements.has_access(
                        subject=principal.subject,
                        canonical_instrument_id=canonical_id,
                    )

                try:
                    authorized = await asyncio.to_thread(has_series_access)
                except Exception:
                    authorized = False
                if not authorized:
                    await close_websocket_once(code=4403, reason="Instrument access denied")
                    return

                if pair_demand_registry is not None:
                    try:
                        canonical_instrument = await asyncio.to_thread(
                            instrument_registry.get_instrument, canonical_id
                        )
                        if canonical_instrument is None or not canonical_instrument.is_active:
                            raise ValueError("canonical instrument is no longer active")
                        pair_demand_lease = await pair_demand_registry.acquire(
                            PairDemandIdentity(
                                provider=provider_id,
                                venue=canonical_instrument.venue.lower(),
                                dataset=dataset,
                                canonical_instrument_id=canonical_id,
                            )
                        )
                    except Exception:
                        await close_websocket_once(code=1013, reason="Pair demand protection unavailable")
                        return
                elif config.app_env.strip().lower() == "production":
                    await close_websocket_once(code=1013, reason="Shared pair demand protection is required")
                    return

                if ack_protocol_enabled:
                    try:
                        ack_series_identity = {
                            "provider": provider_id,
                            "dataset": dataset,
                            "publisherId": publisher_id,
                            "instrumentId": instrument_id,
                            "seriesType": series_type,
                            "rawSymbol": raw_symbol,
                            "timeframe": timeframe,
                            "bucketPolicy": bucket_policy,
                            "calendarId": calendar_id,
                            "calendarVersion": calendar_version,
                            "canonicalInstrumentId": canonical_id,
                        }
                        ack_series_key = ack_receipt_store.series_key_for(ack_series_identity)
                        ack_lease = RedisOhlcvAckConsumerLease(
                            ack_redis_client,
                            account_subject=principal.subject,
                            consumer_id=ack_consumer_id,
                            series_key=ack_series_key,
                            ttl_ms=config.websocket_lease_seconds * 1000,
                        )
                        # Win the exclusive Redis lease before allocating the
                        # durable fence; a losing contender must not invalidate
                        # the active owner's receipt commits.
                        await ack_lease.acquire()
                        fencing_token = await asyncio.to_thread(
                            ack_receipt_store.allocate_fencing_token,
                            account_subject=principal.subject,
                            consumer_id=ack_consumer_id,
                            series_key=ack_series_key,
                        )
                        ack_lease.set_fencing_token(fencing_token)
                        # Confirm the lease survived the SQLite fence allocation;
                        # if it expired while the DB was busy, fail closed.
                        await ack_lease.assert_owned()
                    except Exception:
                        await close_websocket_once(code=1013, reason="ACK consumer protection unavailable")
                        return

                # The synthetic fixture exercises route-level demand ownership
                # without creating or enabling any external provider connection.
                if provider_id == "offline-fixture":
                    try:
                        demand_lease = await provider_demand_coordinator.acquire(
                            connection_id,
                            ProviderDemandKey(
                                source="offline-fixture",
                                venue="synthetic",
                                dataset=dataset,
                                instrument=canonical_id,
                                symbology="raw_symbol",
                                channel=f"ohlcv:{timeframe}",
                            ),
                        )
                    except Exception:
                        await close_websocket_once(code=1013, reason="Offline demand coordinator unavailable")
                        return

                # No await occurs between durable high-water capture, snapshot
                # query, and stream registration. Ingestion and fan-out share this
                # event loop, so later accepted revisions enter the queue with a
                # strictly newer durable outbox cursor.
                replica_store = application.state.ohlcv_replica_store
                replica_redis_client = application.state.ohlcv_replica_redis_client
                if replica_store is not None:
                    (
                        subscription, snapshot_bars, total, replica_snapshot_meta,
                    ) = subscribe_replica_snapshot(
                        replica_store,
                        stream_hub,
                        dataset=dataset,
                        publisher_id=publisher_id,
                        instrument_id=instrument_id,
                        raw_symbol=raw_symbol,
                        timeframe=timeframe,
                        limit=max_ohlcv_response_bars,
                        bucket_policy=bucket_policy,
                        calendar_id=calendar_id,
                        calendar_version=calendar_version,
                        provider=provider_id,
                        series_type=series_type,
                    )
                    snapshot_cursor = replica_snapshot_meta["cursor"]
                else:
                    snapshot_cursor = ohlcv_store.outbox_high_water()
                    subscription, snapshot_bars, total = stream_hub.subscribe_snapshot(
                        ohlcv_pipeline,
                        dataset=dataset,
                        publisher_id=publisher_id,
                        instrument_id=instrument_id,
                        raw_symbol=raw_symbol,
                        timeframe=timeframe,
                        bucket_policy=bucket_policy,
                        calendar_id=calendar_id,
                        calendar_version=calendar_version,
                        limit=max_ohlcv_response_bars,
                        durable_cursor=snapshot_cursor,
                        provider=provider_id,
                        series_type=series_type,
                    )
                if ack_protocol_enabled:
                    ack_ledger = OhlcvAckEventLedger(subscription.stream_id)
                replay_events: list[dict[str, object]] = []
                replay_fallback_reason: str | None = None
                replay_end_cursor = snapshot_cursor
                if request_cursor is not None:
                    if replica_store is not None:
                        try:
                            replica_checkpoint = await asyncio.to_thread(replica_store.checkpoint)
                            if replica_checkpoint is None:
                                replay_fallback_reason = "replica_checkpoint_unavailable"
                            else:
                                replay_result = await asyncio.to_thread(
                                    replay_replica_history,
                                    replica_redis_client,
                                    stream_key=application.state.ohlcv_replica_stream_key,
                                    checkpoint=replica_checkpoint,
                                    after_cursor=request_cursor,
                                    series_identity={
                                        "provider": provider_id,
                                        "dataset": dataset,
                                        "publisherId": publisher_id,
                                        "instrumentId": instrument_id,
                                        "seriesType": series_type,
                                        "rawSymbol": raw_symbol,
                                        "timeframe": timeframe,
                                        "bucketPolicy": bucket_policy,
                                        "calendarId": calendar_id,
                                        "calendarVersion": calendar_version,
                                    },
                                )
                                if replay_result.get("status") != "ok":
                                    replay_fallback_reason = str(
                                        replay_result.get("reason", "replica_replay_unavailable")
                                    )
                                else:
                                    replay_events = replay_result.get("events", [])
                                    replay_end_cursor = replay_result.get("next_cursor", snapshot_cursor)
                                    if not isinstance(replay_events, list) or type(replay_end_cursor) is not int:
                                        replay_events = []
                                        replay_fallback_reason = "invalid_replica_replay_result"
                        except Exception:
                            replay_fallback_reason = "replica_replay_storage_unavailable"
                    else:
                        replay_after = request_cursor
                        while True:
                            try:
                                replay_page = await asyncio.to_thread(
                                    ohlcv_store.replay_outbox,
                                    after_cursor=replay_after,
                                    provider=provider_id,
                                    dataset=dataset,
                                    publisher_id=publisher_id,
                                    instrument_id=instrument_id,
                                    series_type=series_type,
                                    raw_symbol=raw_symbol,
                                    timeframe=timeframe,
                                    bucket_policy=bucket_policy,
                                    calendar_id=calendar_id,
                                    calendar_version=calendar_version,
                                    limit=min(500, MAX_WEBSOCKET_REPLAY_EVENTS + 1 - len(replay_events)),
                                )
                            except Exception:
                                replay_fallback_reason = "replay_storage_unavailable"
                                break
                            if replay_page.get("status") != "ok":
                                replay_fallback_reason = str(replay_page.get("reason", "replay_unavailable"))
                                break
                            page_events = replay_page.get("events", [])
                            if not isinstance(page_events, list):
                                replay_fallback_reason = "invalid_replay_page"
                                break
                            if len(replay_events) + len(page_events) > MAX_WEBSOCKET_REPLAY_EVENTS:
                                replay_fallback_reason = "replay_backlog_exceeds_limit"
                                break
                            replay_events.extend(page_events)
                            next_cursor = replay_page.get("next_cursor")
                            if not isinstance(next_cursor, int) or isinstance(next_cursor, bool):
                                replay_fallback_reason = "invalid_replay_cursor"
                                break
                            replay_end_cursor = next_cursor
                            if not replay_page.get("has_more"):
                                break
                            if next_cursor <= replay_after:
                                replay_fallback_reason = "replay_cursor_did_not_advance"
                                break
                            replay_after = next_cursor

                feed_state = current_websocket_feed_state() if provider_id == "databento" else "disconnected"
                snapshot_state = (
                    "unavailable" if not snapshot_bars
                    else "degraded" if feed_state in ("degraded", "recovering")
                    else "ready"
                )
                if request_cursor is not None and replay_fallback_reason is None:
                    # Reserve the replay sequence range before yielding to the
                    # socket so concurrently queued live events start after it.
                    subscription.watermark = len(replay_events)
                    await send_with_connection_lease({
                        "type": "market_data.ohlcv.replay_started",
                        "version": 1,
                        "fromCursor": str(request_cursor),
                        "throughCursor": str(replay_end_cursor),
                        "streamId": subscription.stream_id,
                        "count": len(replay_events),
                        "cursorScope": "global-outbox-filtered-by-exact-series",
                    })
                    for replay_sequence, event in enumerate(replay_events, start=1):
                        replay_bar = event.get("bar", {})
                        replay_payload = dict(event)
                        replay_payload["streamId"] = subscription.stream_id
                        replay_payload["sequence"] = replay_sequence
                        replay_payload["emittedAtNs"] = str(time.time_ns())
                        replay_payload["isFinal"] = isinstance(replay_bar, dict) and replay_bar.get("completeness") == "complete"
                        replay_payload["cursor"] = str(event["cursor"])
                        replay_payload["replayed"] = True
                        replay_payload = attest_ohlcv_stream_event(replay_payload, generation_id=subscription.stream_id)
                        await send_with_connection_lease(replay_payload)
                        if ack_protocol_enabled:
                            try:
                                ack_ledger.record_sent_event(replay_payload)
                            except OhlcvAckProtocolError:
                                await close_websocket_once(code=1011, reason="ACK event contract unavailable")
                                return
                    try:
                        stream_hub.merge_replay_boundary(
                            subscription, replay_events, replay_end_cursor,
                        )
                    except (OhlcvStreamResnapshotRequired, ValueError):
                        await send_with_connection_lease({
                            "type": "market_data.ohlcv.resnapshot_required",
                            "version": 1,
                            "reason": "live_queue_handoff_failed",
                            "requestedCursor": str(request_cursor),
                            "snapshotCursor": str(snapshot_cursor),
                        })
                        await close_websocket_once(code=1013, reason="Resnapshot required")
                        return
                    await send_with_connection_lease({
                        "type": "market_data.ohlcv.replay_complete",
                        "version": 1,
                        "cursor": str(replay_end_cursor),
                        "count": len(replay_events),
                    })
                else:
                    if request_cursor is not None:
                        await send_with_connection_lease({
                            "type": "market_data.ohlcv.resnapshot_required",
                            "version": 1,
                            "reason": replay_fallback_reason or "replay_unavailable",
                            "requestedCursor": str(request_cursor),
                            "snapshotCursor": str(snapshot_cursor),
                        })
                    await send_with_connection_lease({
                        "type": "market_data.ohlcv.snapshot",
                        "version": 1,
                        "state": snapshot_state,
                        "feedState": feed_state,
                        "timestampUnit": "nanoseconds",
                        "priceRepresentation": "decimal-string",
                        "count": len(snapshot_bars),
                        "truncated": total > len(snapshot_bars),
                        "detail": None if snapshot_bars else "No validated bars match this exact series yet.",
                        "streamId": subscription.stream_id,
                        "watermark": subscription.watermark,
                        "cursor": str(subscription.durable_cursor),
                        "cursorScope": "global-outbox-filtered-by-exact-series",
                        "bars": [
                            {
                                "dataset": bar.dataset,
                                "provider": bar.provider,
                                "publisherId": bar.publisher_id,
                                "instrumentId": bar.instrument_id,
                                "rawSymbol": bar.raw_symbol,
                                "seriesType": bar.series_type,
                                "timeframe": bar.timeframe,
                                "bucketPolicy": bar.bucket_policy,
                                "calendarId": bar.calendar_id,
                                "calendarVersion": bar.calendar_version,
                                "tsStartNs": str(bar.ts_start_ns),
                                "open": decimal_to_string(bar.open),
                                "high": decimal_to_string(bar.high),
                                "low": decimal_to_string(bar.low),
                                "close": decimal_to_string(bar.close),
                                "volume": decimal_to_string(bar.volume),
                                "tsEventNs": str(bar.ts_event_ns),
                                "tsReceivedNs": str(bar.ts_received_ns),
                                "tsProviderOutNs": None if bar.ts_provider_out_ns is None else str(bar.ts_provider_out_ns),
                                "sequence": bar.sequence,
                                "sequenceOrigin": bar.sequence_origin,
                                "origin": bar.origin,
                                "completeness": bar.completeness,
                            }
                            for bar in snapshot_bars
                        ],
                    })
                receive_task = asyncio.create_task(websocket.receive_text())
                queue_task = None
                ping_timestamps: deque[float] = deque()
                loop = asyncio.get_running_loop()
                next_entitlement_check = loop.time() + WEBSOCKET_AUTHORIZATION_RECHECK_SECONDS
                next_ack_lease_refresh = (
                    loop.time() + max(1.0, config.websocket_lease_seconds / 3)
                    if ack_lease is not None else float("inf")
                )
                try:
                    while True:
                        if subscription.overflowed:
                            await close_websocket_once(code=1013, reason="OHLCV client queue overflow; reconnect and resnapshot")
                            return
                        queue_task = asyncio.create_task(subscription.queue.get())
                        done, _ = await asyncio.wait(
                            {receive_task, queue_task},
                            timeout=max(0.0, min(next_entitlement_check, next_ack_lease_refresh) - loop.time()),
                            return_when=asyncio.FIRST_COMPLETED,
                        )
                        # Revalidate on a monotonic deadline independent of market
                        # update frequency. A busy stream must not postpone access
                        # revocation checks indefinitely.
                        if ack_lease is not None and loop.time() >= next_ack_lease_refresh:
                            if not await ack_lease.renew():
                                await close_websocket_once(code=1013, reason="ACK consumer lease expired")
                                return
                            next_ack_lease_refresh = loop.time() + max(1.0, config.websocket_lease_seconds / 3)
                        if loop.time() >= next_entitlement_check:
                            if ticket_auth:
                                await close_websocket_once(code=1013, reason="WebSocket authentication renewal timed out")
                                return
                            try:
                                refreshed_principal = await asyncio.to_thread(application.state.identity_verifier.verify, supplied_token)
                            except IdentityProviderUnavailable:
                                await close_websocket_once(code=1013, reason="Identity verification unavailable")
                                return
                            except IdentityVerificationError:
                                await close_websocket_once(code=4401, reason="Authentication expired or revoked")
                                return
                            except Exception:
                                await close_websocket_once(code=1013, reason="Identity verification unavailable")
                                return
                            if refreshed_principal != principal:
                                await close_websocket_once(code=4401, reason="Authenticated identity changed")
                                return
                            try:
                                still_authorized = await asyncio.to_thread(has_series_access)
                            except Exception:
                                still_authorized = False
                            if not still_authorized:
                                await close_websocket_once(code=4403, reason="Instrument access revoked")
                                return
                            next_entitlement_check = loop.time() + WEBSOCKET_AUTHORIZATION_RECHECK_SECONDS
                        if not done:
                            if queue_task is not None and not queue_task.done():
                                queue_task.cancel()
                                try:
                                    await queue_task
                                except asyncio.CancelledError:
                                    pass
                                queue_task = None
                            continue
                        if receive_task in done:
                            try:
                                client_message = receive_task.result()
                            except WebSocketDisconnect:
                                return
                            if client_message == "ping":
                                if not _allow_websocket_ping(ping_timestamps, loop.time()):
                                    await close_websocket_once(code=1008, reason="WebSocket ping rate limit exceeded")
                                    return
                                await send_with_connection_lease({"type": "market_data.pong", "version": 1})
                            else:
                                try:
                                    control = json.loads(client_message)
                                except (TypeError, ValueError):
                                    control = None
                                if isinstance(control, dict) and control.get("type") == "market_data.ack":
                                    if (
                                        not ack_protocol_enabled
                                        or ack_ledger is None
                                        or ack_lease is None
                                        or ack_series_key is None
                                        or ack_consumer_id is None
                                    ):
                                        await close_websocket_once(code=1008, reason="Consumer ACK is not enabled for this session")
                                        return
                                    try:
                                        acknowledged_event, duplicate = ack_ledger.resolve_ack(control)
                                        await ack_lease.assert_owned()
                                        receipt = await asyncio.to_thread(
                                            ack_receipt_store.commit_receipt,
                                            account_subject=principal.subject,
                                            consumer_id=ack_consumer_id,
                                            series_key=ack_series_key,
                                            cursor=acknowledged_event.cursor,
                                            event_id=acknowledged_event.event_id,
                                            event_digest=acknowledged_event.event_digest,
                                            stream_id=acknowledged_event.stream_id,
                                            sequence=acknowledged_event.sequence,
                                            fencing_token=ack_lease.fencing_token,
                                        )
                                        # The lease may expire or be replaced while
                                        # SQLite is committing. Renew it after the
                                        # durable write and before acknowledging the
                                        # client; otherwise a stale socket could
                                        # confirm work after losing ownership.
                                        if not await ack_lease.renew():
                                            raise OhlcvAckConsumerLeaseLost(
                                                "ACK consumer lease was lost during receipt commit."
                                            )
                                        next_ack_lease_refresh = (
                                            loop.time() + max(1.0, config.websocket_lease_seconds / 3)
                                        )
                                        if not duplicate:
                                            ack_ledger.commit_ack(acknowledged_event)
                                        await send_with_connection_lease({
                                            "type": "market_data.acknowledged",
                                            "version": 1,
                                            "accepted": True,
                                            "duplicate": bool(receipt["duplicate"]),
                                            "sequence": acknowledged_event.sequence,
                                            "committedCursor": receipt["committed_cursor"],
                                            "receiptVersion": receipt["receipt_version"],
                                        })
                                    except OhlcvAckProtocolError:
                                        await send_with_connection_lease({
                                            "type": "market_data.ack_rejected",
                                            "version": 1,
                                            "reason": "invalid_or_stale_ack",
                                        })
                                        await close_websocket_once(code=1008, reason="Invalid durable ACK")
                                        return
                                    except OhlcvConsumerReceiptError:
                                        await send_with_connection_lease({
                                            "type": "market_data.ack_rejected",
                                            "version": 1,
                                            "reason": "receipt_conflict_or_stale",
                                        })
                                        await close_websocket_once(code=1008, reason="Durable ACK receipt rejected")
                                        return
                                    except OhlcvAckConsumerLeaseError:
                                        await close_websocket_once(code=1013, reason="ACK consumer lease unavailable")
                                        return
                                    except Exception:
                                        await close_websocket_once(code=1013, reason="Durable ACK storage unavailable")
                                        return
                                elif not ticket_auth or not isinstance(control, dict) or control.get("type") != "auth.renew" or not isinstance(control.get("ticket"), str):
                                    await close_websocket_once(code=1008, reason="Unsupported client message")
                                    return
                                else:
                                    try:
                                        renewal_series = control.get("series")
                                        if ticket_series_identity is None and config.app_env.strip().lower() != "production" and renewal_series is None:
                                            renewal_identity = None
                                        else:
                                            if not isinstance(renewal_series, dict):
                                                raise ValueError("Canonical OHLCV renewal identity is required.")
                                            renewal_identity = normalize_ohlcv_ticket_identity({
                                                **renewal_series,
                                                "canonicalInstrumentId": control.get("canonicalInstrumentId"),
                                            })
                                            if renewal_identity != ticket_series_identity:
                                                await close_websocket_once(code=4403, reason="Renewal identity does not match the active series")
                                                return
                                        if renewal_identity is None:
                                            renewed_subject = await application.state.websocket_ticket_store.consume_websocket_ticket(
                                                control["ticket"], purpose=WEBSOCKET_TICKET_PURPOSE, origin=origin,
                                            )
                                        else:
                                            renewed_subject = await application.state.websocket_ticket_store.consume_websocket_ticket(
                                                control["ticket"], purpose=WEBSOCKET_TICKET_PURPOSE, origin=origin,
                                                expected_series_identity=renewal_identity,
                                            )
                                    except ValueError:
                                        await close_websocket_once(code=4400, reason="Canonical OHLCV renewal identity is invalid")
                                        return
                                    except Exception:
                                        await close_websocket_once(code=1013, reason="WebSocket ticket protection unavailable")
                                        return
                                    if renewed_subject != principal.subject:
                                        await close_websocket_once(code=4401, reason="Authentication renewal rejected")
                                        return
                                    try:
                                        still_authorized = await asyncio.to_thread(has_series_access)
                                    except Exception:
                                        still_authorized = False
                                    if not still_authorized:
                                        await close_websocket_once(code=4403, reason="Instrument access revoked")
                                        return
                                    next_entitlement_check = loop.time() + WEBSOCKET_AUTHORIZATION_RECHECK_SECONDS
                                    await send_with_connection_lease({"type": "market_data.auth.renewed", "version": 1})
                            receive_task = asyncio.create_task(websocket.receive_text())
                        if queue_task in done:
                            if subscription.overflowed:
                                await close_websocket_once(code=1013, reason="OHLCV client queue overflow; reconnect and resnapshot")
                                return
                            queued_event = queue_task.result()
                            await send_with_connection_lease(queued_event)
                            if ack_protocol_enabled:
                                try:
                                    ack_ledger.record_sent_event(queued_event)
                                except OhlcvAckProtocolError:
                                    await close_websocket_once(code=1011, reason="ACK event contract unavailable")
                                    return
                            queue_task = None
                        else:
                            queue_task.cancel()
                            try:
                                await queue_task
                            except asyncio.CancelledError:
                                pass
                            queue_task = None
                finally:
                    if queue_task is not None and not queue_task.done():
                        queue_task.cancel()
                        try:
                            await queue_task
                        except asyncio.CancelledError:
                            pass
                    receive_task.cancel()
                    try:
                        await receive_task
                    except (asyncio.CancelledError, WebSocketDisconnect):
                        pass
            except WebSocketDisconnect:
                return
            finally:
                if subscription is not None:
                    stream_hub.unsubscribe(subscription.stream_id)
                if ack_lease is not None:
                    try:
                        await ack_lease.release()
                    except Exception:
                        logging.getLogger("dezzta.websocket_ack").warning(
                            "ACK consumer lease release was not confirmed; Redis TTL expiry is the fallback."
                        )
                if pair_demand_lease is not None and pair_demand_registry is not None:
                    try:
                        await pair_demand_registry.release(pair_demand_lease)
                    except Exception:
                        logging.getLogger("dezzta.pair_demand").warning(
                            "Pair demand lease release was not confirmed; Redis expiry is the fallback."
                        )
                if demand_lease is not None:
                    try:
                        await provider_demand_coordinator.release_with_retry(
                            demand_lease,
                            attempts=3,
                            initial_delay=0.05,
                        )
                    except Exception:
                        logging.getLogger("dezzta.provider_demand").exception(
                            "offline provider-demand lease cleanup failed"
                        )

        finally:
            websocket_connections.discard(websocket)
            if lease_refresh_task is not None:
                lease_refresh_task.cancel()
                done, _ = await asyncio.wait({lease_refresh_task}, timeout=2.25)
                if done:
                    try:
                        await lease_refresh_task
                    except (asyncio.CancelledError, Exception):
                        pass
                else:
                    lease_refresh_task.add_done_callback(consume_task_result)
            if shared_guard is not None:
                try:
                    await shared_guard.release_websocket(
                        connection_id,
                        principal.subject if principal is not None else None,
                    )
                except Exception:
                    pass

    return application


app = create_app(
    biquote_quote_source_approved=os.getenv(
        "BIQUOTE_QUOTE_SOURCE_APPROVED", ""
    ).strip().lower() in {"1", "true", "yes", "on"},
)
