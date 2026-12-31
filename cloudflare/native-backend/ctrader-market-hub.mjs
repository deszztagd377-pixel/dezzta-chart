import { CtraderOpenApiLiveAdapter, refreshCtraderAccessToken } from "./ctrader-openapi-live.mjs";
import { SpotDailyQuotaGuard, SPOT_DAILY_QUOTA_POLICY } from "./spot-daily-quota-guard.mjs";
import { AccountDailyQuotaGuard } from "./account-daily-quota-guard.mjs";

const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

function validSymbol(value, env) {
  if (typeof value !== "string" || !/^[A-Za-z0-9._-]{1,32}$/.test(value)) return false;
  const configured = typeof env?.CTRADER_ALLOWED_SYMBOLS === "string"
    ? env.CTRADER_ALLOWED_SYMBOLS.trim()
    : "";
  const allowed = configured ? configured.split(",").map(item => item.trim()) : [];
  // If no optional DEZZTA allowlist is configured, the authenticated provider
  // symbol catalogue inside the adapter is authoritative.
  if (allowed.length === 0) return true;
  const normalized = allowed.map(item => item.toUpperCase().replace(/[^A-Z0-9]/g, ""));
  return allowed.every(item => /^[A-Za-z0-9._-]{1,32}$/.test(item)) &&
    normalized.every(item => item.length > 0) &&
    new Set(normalized).size === normalized.length &&
    allowed.includes(value);
}

const SOCKET_CLOSE_CONFIRM_TIMEOUT_MS = 1_000;

async function closeWebSocketAndConfirm(socket, code, reason) {
  if (!socket || socket.readyState === 3) return true;
  let resolveClosed;
  const closed = new Promise(resolve => { resolveClosed = resolve; });
  try {
    socket.addEventListener?.("close", () => resolveClosed(true), { once: true });
  } catch {}
  try {
    if (socket.readyState < 2) socket.close(code, reason);
  } catch {
    return false;
  }
  if (socket.readyState === 3) return true;
  let timeoutId;
  try {
    const timedOut = new Promise(resolve => {
      timeoutId = setTimeout(() => resolve(false), SOCKET_CLOSE_CONFIRM_TIMEOUT_MS);
    });
    await Promise.race([closed, timedOut]);
    return socket.readyState === 3;
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

/**
 * Single-account, single-symbol cTrader live market-data hub.
 * The adapter owns the broker WebSocket; this Durable Object owns its lifecycle
 * and downstream fanout. It never creates sequence numbers for cTrader.
 */
export class CtraderMarketHub {
  constructor(ctx, env, options = {}) {
    this.ctx = ctx;
    this.env = env ?? {};
    this.adapterFactory = options.adapterFactory ?? ((adapterEnv, callbacks) =>
      new CtraderOpenApiLiveAdapter({ env: adapterEnv, ...callbacks }));
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.tokenRefreshPromise = null;
    this.quotaGuard = options.quotaGuard ?? new SpotDailyQuotaGuard(ctx?.storage?.sql);
    this.accountQuotaGuard = options.accountQuotaGuard ?? new AccountDailyQuotaGuard(this.env.DB);
    this.accountFramesRemainingInQuotaReservation = 0;
    this.accountActiveQuotaReservedUntilMs = 0;
    this.framesRemainingInQuotaReservation = 0;
    this.activeQuotaReservedUntilMs = 0;
    this.quotaStopInProgress = false;
    this.adapter = null;
    this.activeSymbol = null;
    this.startPromise = null;
    this.startSymbol = null;
    this.startQueue = Promise.resolve();
    this.eventQueue = Promise.resolve();
    this.stopPromise = null;
    this.lifecycleGeneration = 0;
    this.pairSwitchInProgress = false;
    this.lastStatus = "stopped";
    this.lastError = null;
  }

  async resolveAdapterEnv() {
    const namespace = this.env.CTRADER_HUB;
    if (namespace && typeof namespace.idFromName === "function" &&
        typeof namespace.get === "function") {
      try {
        const globalId = namespace.idFromName("ctrader:market-data:global:v1");
        const stub = namespace.get(globalId);
        const response = await stub.fetch(new Request(
          "https://ctrader-hub.internal/internal/oauth/adapter-env",
          { method: "POST" },
        ));
        if (!response.ok) throw new Error("ctrader_shared_oauth_state_unavailable");
        const payload = await response.json();
        if (typeof payload?.accessToken !== "string" || !payload.accessToken.trim()) {
          throw new Error("ctrader_shared_oauth_access_token_missing");
        }
        return { ...this.env, CTRADER_ACCESS_TOKEN: payload.accessToken };
      } catch {
        throw new Error("ctrader_shared_oauth_state_unavailable");
      }
    }
    // Test-only / standalone adapter contexts without a namespace retain the
    // local resolver. Production per-user hubs always use the shared provider DO.
    return this.resolveLocalAdapterEnv();
  }

  async resolveLocalAdapterEnv() {
    const stored = await this.ctx.storage.get("ctraderOAuthTokenState");
    const refreshToken = typeof stored?.refreshToken === "string" && stored.refreshToken
      ? stored.refreshToken : this.env.CTRADER_REFRESH_TOKEN;
    if (typeof refreshToken !== "string" || !refreshToken.trim()) {
      // Test-only injected adapters can continue using their supplied token.
      // The public Worker readiness gate requires a refresh token before issuing tickets.
      return this.env;
    }
    const now = Date.now();
    if (typeof stored?.accessToken === "string" && stored.accessToken &&
        Number.isSafeInteger(stored.expiresAtMs) && stored.expiresAtMs > now + 5 * 60 * 1000) {
      return { ...this.env, CTRADER_ACCESS_TOKEN: stored.accessToken };
    }
    if (!this.tokenRefreshPromise) {
      this.tokenRefreshPromise = (async () => {
        const clientId = this.env.CTRADER_CLIENT_ID;
        const clientSecret = this.env.CTRADER_CLIENT_SECRET;
        if (typeof clientId !== "string" || !clientId.trim() ||
            typeof clientSecret !== "string" || !clientSecret.trim()) {
          throw new Error("ctrader_token_refresh_credentials_missing");
        }
        const refreshed = await refreshCtraderAccessToken({
          clientId, clientSecret, refreshToken, fetchImpl: this.fetchImpl,
        });
        const next = {
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken,
          expiresAtMs: now + refreshed.expiresIn * 1000,
          tokenType: refreshed.tokenType,
        };
        await this.ctx.storage.put("ctraderOAuthTokenState", next);
        return next;
      })().finally(() => { this.tokenRefreshPromise = null; });
    }
    const refreshed = await this.tokenRefreshPromise;
    return { ...this.env, CTRADER_ACCESS_TOKEN: refreshed.accessToken };
  }

  async reserveQuotaWindow() {
    const now = Date.now();
    if (!this.accountQuotaGuard.available) {
      await this.stopForQuota("account_quota_storage_unavailable");
      return false;
    }

    // Account-wide and provider-specific active-time leases have independent
    // expiries. Renew only the expired lease to avoid double-reserving quota.
    if (this.accountActiveQuotaReservedUntilMs <= now) {
      const accountReservation = await this.accountQuotaGuard.reserveActiveWindow(now);
      if (!accountReservation.ok) {
        await this.stopForQuota(accountReservation.reason || "account_daily_active_duration_budget_exhausted");
        return false;
      }
      this.accountActiveQuotaReservedUntilMs = accountReservation.untilMs;
    }

    if (this.activeQuotaReservedUntilMs <= now) {
      const reservation = this.quotaGuard.reserveActiveWindow(now);
      if (!reservation.ok) {
        await this.stopForQuota(reservation.reason || "ctrader_daily_active_duration_budget_exhausted");
        return false;
      }
      this.activeQuotaReservedUntilMs = reservation.untilMs;
    }

    const nextQuotaBoundary = Math.min(
      this.accountActiveQuotaReservedUntilMs,
      this.activeQuotaReservedUntilMs,
    );
    if (!Number.isSafeInteger(nextQuotaBoundary) || nextQuotaBoundary <= now) {
      await this.stopForQuota("ctrader_quota_reservation_expired");
      return false;
    }
    try {
      await this.ctx.storage.setAlarm(nextQuotaBoundary);
    } catch {
      await this.stopForQuota("ctrader_quota_alarm_unavailable");
      return false;
    }

    if (this.accountFramesRemainingInQuotaReservation <= 0) {
      if (!(await this.accountQuotaGuard.reserveFrames(SPOT_DAILY_QUOTA_POLICY.framesPerReservation, now))) {
        await this.stopForQuota("account_daily_request_budget_exhausted");
        return false;
      }
      this.accountFramesRemainingInQuotaReservation = SPOT_DAILY_QUOTA_POLICY.framesPerReservation;
    }
    if (this.framesRemainingInQuotaReservation <= 0) {
      if (!this.quotaGuard.reserveFrames(SPOT_DAILY_QUOTA_POLICY.framesPerReservation, now)) {
        await this.stopForQuota("ctrader_daily_request_budget_exhausted");
        return false;
      }
      this.framesRemainingInQuotaReservation = SPOT_DAILY_QUOTA_POLICY.framesPerReservation;
    }
    return true;
  }

  async handleAdapterEvent(message) {
    // Capture ownership when the provider callback arrives, before waiting in
    // the queue. Otherwise an old queued frame could inherit a replacement
    // adapter's identity after a pair switch.
    const context = {
      adapter: this.adapter,
      activeSymbol: this.activeSymbol,
      lifecycleGeneration: this.lifecycleGeneration,
    };
    const previous = this.eventQueue;
    let release;
    this.eventQueue = new Promise(resolve => { release = resolve; });
    await previous;
    try {
      return await this.handleAdapterEventExclusive(message, context);
    } finally {
      release();
    }
  }

  async handleAdapterEventExclusive(message, context) {
    const { adapter, activeSymbol, lifecycleGeneration } = context;
    if (this.quotaStopInProgress || !adapter || this.adapter !== adapter ||
        this.activeSymbol !== activeSymbol || this.lifecycleGeneration !== lifecycleGeneration ||
        this.stopPromise) return false;
    const quotaCheckAtMs = Date.now();
    if (!Number.isSafeInteger(this.accountActiveQuotaReservedUntilMs) ||
        quotaCheckAtMs >= this.accountActiveQuotaReservedUntilMs) {
      await this.stopForQuota("account_daily_active_duration_budget_exhausted");
      return false;
    }
    if (!Number.isSafeInteger(this.activeQuotaReservedUntilMs) ||
        quotaCheckAtMs >= this.activeQuotaReservedUntilMs) {
      await this.stopForQuota("ctrader_daily_active_duration_budget_exhausted");
      return false;
    }
    if (this.accountFramesRemainingInQuotaReservation <= 0) {
      if (!(await this.accountQuotaGuard.reserveFrames(SPOT_DAILY_QUOTA_POLICY.framesPerReservation, Date.now()))) {
        await this.stopForQuota("account_daily_request_budget_exhausted");
        return false;
      }
      this.accountFramesRemainingInQuotaReservation = SPOT_DAILY_QUOTA_POLICY.framesPerReservation;
    }
    if (this.framesRemainingInQuotaReservation <= 0) {
      if (!this.quotaGuard.reserveFrames(SPOT_DAILY_QUOTA_POLICY.framesPerReservation, Date.now())) {
        await this.stopForQuota("ctrader_daily_request_budget_exhausted");
        return false;
      }
      this.framesRemainingInQuotaReservation = SPOT_DAILY_QUOTA_POLICY.framesPerReservation;
    }
    if (this.adapter !== adapter || this.activeSymbol !== activeSymbol ||
        this.lifecycleGeneration !== lifecycleGeneration || this.stopPromise ||
        this.quotaStopInProgress) return false;
    this.accountFramesRemainingInQuotaReservation -= 1;
    this.framesRemainingInQuotaReservation -= 1;
    this.broadcast(message);
    return true;
  }

  async stopForQuota(reason) {
    if (this.quotaStopInProgress) return false;
    this.quotaStopInProgress = true;
    const latchSaved = await this.setRestartRequired(reason);
    const upstreamClosed = await this.stopAdapter();
    const closeResults = await Promise.all(this.ctx.getWebSockets().map(socket =>
      closeWebSocketAndConfirm(socket, 1013, "ctrader_daily_quota_exhausted"),
    ));
    try { await this.ctx.storage.deleteAlarm(); } catch {}
    this.accountFramesRemainingInQuotaReservation = 0;
    this.accountActiveQuotaReservedUntilMs = 0;
    this.framesRemainingInQuotaReservation = 0;
    this.activeQuotaReservedUntilMs = 0;
    const confirmed = latchSaved && upstreamClosed &&
      (closeResults.every(Boolean) || this.ctx.getWebSockets().every(socket => socket.readyState === 3));
    this.lastStatus = confirmed ? "quota_stopped" : "stop_unconfirmed";
    this.lastError = confirmed ? reason : "ctrader_quota_stop_unconfirmed";
    this.quotaStopInProgress = false;
    return confirmed;
  }

  async alarm() {
    if (!this.adapter) return;
    const lifecycleGeneration = this.lifecycleGeneration;
    if (!(await this.enabled()) || await this.restartRequired() ||
        lifecycleGeneration !== this.lifecycleGeneration || this.stopPromise) {
      await this.stopAll();
      return;
    }
    await this.reserveQuotaWindow();
    // A global OFF can interleave while quota renewal awaits durable storage.
    // Re-check the generation and persisted control before leaving the alarm path.
    if (lifecycleGeneration !== this.lifecycleGeneration || this.stopPromise ||
        !(await this.enabled()) || await this.restartRequired()) {
      await this.stopAll();
    }
  }

  async enabled() {
    if (!this.env.DB) return false;
    try {
      const row = await this.env.DB.prepare(
        "SELECT enabled FROM ctrader_market_data_control WHERE id=1",
      ).first();
      return row?.enabled === 1;
    } catch {
      return false;
    }
  }

  async restartRequired() {
    try {
      const latch = await this.ctx.storage?.get("ctraderManualRestartRequired");
      return latch?.required === true;
    } catch {
      return true;
    }
  }

  async setRestartRequired(reason) {
    try {
      await this.ctx.storage.put("ctraderManualRestartRequired", {
        required: true, reason: String(reason).slice(0, 120), updatedAtMs: Date.now(),
      });
      return true;
    } catch {
      this.lastError = "ctrader_restart_latch_persist_failed";
      return false;
    }
  }

  async disableAfterLastClient() {
    if (this.pairSwitchInProgress || this.ctx.getWebSockets().some(socket => socket.readyState === 1)) return;
    const latchSaved = await this.setRestartRequired("last_client_disconnected");
    const upstreamClosed = await this.stopAdapter();
    this.accountFramesRemainingInQuotaReservation = 0;
    this.accountActiveQuotaReservedUntilMs = 0;
    this.framesRemainingInQuotaReservation = 0;
    this.activeQuotaReservedUntilMs = 0;
    try { await this.ctx.storage.deleteAlarm(); } catch {}
    if (!latchSaved || !upstreamClosed) {
      this.lastStatus = "stop_unconfirmed";
      this.lastError ||= "ctrader_account_idle_shutdown_unconfirmed";
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/internal/health" && url.pathname !== "/internal/stop") {
      return json({ error: "provider_retired" }, 410);
    }
    if (url.pathname === "/internal/health" && request.method === "GET") {
      return json(this.health());
    }
    if (url.pathname === "/internal/oauth/adapter-env" && request.method === "POST") {
      try {
        const adapterEnv = await this.resolveLocalAdapterEnv();
        const accessToken = adapterEnv?.CTRADER_ACCESS_TOKEN;
        if (typeof accessToken !== "string" || !accessToken.trim()) {
          return json({ error: "ctrader_oauth_access_token_unavailable" }, 503);
        }
        // Only the short-lived access token crosses the internal DO boundary.
        // The rotated refresh token remains in the global provider DO storage.
        return json({ accessToken });
      } catch {
        return json({ error: "ctrader_oauth_token_refresh_failed" }, 503);
      }
    }
    if (url.pathname === "/internal/start" && request.method === "POST") {
      if (!(await this.enabled())) return json({ error: "ctrader_market_data_disabled" }, 503);
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
      if (!validSymbol(body?.symbol, this.env)) return json({ error: "ctrader_symbol_not_allowed" }, 400);
      try {
        const health = await this.ensureStarted(body.symbol);
        return json({ started: true, health });
      } catch {
        return json({ error: "ctrader_live_start_failed", health: this.health() }, 503);
      }
    }
    if (url.pathname === "/internal/stop" && request.method === "POST") {
      const result = await this.stopAll();
      return json(result, result.confirmed ? 200 : 503);
    }
    if (url.pathname === "/internal/enable" && request.method === "POST") {
      if (!(await this.enabled())) return json({ error: "ctrader_market_data_disabled" }, 503);
      try {
        await this.ctx.storage.delete("ctraderManualRestartRequired");
        return json({ enabled: true, explicitOnConfirmed: true });
      } catch {
        return json({ error: "ctrader_restart_latch_clear_failed" }, 503);
      }
    }
    if (url.pathname === "/connect" && request.method === "GET") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return json({ error: "websocket_upgrade_required" }, 426);
      }
      if (request.headers.get("sec-websocket-protocol") !== "dezzta.ctrader.v1") {
        return json({ error: "ctrader_websocket_protocol_required" }, 400);
      }
      const symbol = request.headers.get("x-ctrader-symbol");
      if (!validSymbol(symbol, this.env)) return json({ error: "ctrader_symbol_not_allowed" }, 400);
      if (!(await this.enabled())) return json({ error: "ctrader_market_data_disabled" }, 503);
      try { await this.ensureStarted(symbol, { deferSwitchFence: true }); }
      catch {
        this.pairSwitchInProgress = false;
        return json({ error: "ctrader_live_start_failed" }, 503);
      }
      if (!(await this.enabled())) {
        this.pairSwitchInProgress = false;
        return json({ error: "ctrader_market_data_disabled_during_connect" }, 503);
      }

      let server = null;
      try {
        const pair = new WebSocketPair();
        const client = pair[0];
        server = pair[1];
        this.ctx.acceptWebSocket(server);
        server.send(JSON.stringify({
          type: "subscribed", provider: "ctrader_open_api",
          dataset: "SPOT_AND_DEPTH", symbol, readOnly: true,
        }));
        this.pairSwitchInProgress = false;
        return new Response(null, {
          status: 101, webSocket: client,
          headers: { "sec-websocket-protocol": "dezzta.ctrader.v1" },
        });
      } catch (error) {
        // The provider may already be live even though downstream upgrade
        // construction failed. Close any accepted server socket, then apply
        // the normal last-client OFF path so no orphan upstream survives.
        if (server && server.readyState !== 3) {
          await closeWebSocketAndConfirm(server, 1011, "ctrader_connect_upgrade_failed");
        }
        this.pairSwitchInProgress = false;
        await this.disableAfterLastClient();
        throw error;
      }
    }
    return json({ error: "not_found" }, 404);
  }

  async ensureStarted(symbol, options = {}) {
    // Serialize the entire lifecycle transition, including quota and OAuth awaits.
    // Locking only after those awaits still permits concurrent pair switches to race.
    const previous = this.startQueue;
    let release;
    this.startQueue = new Promise(resolve => { release = resolve; });
    await previous;
    try {
      return await this.ensureStartedExclusive(symbol, options);
    } finally {
      release();
    }
  }

  async ensureStartedExclusive(symbol, { deferSwitchFence = false } = {}) {
    if (this.stopPromise) await this.stopPromise;
    const lifecycleGeneration = this.lifecycleGeneration;
    if (await this.restartRequired()) throw new Error("ctrader_explicit_on_required_after_shutdown");
    if (!(await this.reserveQuotaWindow())) throw new Error("ctrader_daily_quota_exhausted");
    if (lifecycleGeneration !== this.lifecycleGeneration || this.stopPromise) {
      throw new Error("ctrader_global_off_interrupted_start");
    }
    while (this.startPromise) {
      const pendingStart = this.startPromise;
      const pendingSymbol = this.startSymbol;
      try {
        await pendingStart;
      } catch (error) {
        // A failed request for another pair must not prevent the queued pair
        // from starting. A same-pair caller receives the original failure.
        if (pendingSymbol === symbol) throw error;
      }
      if (this.activeSymbol === symbol && this.adapter?.health().status === "live") {
        return this.adapter.health();
      }
    }
    if (this.activeSymbol === symbol && this.adapter?.health().status === "live") {
      return this.adapter.health();
    }
    const operation = (async () => {
      const switchingPair = Boolean(this.adapter || this.activeSymbol);
      if (switchingPair) this.pairSwitchInProgress = true;
      try {
      // A pair switch must stop the previous upstream and its subscribers
      // before any OAuth refresh/network wait for the replacement pair.
      if (lifecycleGeneration !== this.lifecycleGeneration || this.stopPromise ||
          await this.restartRequired()) {
        throw new Error("ctrader_global_off_interrupted_start");
      }
      if (switchingPair) {
        const previousClosed = await this.stopAdapter();
        if (!previousClosed) throw new Error("ctrader_previous_transport_close_unconfirmed");
      }
      const downstreamCloseResults = await Promise.all(this.ctx.getWebSockets().map(socket =>
        closeWebSocketAndConfirm(socket, 1000, "ctrader_pair_switched"),
      ));
      if (!downstreamCloseResults.every(Boolean) ||
          this.ctx.getWebSockets().some(socket => socket.readyState !== 3)) {
        throw new Error("ctrader_previous_downstream_close_unconfirmed");
      }
      if (lifecycleGeneration !== this.lifecycleGeneration || this.stopPromise ||
          await this.restartRequired()) {
        throw new Error("ctrader_global_off_interrupted_start");
      }
      const adapterEnv = await this.resolveAdapterEnv();
      if (lifecycleGeneration !== this.lifecycleGeneration || this.stopPromise ||
          await this.restartRequired()) {
        throw new Error("ctrader_global_off_interrupted_start");
      }
      // Fence callbacks to the exact adapter instance and lifecycle generation.
      // Late provider callbacks must never cross a pair switch or Global OFF.
      let adapter;
      adapter = this.adapterFactory(adapterEnv, {
        onEvent: event => {
          if (this.adapter !== adapter || this.lifecycleGeneration !== lifecycleGeneration ||
              this.activeSymbol !== symbol || this.stopPromise) return;
          void this.handleAdapterEvent({
            type: "market_data", provider: "ctrader_open_api",
            dataset: event.type === "depth_delta" ? "DEPTH" : "SPOT",
            marketType: "broker-cfd", symbol, event,
            sequenceAvailable: false,
          });
        },
        onStatus: status => {
          if (this.adapter !== adapter || this.lifecycleGeneration !== lifecycleGeneration ||
              this.activeSymbol !== symbol || this.stopPromise) return;
          this.lastStatus = status.status;
          this.lastError = status.detail ?? null;
          this.broadcast({ type: "feed_status", provider: "ctrader_open_api", symbol, ...status });
        },
      });
      this.adapter = adapter;
      this.activeSymbol = symbol;
      try {
        const health = await adapter.start(symbol);
        this.lastStatus = health.status;
        this.lastError = health.lastError ?? null;
        return health;
      } catch (error) {
        this.lastError = error instanceof Error ? error.message : "ctrader_start_failed";
        await this.stopAdapter();
        throw error;
      }
      } finally {
        if (switchingPair && !deferSwitchFence) this.pairSwitchInProgress = false;
      }
    })();
    this.startPromise = operation;
    this.startSymbol = symbol;
    try { return await operation; }
    finally {
      if (this.startPromise === operation) {
        this.startPromise = null;
        this.startSymbol = null;
      }
    }
  }

  broadcast(message) {
    const payload = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState !== 1) continue;
      try {
        if (socket.bufferedAmount > 262144) {
          socket.close(1013, "slow_consumer");
          continue;
        }
        socket.send(payload);
      } catch {
        try { socket.close(1011, "delivery_failed"); } catch {}
      }
    }
  }

  async stopAdapter() {
    const adapter = this.adapter;
    if (!adapter) {
      this.activeSymbol = null;
      this.lastStatus = "stopped";
      return true;
    }
    try {
      const result = await adapter.stop();
      const confirmed = result?.stopped === true && adapter.health().connected === false;
      if (confirmed) {
        if (this.adapter === adapter) this.adapter = null;
        this.activeSymbol = null;
        this.lastStatus = "stopped";
        this.lastError = null;
      } else {
        // Retain the adapter reference so a later OFF retry can still close
        // the same upstream transport; never start a replacement feed yet.
        this.lastStatus = "stop_unconfirmed";
        this.lastError = "ctrader_transport_close_unconfirmed";
      }
      return confirmed;
    } catch {
      this.lastStatus = "stop_unconfirmed";
      this.lastError = "ctrader_transport_close_failed";
      return false;
    }
  }

  async stopAll() {
    if (this.stopPromise) return this.stopPromise;
    this.lifecycleGeneration += 1;
    const operation = (async () => {
      const latchSaved = await this.setRestartRequired("owner_or_server_off");
      this.accountFramesRemainingInQuotaReservation = 0;
      this.accountActiveQuotaReservedUntilMs = 0;
      this.framesRemainingInQuotaReservation = 0;
      this.activeQuotaReservedUntilMs = 0;
      try { await this.ctx.storage.deleteAlarm(); } catch {}

      // Drain attached sockets, wait for any start already inside the critical
      // section, then inspect attachments again before stopping the provider.
      const closeSockets = async sockets => Promise.all(sockets.map(socket =>
        closeWebSocketAndConfirm(socket, 1001, "ctrader_owner_shutdown"),
      ));
      const initialSockets = [...this.ctx.getWebSockets()];
      await closeSockets(initialSockets);
      if (this.startPromise) {
        try { await this.startPromise; } catch {}
      }
      // A start already in flight can attach a socket after the first drain.
      // Retry only those newly attached sockets; count final socket identities,
      // not close attempts, so one stubborn socket is never reported twice.
      const initialSocketSet = new Set(initialSockets);
      const lateSockets = this.ctx.getWebSockets().filter(socket =>
        !initialSocketSet.has(socket) && socket.readyState !== 3);
      await closeSockets(lateSockets);
      const upstreamClosed = await this.stopAdapter();
      const remainingSockets = this.ctx.getWebSockets().filter(socket => socket.readyState !== 3);
      const downstreamClosed = remainingSockets.length === 0;
      const confirmed = latchSaved && upstreamClosed && downstreamClosed;
      return {
        stopped: confirmed, confirmed, upstreamCloseConfirmed: upstreamClosed,
        downstreamCloseFailures: remainingSockets.length,
        status: confirmed ? "stopped" : "stop_unconfirmed",
      };
    })();
    this.stopPromise = operation;
    try { return await operation; }
    finally { if (this.stopPromise === operation) this.stopPromise = null; }
  }

  health() {
    return {
      provider: "ctrader_open_api",
      status: this.adapter ? this.adapter.health().status : this.lastStatus,
      symbol: this.activeSymbol,
      connected: this.adapter?.health().connected === true,
      readOnly: true,
      sequenceAvailable: false,
      lastError: this.adapter?.health().lastError ?? this.lastError,
      adapter: this.adapter?.health() ?? null,
    };
  }

  async webSocketClose() {
    if (!this.pairSwitchInProgress && this.ctx.getWebSockets().every(socket => socket.readyState !== 1)) {
      await this.disableAfterLastClient();
    }
  }

  async webSocketError(socket) {
    try { socket.close(1011, "socket_error"); } catch {}
    if (!this.pairSwitchInProgress && this.ctx.getWebSockets().every(item => item !== socket && item.readyState !== 1)) {
      await this.disableAfterLastClient();
    }
  }
}
