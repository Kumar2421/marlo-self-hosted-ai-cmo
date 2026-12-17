import assert from "node:assert/strict";
import test from "node:test";
import { MAX_COUNT, MAX_PERIOD_DAYS, periodDays, validateManualPeriod } from "../lib/domain/business/manualPeriod.ts";

const NOW = new Date("2026-12-17T12:00:00Z");

function base(overrides: Record<string, unknown> = {}) {
  return {
    periodStart: "2026-03-01",
    periodEnd: "2026-03-31",
    profileViews: 120,
    calls: null,
    websiteClicks: null,
    directions: null,
    messages: null,
    bookings: null,
    ...overrides,
  };
}

function errorOf(input: unknown, now: Date = NOW): string {
  const result = validateManualPeriod(input, now);
  assert.equal(result.ok, false, "expected a validation error");
  return result.ok ? "" : result.error;
}

test("a valid period is returned cleaned", () => {
  const result = validateManualPeriod(base({ calls: 4, bookings: 0 }), NOW);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.value, {
    periodStart: "2026-03-01",
    periodEnd: "2026-03-31",
    profileViews: 120,
    calls: 4,
    websiteClicks: null,
    directions: null,
    messages: null,
    bookings: 0,
  });
});

test("a non-object input is rejected", () => {
  assert.equal(errorOf(null), "Send the numbers as an object.");
  assert.equal(errorOf("2026-03-01"), "Send the numbers as an object.");
  assert.equal(errorOf(undefined), "Send the numbers as an object.");
});

test("start and end date presence and shape are checked", () => {
  assert.equal(errorOf(base({ periodStart: "" })), "Enter a start date.");
  assert.equal(errorOf(base({ periodStart: 20260301 })), "Enter a start date.");
  assert.equal(errorOf(base({ periodStart: "2026-3-1" })), "Enter a start date.");
  assert.equal(errorOf(base({ periodEnd: "" })), "Enter an end date.");
  assert.equal(errorOf(base({ periodEnd: "31/03/2026" })), "Enter an end date.");
});

test("impossible calendar dates are rejected", () => {
  assert.equal(errorOf(base({ periodStart: "2026-02-30" })), "That start date does not exist.");
  assert.equal(errorOf(base({ periodEnd: "2026-02-30" })), "That end date does not exist.");
  assert.equal(errorOf(base({ periodStart: "2027-02-29", periodEnd: "2027-03-01" })), "That start date does not exist.");
});

test("leap day 2028-02-29 is valid", () => {
  const result = validateManualPeriod(base({ periodStart: "2028-02-01", periodEnd: "2028-02-29" }), new Date("2028-12-31T00:00:00Z"));
  assert.equal(result.ok, true);
  assert.equal(periodDays("2028-02-01", "2028-02-29"), 29);
});

test("an end date before the start date is rejected", () => {
  assert.equal(errorOf(base({ periodStart: "2026-03-10", periodEnd: "2026-03-09" })), "The end date is before the start date.");
});

test("a period of exactly 93 days is accepted and 94 days is rejected", () => {
  assert.equal(MAX_PERIOD_DAYS, 93);
  assert.equal(periodDays("2026-01-01", "2026-04-03"), 93);
  assert.equal(validateManualPeriod(base({ periodStart: "2026-01-01", periodEnd: "2026-04-03" }), NOW).ok, true);
  assert.equal(periodDays("2026-01-01", "2026-04-04"), 94);
  assert.equal(errorOf(base({ periodStart: "2026-01-01", periodEnd: "2026-04-04" })), "Use a period of 93 days or less.");
});

test("an end date after today (UTC) is rejected, using the injected now", () => {
  assert.equal(errorOf(base({ periodStart: "2026-12-01", periodEnd: "2026-12-18" })), "The end date is in the future.");
  // Today itself is allowed, even late in the UTC day.
  const lateToday = new Date("2026-12-17T23:59:00Z");
  assert.equal(validateManualPeriod(base({ periodStart: "2026-12-01", periodEnd: "2026-12-17" }), lateToday).ok, true);
  assert.equal(errorOf(base({ periodStart: "2026-12-01", periodEnd: "2026-12-17" }), new Date("2026-12-16T23:59:00Z")), "The end date is in the future.");
});

test("counts must be whole numbers from 0 to 1,000,000", () => {
  assert.equal(MAX_COUNT, 1_000_000);
  assert.equal(validateManualPeriod(base({ profileViews: 0 }), NOW).ok, true);
  assert.equal(validateManualPeriod(base({ profileViews: MAX_COUNT }), NOW).ok, true);
  assert.equal(errorOf(base({ profileViews: 1.5 })), "Profile views must be a whole number from 0 to 1,000,000.");
  assert.equal(errorOf(base({ calls: -1 })), "Calls must be a whole number from 0 to 1,000,000.");
  assert.equal(errorOf(base({ websiteClicks: Number.NaN })), "Website clicks must be a whole number from 0 to 1,000,000.");
  assert.equal(errorOf(base({ directions: 1_000_001 })), "Directions must be a whole number from 0 to 1,000,000.");
  assert.equal(errorOf(base({ messages: "5" })), "Messages must be a whole number from 0 to 1,000,000.");
  assert.equal(errorOf(base({ bookings: Number.POSITIVE_INFINITY })), "Bookings must be a whole number from 0 to 1,000,000.");
});

test("undefined counts are treated as null", () => {
  const result = validateManualPeriod({ periodStart: "2026-03-01", periodEnd: "2026-03-01", profileViews: 7 }, NOW);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.calls, null);
  assert.equal(result.value.bookings, null);
  assert.equal(result.value.profileViews, 7);
});

test("all six counts empty is rejected", () => {
  assert.equal(errorOf(base({ profileViews: null })), "Enter at least one number.");
  assert.equal(errorOf({ periodStart: "2026-03-01", periodEnd: "2026-03-31" }), "Enter at least one number.");
});

test("periodDays counts both ends inclusively", () => {
  assert.equal(periodDays("2026-03-05", "2026-03-05"), 1);
  assert.equal(periodDays("2026-03-01", "2026-03-02"), 2);
  assert.equal(periodDays("2026-03-01", "2026-03-31"), 31);
  assert.equal(Number.isNaN(periodDays("2026-02-30", "2026-03-01")), true);
});
