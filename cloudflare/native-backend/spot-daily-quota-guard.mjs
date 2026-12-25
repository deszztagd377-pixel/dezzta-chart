export const SPOT_DAILY_QUOTA_POLICY = Object.freeze({
  // Deliberately reserves substantial headroom for other Durable Objects on the account.
  maxRequestUnitsPerUtcDay: 40_000,
  maxActiveDurationMsPerUtcDay: 4 * 60 * 60 * 1_000,
  framesPerReservation: 1_000,
  activeReservationWindowMs: 5 * 60 * 1_000,
  incomingWebSocketMessageRatio: 20,
});

const TABLE = "spot_daily_usage";

function dayKey(nowMs) {
  if (typeof nowMs !== "number" || !Number.isSafeInteger(nowMs) ||
      nowMs < 0 || nowMs > 253_402_300_799_999) {
    throw new TypeError("invalid_quota_clock");
  }
  return new Date(nowMs).toISOString().slice(0, 10);
}

function one(sql, statement, ...args) {
  return sql.exec(statement, ...args).toArray()[0] ?? null;
}

export class SpotDailyQuotaGuard {
  constructor(sql) {
    this.sql = sql;
    this.available = Boolean(sql && typeof sql.exec === "function");
    if (!this.available) return;
    try {
      this.sql.exec(
        "CREATE TABLE IF NOT EXISTS spot_daily_usage (" +
        "day_utc TEXT PRIMARY KEY NOT NULL, " +
        "reserved_request_units INTEGER NOT NULL DEFAULT 0, " +
        "reserved_active_ms INTEGER NOT NULL DEFAULT 0, " +
        "exhausted INTEGER NOT NULL DEFAULT 0)",
      );
    } catch {
      this.available = false;
    }
  }

  reserveRequestUnits(units, nowMs = Date.now()) {
    if (!this.available || !Number.isSafeInteger(units) || units < 1 ||
        units > SPOT_DAILY_QUOTA_POLICY.maxRequestUnitsPerUtcDay) return false;
    let day;
    try { day = dayKey(nowMs); }
    catch { return false; }
    try {
      const result = one(this.sql,
        "INSERT INTO spot_daily_usage(day_utc,reserved_request_units,reserved_active_ms,exhausted) VALUES(?,?,0,0) " +
        "ON CONFLICT(day_utc) DO UPDATE SET reserved_request_units=reserved_request_units+excluded.reserved_request_units " +
        "WHERE exhausted=0 AND reserved_request_units+excluded.reserved_request_units<=? " +
        "RETURNING reserved_request_units",
        day, units, SPOT_DAILY_QUOTA_POLICY.maxRequestUnitsPerUtcDay,
      );
      if (result) return true;
      this.sql.exec("UPDATE spot_daily_usage SET exhausted=1 WHERE day_utc=?", day);
      return false;
    } catch {
      this.available = false;
      return false;
    }
  }

  reserveFrames(frameCount = SPOT_DAILY_QUOTA_POLICY.framesPerReservation, nowMs = Date.now()) {
    if (!Number.isSafeInteger(frameCount) || frameCount < 1) return false;
    const units = Math.ceil(frameCount / SPOT_DAILY_QUOTA_POLICY.incomingWebSocketMessageRatio);
    return this.reserveRequestUnits(units, nowMs);
  }

  reserveActiveWindow(nowMs = Date.now()) {
    if (!this.available) {
      return { ok: false, reason: "quota_storage_unavailable", untilMs: null, reservedMs: 0 };
    }
    let day;
    try { day = dayKey(nowMs); }
    catch { return { ok: false, reason: "invalid_quota_clock", untilMs: null, reservedMs: 0 }; }
    const nextUtcDay = Date.parse(day + "T00:00:00.000Z") + 86_400_000;
    if (!Number.isSafeInteger(nextUtcDay) || nextUtcDay <= nowMs) {
      return { ok: false, reason: "invalid_quota_clock", untilMs: null, reservedMs: 0 };
    }
    const untilMidnightMs = Math.max(1, nextUtcDay - nowMs);
    const reservedMs = Math.min(
      SPOT_DAILY_QUOTA_POLICY.activeReservationWindowMs,
      untilMidnightMs,
    );
    try {
      const result = one(this.sql,
        "INSERT INTO spot_daily_usage(day_utc,reserved_request_units,reserved_active_ms,exhausted) VALUES(?,0,?,0) " +
        "ON CONFLICT(day_utc) DO UPDATE SET reserved_active_ms=reserved_active_ms+excluded.reserved_active_ms " +
        "WHERE exhausted=0 AND reserved_active_ms+excluded.reserved_active_ms<=? " +
        "RETURNING reserved_active_ms",
        day, reservedMs, SPOT_DAILY_QUOTA_POLICY.maxActiveDurationMsPerUtcDay,
      );
      if (!result) {
        this.sql.exec("UPDATE spot_daily_usage SET exhausted=1 WHERE day_utc=?", day);
        return { ok: false, reason: "daily_active_duration_budget_exhausted", untilMs: null, reservedMs: 0 };
      }
      return { ok: true, reason: null, untilMs: nowMs + reservedMs, reservedMs };
    } catch {
      this.available = false;
      return { ok: false, reason: "quota_storage_unavailable", untilMs: null, reservedMs: 0 };
    }
  }

  status(nowMs = Date.now()) {
    if (!this.available) return { available: false, dayUtc: null, exhausted: true };
    let day;
    try { day = dayKey(nowMs); }
    catch { return { available: false, dayUtc: null, exhausted: true }; }
    try {
      const row = one(this.sql,
        "SELECT reserved_request_units AS requestUnits,reserved_active_ms AS activeMs,exhausted " +
        "FROM spot_daily_usage WHERE day_utc=?", day,
      );
      return {
        available: true,
        dayUtc: day,
        requestUnitsReserved: row?.requestUnits ?? 0,
        requestUnitsLimit: SPOT_DAILY_QUOTA_POLICY.maxRequestUnitsPerUtcDay,
        activeDurationMsReserved: row?.activeMs ?? 0,
        activeDurationMsLimit: SPOT_DAILY_QUOTA_POLICY.maxActiveDurationMsPerUtcDay,
        exhausted: row?.exhausted === 1,
      };
    } catch {
      this.available = false;
      return { available: false, dayUtc: dayKey(nowMs), exhausted: true };
    }
  }
}
