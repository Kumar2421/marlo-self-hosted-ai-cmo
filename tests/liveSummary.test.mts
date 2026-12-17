import assert from "node:assert/strict";
import test from "node:test";
import { buildLiveSummary, type LiveSummaryInput } from "../lib/domain/business/liveSummary.ts";
import type { GbpDailyRow, GbpMetricName } from "../lib/domain/business/gbpTypes.ts";

const base: LiveSummaryInput = {
  rows: [],
  range: 28,
  locationTitle: "Acme Dental",
  apiState: "ok",
  lastError: null,
  needsReconnect: false,
};

function addDays(ymd: string, days: number): string {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** One row per day for `metric`, `days` days ending on `end`, each with `value`. */
function daily(metric: GbpMetricName, end: string, days: number, value: number): GbpDailyRow[] {
  return Array.from({ length: days }, (_, i) => ({ date: addDays(end, -i), metric, value }));
}

const END = "2026-12-10";

test("needsReconnect beats everything, keeps location and range and the message", () => {
  const s = buildLiveSummary({ ...base, needsReconnect: true, lastError: "Token expired", range: 7, rows: daily("CALL_CLICKS", END, 7, 3), apiState: "ok" });
  assert.equal(s.state, "needs_reconnect");
  assert.equal(s.message, "Token expired");
  assert.deepEqual(s.location, { title: "Acme Dental" });
  assert.equal(s.range, 7);
  assert.equal(s.google.calls.value, null);
});

test("needsReconnect beats quota_zero and error with no rows", () => {
  assert.equal(buildLiveSummary({ ...base, needsReconnect: true, apiState: "quota_zero" }).state, "needs_reconnect");
  assert.equal(buildLiveSummary({ ...base, needsReconnect: true, apiState: "error" }).state, "needs_reconnect");
});

test("quota_zero with no rows is pending_approval, message null, location kept", () => {
  const s = buildLiveSummary({ ...base, apiState: "quota_zero" });
  assert.equal(s.state, "pending_approval");
  assert.equal(s.message, null);
  assert.deepEqual(s.location, { title: "Acme Dental" });
  assert.equal(s.google.calls.value, null);
  assert.deepEqual(s.trend, []);
});

test("error with no rows uses lastError, or a default message", () => {
  const withErr = buildLiveSummary({ ...base, apiState: "error", lastError: "Google is down" });
  assert.equal(withErr.state, "error");
  assert.equal(withErr.message, "Google is down");
  const noErr = buildLiveSummary({ ...base, apiState: "error" });
  assert.equal(noErr.message, "Could not load business numbers from Google.");
});

test("no rows and apiState unknown or ok is collecting", () => {
  assert.equal(buildLiveSummary({ ...base, apiState: "unknown" }).state, "collecting");
  assert.equal(buildLiveSummary({ ...base, apiState: "ok" }).state, "collecting");
  assert.equal(buildLiveSummary(base).location?.title, "Acme Dental");
});

test("empty rows never produce zeros", () => {
  for (const apiState of ["unknown", "ok", "quota_zero", "error"] as const) {
    const s = buildLiveSummary({ ...base, apiState });
    assert.equal(s.google.profileViews.value, null);
    assert.equal(s.google.calls.value, null);
    assert.equal(s.google.bookings.value, null);
    assert.deepEqual(s.trend, []);
  }
});

test("rows present and quota_zero stays ok with the old numbers", () => {
  const s = buildLiveSummary({ ...base, apiState: "quota_zero", rows: daily("CALL_CLICKS", END, 28, 2) });
  assert.equal(s.state, "ok");
  assert.equal(s.google.calls.value, 56);
});

test("28 day sums for the current period, previous period from earlier rows", () => {
  const rows = [...daily("CALL_CLICKS", END, 28, 2), ...daily("CALL_CLICKS", addDays(END, -28), 28, 5)];
  const s = buildLiveSummary({ ...base, rows });
  assert.equal(s.state, "ok");
  assert.equal(s.range, 28);
  assert.deepEqual(s.google.calls, { value: 56, prev: 140, source: "google", asOf: END });
});

test("7 day sums for the current period, previous period from earlier rows", () => {
  const rows = [...daily("WEBSITE_CLICKS", END, 7, 4), ...daily("WEBSITE_CLICKS", addDays(END, -7), 7, 1)];
  const s = buildLiveSummary({ ...base, range: 7, rows });
  assert.equal(s.google.websiteClicks.value, 28);
  assert.equal(s.google.websiteClicks.prev, 7);
});

test("prev is null when there are no rows at all in the previous period", () => {
  const s = buildLiveSummary({ ...base, rows: daily("CALL_CLICKS", END, 28, 2) });
  assert.equal(s.google.calls.prev, null);
});

test("prev is set when any metric has a row in the previous period, even if this metric has none there", () => {
  const rows = [...daily("CALL_CLICKS", END, 28, 2), ...daily("WEBSITE_CLICKS", addDays(END, -28), 1, 9)];
  const s = buildLiveSummary({ ...base, rows });
  assert.equal(s.google.calls.prev, 0);
});

test("a metric with no rows anywhere stays null; one with rows only outside the period is 0", () => {
  const rows = [...daily("CALL_CLICKS", END, 28, 2), ...daily("BUSINESS_BOOKINGS", addDays(END, -60), 3, 4)];
  const s = buildLiveSummary({ ...base, rows });
  assert.equal(s.google.directions.value, null);
  assert.equal(s.google.directions.source, null);
  assert.equal(s.google.bookings.value, 0);
  assert.equal(s.google.bookings.source, "google");
  assert.equal(s.google.bookings.asOf, END);
});

test("profileViews sums the four impression metrics", () => {
  const rows = [
    ...daily("BUSINESS_IMPRESSIONS_DESKTOP_MAPS", END, 7, 1),
    ...daily("BUSINESS_IMPRESSIONS_DESKTOP_SEARCH", END, 7, 2),
    ...daily("BUSINESS_IMPRESSIONS_MOBILE_MAPS", END, 7, 3),
    ...daily("BUSINESS_IMPRESSIONS_MOBILE_SEARCH", END, 7, 4),
  ];
  const s = buildLiveSummary({ ...base, range: 7, rows });
  assert.equal(s.google.profileViews.value, 70);
  assert.equal(s.google.profileViews.prev, null);
});

test("profileViews is null when no impression row exists, even with other metrics", () => {
  const s = buildLiveSummary({ ...base, rows: daily("CALL_CLICKS", END, 7, 1) });
  assert.equal(s.google.profileViews.value, null);
});

test("messages, directions and bookings map to their metrics", () => {
  const rows = [
    ...daily("BUSINESS_CONVERSATIONS", END, 7, 1),
    ...daily("BUSINESS_DIRECTION_REQUESTS", END, 7, 2),
    ...daily("BUSINESS_BOOKINGS", END, 7, 3),
  ];
  const s = buildLiveSummary({ ...base, range: 7, rows });
  assert.equal(s.google.messages.value, 7);
  assert.equal(s.google.directions.value, 14);
  assert.equal(s.google.bookings.value, 21);
});

test("end is the latest date in rows, not today", () => {
  const rows = daily("CALL_CLICKS", "2026-01-15", 7, 1);
  const s = buildLiveSummary({ ...base, range: 7, rows });
  assert.equal(s.google.calls.asOf, "2026-01-15");
  assert.equal(s.google.calls.value, 7);
  assert.equal(s.trend.at(-1)?.date, "2026-01-15");
});

test("asOf equals end for every metric that has data", () => {
  const rows = [...daily("CALL_CLICKS", "2026-03-02", 3, 1), ...daily("WEBSITE_CLICKS", "2026-02-27", 3, 1)];
  const s = buildLiveSummary({ ...base, range: 7, rows });
  assert.equal(s.google.calls.asOf, "2026-03-02");
  assert.equal(s.google.websiteClicks.asOf, "2026-03-02");
});

test("trend has range length, oldest first, missing days are 0", () => {
  const rows: GbpDailyRow[] = [
    { date: END, metric: "CALL_CLICKS", value: 5 },
    { date: addDays(END, -2), metric: "WEBSITE_CLICKS", value: 2 },
    { date: addDays(END, -2), metric: "BUSINESS_IMPRESSIONS_MOBILE_MAPS", value: 99 },
  ];
  const s = buildLiveSummary({ ...base, range: 7, rows });
  assert.equal(s.trend.length, 7);
  assert.equal(s.trend[0].date, addDays(END, -6));
  assert.equal(s.trend[6].date, END);
  assert.equal(s.trend[6].actions, 5);
  assert.equal(s.trend[4].actions, 2);
  assert.equal(s.trend[0].actions, 0);
  assert.equal(s.trend.filter((d) => d.actions === 0).length, 5);
});

test("trend counts only the five action metrics, not impressions", () => {
  const s = buildLiveSummary({ ...base, range: 7, rows: daily("BUSINESS_IMPRESSIONS_DESKTOP_MAPS", END, 7, 50) });
  assert.equal(s.trend.length, 7);
  assert.ok(s.trend.every((d) => d.actions === 0));
});

test("trend for 28 days has 28 entries", () => {
  const s = buildLiveSummary({ ...base, rows: daily("CALL_CLICKS", END, 1, 1) });
  assert.equal(s.trend.length, 28);
});

test("rows given in any order give the same result", () => {
  const rows = [...daily("CALL_CLICKS", END, 7, 1), ...daily("CALL_CLICKS", addDays(END, -7), 7, 3)];
  const a = buildLiveSummary({ ...base, range: 7, rows });
  const b = buildLiveSummary({ ...base, range: 7, rows: [...rows].reverse() });
  assert.deepEqual(a, b);
});

test("ok summary leaves the rest of the payload empty and manualPeriod null", () => {
  const s = buildLiveSummary({ ...base, rows: daily("CALL_CLICKS", END, 28, 1) });
  assert.equal(s.manualPeriod, null);
  assert.equal(s.message, null);
  assert.equal(s.site.contactTaps.value, null);
  assert.equal(s.enquiries.received.value, null);
  assert.equal(s.reviews, null);
  assert.deepEqual(s.searchTerms, []);
});

test("no location title gives location null", () => {
  const s = buildLiveSummary({ ...base, locationTitle: null, rows: daily("CALL_CLICKS", END, 7, 1), range: 7 });
  assert.equal(s.location, null);
});
