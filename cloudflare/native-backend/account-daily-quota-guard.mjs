export const ACCOUNT_DAILY_QUOTA_POLICY = Object.freeze({
  maxRequestUnitsPerUtcDay: 40_000,
  maxActiveDurationMsPerUtcDay: 4 * 60 * 60 * 1_000,
  framesPerReservation: 1_000,
  activeReservationWindowMs: 5 * 60 * 1_000,
  incomingWebSocketMessageRatio: 20,
});

function utcDay(nowMs) {
  if (typeof nowMs !== "number" || !Number.isSafeInteger(nowMs) ||
      nowMs < 0 || nowMs > 253_402_300_799_999) {
    throw new TypeError("invalid_quota_clock");
  }
  return new Date(nowMs).toISOString().slice(0, 10);
}

/**
 * D1-backed account-wide budget shared by every Binance Spot and cTrader DO.
 * Local DO SQLite guards remain as a second, shard-local fuse.
 */
export class AccountDailyQuotaGuard {
  constructor(db) {
    this.db = db;
    this.available = Boolean(db && typeof db.prepare === "function");
  }

  async reserveRequestUnits(units, nowMs = Date.now()) {
    if (!this.available || !Number.isSafeInteger(units) || units < 1 ||
        units > ACCOUNT_DAILY_QUOTA_POLICY.maxRequestUnitsPerUtcDay) return false;
    let day;
    try { day = utcDay(nowMs); }
    catch { return false; }
    try {
      const result = await this.db.prepare(
        "INSERT INTO account_market_data_daily_quota(day_utc,reserved_request_units,reserved_active_ms,exhausted,updated_at_ms) " +
        "VALUES(?,?,0,0,?) ON CONFLICT(day_utc) DO UPDATE SET " +
        "reserved_request_units=reserved_request_units+excluded.reserved_request_units,updated_at_ms=excluded.updated_at_ms " +
        "WHERE exhausted=0 AND reserved_request_units+excluded.reserved_request_units<=? " +
        "RETURNING reserved_request_units",
      ).bind(day, units, nowMs, ACCOUNT_DAILY_QUOTA_POLICY.maxRequestUnitsPerUtcDay).first();
      if (result) return true;
      await this.db.prepare(
        "UPDATE account_market_data_daily_quota SET exhausted=1,updated_at_ms=? WHERE day_utc=?",
      ).bind(nowMs, day).run();
      return false;
    } catch {
      this.available = false;
      return false;
    }
  }

  async reserveFrames(frameCount = ACCOUNT_DAILY_QUOTA_POLICY.framesPerReservation, nowMs = Date.now()) {
    if (!Number.isSafeInteger(frameCount) || frameCount < 1) return false;
    const units = Math.ceil(frameCount / ACCOUNT_DAILY_QUOTA_POLICY.incomingWebSocketMessageRatio);
    return this.reserveRequestUnits(units, nowMs);
  }

  async reserveActiveWindow(nowMs = Date.now()) {
    if (!this.available) {
      return { ok: false, reason: "account_quota_storage_unavailable", untilMs: null, reservedMs: 0 };
    }
    let day;
    try { day = utcDay(nowMs); }
    catch { return { ok: false, reason: "invalid_quota_clock", untilMs: null, reservedMs: 0 }; }
    const nextUtcDay = Date.parse(day + "T00:00:00.000Z") + 86_400_000;
    if (!Number.isSafeInteger(nextUtcDay) || nextUtcDay <= nowMs) {
      return { ok: false, reason: "invalid_quota_clock", untilMs: null, reservedMs: 0 };
    }
    const reservedMs = Math.min(ACCOUNT_DAILY_QUOTA_POLICY.activeReservationWindowMs, Math.max(1, nextUtcDay - nowMs));
    try {
      const result = await this.db.prepare(
        "INSERT INTO account_market_data_daily_quota(day_utc,reserved_request_units,reserved_active_ms,exhausted,updated_at_ms) " +
        "VALUES(?,0,?,0,?) ON CONFLICT(day_utc) DO UPDATE SET " +
        "reserved_active_ms=reserved_active_ms+excluded.reserved_active_ms,updated_at_ms=excluded.updated_at_ms " +
        "WHERE exhausted=0 AND reserved_active_ms+excluded.reserved_active_ms<=? " +
        "RETURNING reserved_active_ms",
      ).bind(day, reservedMs, nowMs, ACCOUNT_DAILY_QUOTA_POLICY.maxActiveDurationMsPerUtcDay).first();
      if (!result) {
        await this.db.prepare(
          "UPDATE account_market_data_daily_quota SET exhausted=1,updated_at_ms=? WHERE day_utc=?",
        ).bind(nowMs, day).run();
        return { ok: false, reason: "account_daily_active_duration_budget_exhausted", untilMs: null, reservedMs: 0 };
      }
      return { ok: true, reason: null, untilMs: nowMs + reservedMs, reservedMs };
    } catch {
      this.available = false;
      return { ok: false, reason: "account_quota_storage_unavailable", untilMs: null, reservedMs: 0 };
    }
  }
}
