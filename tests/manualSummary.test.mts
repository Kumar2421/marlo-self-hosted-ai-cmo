import assert from "node:assert/strict";
import test from "node:test";
import { buildManualSummary, emptyBusinessSummary, nearestRange, pickPeriods, type ManualPeriodRow } from "../lib/domain/business/manualSummary.ts";

function row(start: string, end: string, over: Partial<ManualPeriodRow> = {}): ManualPeriodRow {
  return {
    periodStart: start,
    periodEnd: end,
    profileViews: null,
    calls: null,
    websiteClicks: null,
    directions: null,
    messages: null,
    bookings: null,
    updatedAt: "2026-12-01T00:00:00Z",
    ...over,
  };
}

test("no rows: not connected, every number null (never zero)", () => {
  const s = buildManualSummary([]);
  assert.equal(s.state, "not_connected");
  assert.equal(s.manualPeriod, null);
  assert.equal(s.google.calls.value, null);
  assert.equal(s.google.profileViews.value, null);
  assert.equal(s.site.contactTaps.value, null);
  assert.equal(s.enquiries.received.value, null);
  assert.deepEqual(s.trend, []);
  assert.equal(s.reviews, null);
});

test("one period: ok, manual source, as-of is the period end, no comparison", () => {
  const s = buildManualSummary([row("2026-11-01", "2026-11-28", { calls: 12, websiteClicks: 40 })]);
  assert.equal(s.state, "ok");
  assert.deepEqual(s.manualPeriod, { start: "2026-11-01", end: "2026-11-28" });
  assert.deepEqual(s.google.calls, { value: 12, prev: null, source: "manual", asOf: "2026-11-28" });
  assert.equal(s.google.websiteClicks.value, 40);
});

test("a count left blank stays null, not zero, while 0 entered stays 0", () => {
  const s = buildManualSummary([row("2026-11-01", "2026-11-28", { calls: 0 })]);
  assert.equal(s.google.calls.value, 0);
  assert.equal(s.google.directions.value, null);
  assert.equal(s.google.directions.source, null);
});

test("the newest period by end date is current; the comparable earlier one is prev", () => {
  const s = buildManualSummary([
    row("2026-10-04", "2026-10-31", { calls: 9 }),
    row("2026-11-01", "2026-11-28", { calls: 12 }),
  ]);
  assert.equal(s.google.calls.value, 12);
  assert.equal(s.google.calls.prev, 9);
});

test("a previous period of very different length is not used", () => {
  const s = buildManualSummary([
    row("2026-10-25", "2026-10-31", { calls: 3 }),
    row("2026-11-01", "2026-11-28", { calls: 12 }),
  ]);
  assert.equal(s.google.calls.prev, null);
});

test("a previous period that overlaps the current one is not used", () => {
  const s = buildManualSummary([
    row("2026-10-20", "2026-11-16", { calls: 9 }),
    row("2026-11-01", "2026-11-28", { calls: 12 }),
  ]);
  assert.equal(s.google.calls.prev, null);
});

test("prev stays null for a metric the earlier period did not have", () => {
  const s = buildManualSummary([
    row("2026-10-04", "2026-10-31", { calls: 9 }),
    row("2026-11-01", "2026-11-28", { calls: 12, directions: 5 }),
  ]);
  assert.equal(s.google.directions.value, 5);
  assert.equal(s.google.directions.prev, null);
});

test("same end date: the most recently updated row wins", () => {
  const picked = pickPeriods([
    row("2026-11-01", "2026-11-28", { calls: 1, updatedAt: "2026-12-01T00:00:00Z" }),
    row("2026-11-02", "2026-11-28", { calls: 2, updatedAt: "2026-12-05T00:00:00Z" }),
  ]);
  assert.equal(picked?.current.calls, 2);
});

test("pickPeriods on nothing is null", () => {
  assert.equal(pickPeriods([]), null);
});

test("range is the closest standard range to the entered period", () => {
  assert.equal(nearestRange(7), 7);
  assert.equal(nearestRange(28), 28);
  assert.equal(nearestRange(30), 28);
  assert.equal(nearestRange(58), 28);
  assert.equal(nearestRange(60), 90);
  assert.equal(nearestRange(93), 90);
  assert.equal(nearestRange(1), 7);
});

test("the summary carries no site or enquiry numbers from Google data", () => {
  const s = buildManualSummary([row("2026-11-01", "2026-11-28", { calls: 12, profileViews: 1240 })]);
  assert.equal(s.site.visitsFromGoogle.value, null);
  assert.equal(s.enquiries.received.value, null);
});

test("emptyBusinessSummary keeps the state and message", () => {
  const s = emptyBusinessSummary("error", "Something broke");
  assert.equal(s.state, "error");
  assert.equal(s.message, "Something broke");
});
