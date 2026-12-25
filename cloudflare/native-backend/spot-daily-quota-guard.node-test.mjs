import test from "node:test";
import assert from "node:assert/strict";
import {
  SpotDailyQuotaGuard,
  SPOT_DAILY_QUOTA_POLICY,
} from "./spot-daily-quota-guard.mjs";

function memorySql() {
  const rows = new Map();
  return {
    rows,
    exec(statement, ...args) {
      if (statement.startsWith("CREATE TABLE")) return { toArray: () => [] };
      if (statement.startsWith("SELECT reserved_request_units")) {
        const row = rows.get(args[0]);
        return { toArray: () => row ? [{
          requestUnits: row.requestUnits,
          activeMs: row.activeMs,
          exhausted: row.exhausted,
        }] : [] };
      }
      if (statement.startsWith("INSERT INTO spot_daily_usage")) {
        const day = args[0];
        const row = rows.get(day) || { requestUnits: 0, activeMs: 0, exhausted: 0 };
        if (row.exhausted) return { toArray: () => [] };
        if (statement.includes("reserved_request_units=reserved_request_units+")) {
          const [unusedDay, units, limit] = args;
          if (row.requestUnits + units > limit) return { toArray: () => [] };
          row.requestUnits += units;
        } else {
          const [unusedDay, activeMs, limit] = args;
          if (row.activeMs + activeMs > limit) return { toArray: () => [] };
          row.activeMs += activeMs;
        }
        rows.set(day, row);
        return { toArray: () => [{ reserved: true }] };
      }
      if (statement.startsWith("UPDATE spot_daily_usage SET exhausted=1")) {
        const row = rows.get(args[0]);
        if (row) row.exhausted = 1;
        return { toArray: () => [] };
      }
      return { toArray: () => [] };
    },
  };
}

test("Spot quota guard reserves incoming frames in conservative 20:1 request units", () => {
  const sql = memorySql();
  const guard = new SpotDailyQuotaGuard(sql);
  const now = Date.parse("2026-12-14T12:00:00.000Z");
  assert.equal(guard.reserveFrames(1_000, now), true);
  assert.deepEqual(guard.status(now), {
    available: true,
    dayUtc: "2026-12-14",
    requestUnitsReserved: 50,
    requestUnitsLimit: 40_000,
    activeDurationMsReserved: 0,
    activeDurationMsLimit: 14_400_000,
    exhausted: false,
  });
});

test("Spot quota guard exhausts request budget and fails closed for the rest of UTC day", () => {
  const guard = new SpotDailyQuotaGuard(memorySql());
  const now = Date.parse("2026-12-14T12:00:00.000Z");
  for (let index = 0; index < 800; index += 1) {
    assert.equal(guard.reserveFrames(1_000, now), true);
  }
  assert.equal(guard.reserveFrames(1_000, now), false);
  assert.equal(guard.reserveFrames(1_000, now), false);
  assert.equal(guard.status(now).requestUnitsReserved, 40_000);
  assert.equal(guard.status(now).exhausted, true);
  const nextDay = Date.parse("2026-12-15T00:00:00.000Z");
  assert.equal(guard.reserveFrames(1_000, nextDay), true);
});

test("Spot quota guard reserves active time in bounded windows and stops at daily cap", () => {
  const guard = new SpotDailyQuotaGuard(memorySql());
  const now = Date.parse("2026-12-14T12:00:00.000Z");
  let until = now;
  for (let index = 0; index < 48; index += 1) {
    const reservation = guard.reserveActiveWindow(until);
    assert.equal(reservation.ok, true);
    assert.equal(reservation.reservedMs, SPOT_DAILY_QUOTA_POLICY.activeReservationWindowMs);
    until = reservation.untilMs;
  }
  assert.equal(guard.status(now).activeDurationMsReserved, 14_400_000);
  const exhausted = guard.reserveActiveWindow(until);
  assert.equal(exhausted.ok, false);
  assert.equal(exhausted.reason, "daily_active_duration_budget_exhausted");
});

test("Spot quota guard splits a reservation at UTC midnight", () => {
  const guard = new SpotDailyQuotaGuard(memorySql());
  const now = Date.parse("2026-12-14T23:58:00.000Z");
  const reservation = guard.reserveActiveWindow(now);
  assert.equal(reservation.ok, true);
  assert.equal(reservation.reservedMs, 120_000);
  assert.equal(reservation.untilMs, Date.parse("2026-12-15T00:00:00.000Z"));
  const next = guard.reserveActiveWindow(reservation.untilMs);
  assert.equal(next.ok, true);
  assert.equal(next.reservedMs, SPOT_DAILY_QUOTA_POLICY.activeReservationWindowMs);
  assert.equal(guard.status(now).dayUtc, "2026-12-14");
  assert.equal(guard.status(next.untilMs).dayUtc, "2026-12-15");
});

test("Spot quota guard fails closed when SQLite is unavailable", () => {
  const guard = new SpotDailyQuotaGuard({ exec() { throw new Error("storage unavailable"); } });
  assert.equal(guard.available, false);
  assert.equal(guard.reserveFrames(), false);
  assert.equal(guard.reserveActiveWindow().ok, false);
  assert.equal(guard.status().available, false);
});

test("Spot quota rejects non-integer, boolean, negative, and out-of-range clocks without throwing", () => {
  const guard = new SpotDailyQuotaGuard(memorySql());
  for (const invalid of [true, false, "1766059200000", 1.5, -1, Number.MAX_SAFE_INTEGER, Infinity, NaN]) {
    assert.equal(guard.reserveRequestUnits(1, invalid), false);
    assert.equal(guard.reserveActiveWindow(invalid).reason, "invalid_quota_clock");
    assert.equal(guard.status(invalid).available, false);
  }
});
