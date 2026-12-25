import test from "node:test";
import assert from "node:assert/strict";
import { AccountDailyQuotaGuard, ACCOUNT_DAILY_QUOTA_POLICY } from "./account-daily-quota-guard.mjs";

function sharedD1() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      let args = [];
      const statement = {
        bind(...values) { args = values; return statement; },
        async first() {
          const [day, amount, now, limit] = args;
          const row = rows.get(day) || { requestUnits: 0, activeMs: 0, exhausted: 0, updatedAtMs: 0 };
          if (row.exhausted) return null;
          if (sql.includes("reserved_request_units=reserved_request_units+")) {
            if (row.requestUnits + amount > limit) return null;
            row.requestUnits += amount;
          } else {
            if (row.activeMs + amount > limit) return null;
            row.activeMs += amount;
          }
          row.updatedAtMs = now;
          rows.set(day, row);
          return { reserved: true };
        },
        async run() {
          const [now, day] = args;
          const row = rows.get(day);
          if (row) { row.exhausted = 1; row.updatedAtMs = now; }
          return { success: true };
        },
      };
      return statement;
    },
  };
}

test("separate Durable Object guards share one account-wide request budget", async () => {
  const db = sharedD1();
  const spotShard = new AccountDailyQuotaGuard(db);
  const ctraderHub = new AccountDailyQuotaGuard(db);
  const now = Date.parse("2026-12-18T12:00:00.000Z");
  for (let i = 0; i < 400; i += 1) {
    assert.equal(await spotShard.reserveFrames(1_000, now), true);
    assert.equal(await ctraderHub.reserveFrames(1_000, now), true);
  }
  assert.equal(await spotShard.reserveFrames(1_000, now), false);
  assert.equal(await ctraderHub.reserveFrames(1_000, now), false);
  assert.equal(db.rows.get("2026-12-18").requestUnits, ACCOUNT_DAILY_QUOTA_POLICY.maxRequestUnitsPerUtcDay);
  assert.equal(db.rows.get("2026-12-18").exhausted, 1);
});

test("account-wide active-time reservations are cumulative across providers", async () => {
  const db = sharedD1();
  const spotShard = new AccountDailyQuotaGuard(db);
  const ctraderHub = new AccountDailyQuotaGuard(db);
  const now = Date.parse("2026-12-18T00:00:00.000Z");
  let cursor = now;
  for (let i = 0; i < 24; i += 1) {
    const a = await spotShard.reserveActiveWindow(cursor);
    assert.equal(a.ok, true);
    const b = await ctraderHub.reserveActiveWindow(cursor);
    assert.equal(b.ok, true);
    cursor += 1;
  }
  assert.equal(db.rows.get("2026-12-18").activeMs, ACCOUNT_DAILY_QUOTA_POLICY.maxActiveDurationMsPerUtcDay);
  const denied = await spotShard.reserveActiveWindow(cursor);
  assert.equal(denied.ok, false);
  assert.equal(denied.reason, "account_daily_active_duration_budget_exhausted");
});

test("missing D1 quota binding fails closed", async () => {
  const guard = new AccountDailyQuotaGuard(null);
  assert.equal(guard.available, false);
  assert.equal(await guard.reserveFrames(), false);
  assert.equal((await guard.reserveActiveWindow()).ok, false);
});

test("account quota rejects non-integer, boolean, negative, and out-of-range clocks without throwing", async () => {
  const guard = new AccountDailyQuotaGuard(sharedD1());
  for (const invalid of [true, false, "1766059200000", 1.5, -1, Number.MAX_SAFE_INTEGER, Infinity, NaN]) {
    assert.equal(await guard.reserveRequestUnits(1, invalid), false);
    const result = await guard.reserveActiveWindow(invalid);
    assert.equal(result.ok, false);
    assert.equal(result.reason, "invalid_quota_clock");
  }
});
