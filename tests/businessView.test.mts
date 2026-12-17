import assert from "node:assert/strict";
import test from "node:test";
import {
  LOW_VOLUME_THRESHOLD,
  asOfLabel,
  changeArrow,
  changeOf,
  changeText,
  formatCount,
  funnelSteps,
  googleActions,
  isLowVolume,
  sourceLabel,
  sparklinePath,
  stateNotice,
  sumMetrics,
  trendAlt,
} from "../lib/domain/business/businessView.ts";
import type { BusinessSummary, Metric } from "../lib/domain/business/types.ts";

const metric = (value: number | null, prev: number | null = null): Metric => ({
  value,
  prev,
  source: value === null ? null : "google",
  asOf: value === null ? null : "2026-12-15",
});

function summary(overrides: Partial<BusinessSummary> = {}): BusinessSummary {
  const base: BusinessSummary = {
    state: "ok",
    message: null,
    range: 28,
    manualPeriod: null,
    location: { title: "Test Cafe" },
    google: {
      profileViews: metric(null),
      calls: metric(null),
      websiteClicks: metric(null),
      directions: metric(null),
      messages: metric(null),
      bookings: metric(null),
    },
    site: { visitsFromGoogle: metric(null), contactTaps: metric(null) },
    enquiries: { received: metric(null), repliedUnderMinute: metric(null), booked: metric(null) },
    trend: [],
    leaks: [],
    reviews: null,
    profileHealth: null,
    searchTerms: [],
  };
  return { ...base, ...overrides };
}

test("changeOf: null value or null prev gives none", () => {
  assert.deepEqual(changeOf({ value: null, prev: 5, source: null, asOf: null }), { kind: "none" });
  assert.deepEqual(changeOf({ value: 5, prev: null, source: "google", asOf: null }), { kind: "none" });
});

test("changeOf: small baselines show raw counts (0 and 9)", () => {
  assert.deepEqual(changeOf(metric(5, 0)), { kind: "counts", value: 5, prev: 0 });
  assert.deepEqual(changeOf(metric(12, 9)), { kind: "counts", value: 12, prev: 9 });
  assert.equal(LOW_VOLUME_THRESHOLD, 10);
});

test("changeOf: prev 10 and above gives a percentage with direction", () => {
  assert.deepEqual(changeOf(metric(15, 10)), { kind: "delta", pct: 50, direction: "up" });
  assert.deepEqual(changeOf(metric(80, 100)), { kind: "delta", pct: 20, direction: "down" });
  assert.deepEqual(changeOf(metric(100, 80)), { kind: "delta", pct: 25, direction: "up" });
  assert.deepEqual(changeOf(metric(0, 100)), { kind: "delta", pct: 100, direction: "down" });
  assert.deepEqual(changeOf(metric(40, 30)), { kind: "delta", pct: 33, direction: "up" });
});

test("changeOf: equal values are flat with pct 0", () => {
  assert.deepEqual(changeOf(metric(10, 10)), { kind: "delta", pct: 0, direction: "flat" });
});

test("changeText and changeArrow cover every change kind", () => {
  assert.equal(changeText({ kind: "none" }), "");
  assert.equal(changeText({ kind: "counts", value: 5, prev: 9 }), "was 9");
  assert.equal(changeText({ kind: "delta", pct: 25, direction: "up" }), "Up 25%");
  assert.equal(changeText({ kind: "delta", pct: 25, direction: "down" }), "Down 25%");
  assert.equal(changeText({ kind: "delta", pct: 0, direction: "flat" }), "No change");

  assert.equal(changeArrow({ kind: "none" }), "");
  assert.equal(changeArrow({ kind: "counts", value: 5, prev: 9 }), "");
  assert.equal(changeArrow({ kind: "delta", pct: 25, direction: "up" }), "▲");
  assert.equal(changeArrow({ kind: "delta", pct: 25, direction: "down" }), "▼");
  assert.equal(changeArrow({ kind: "delta", pct: 0, direction: "flat" }), "–");
});

test("formatCount: null is Not connected, numbers get separators", () => {
  assert.equal(formatCount(null), "Not connected");
  assert.equal(formatCount(0), "0");
  assert.equal(formatCount(1234567), "1,234,567");
});

test("asOfLabel: UTC day and short month, bad input is date unknown", () => {
  assert.equal(asOfLabel("2026-12-15"), "as of 15 Dec");
  assert.equal(asOfLabel("2026-01-05T10:00:00Z"), "as of 5 Jan");
  assert.equal(asOfLabel(null), "date unknown");
  assert.equal(asOfLabel("not a date"), "date unknown");
});

test("sourceLabel maps every source and null", () => {
  assert.equal(sourceLabel("google"), "Google Business Profile");
  assert.equal(sourceLabel("ga4"), "Google Analytics");
  assert.equal(sourceLabel("marlo"), "Marlo");
  assert.equal(sourceLabel("manual"), "Entered by hand");
  assert.equal(sourceLabel(null), "Not connected");
});

test("sumMetrics: all null gives an all-null metric", () => {
  assert.deepEqual(sumMetrics([metric(null), metric(null)]), { value: null, prev: null, source: null, asOf: null });
});

test("sumMetrics: sums only non-null values and takes the latest asOf", () => {
  const result = sumMetrics([
    { value: 10, prev: 8, source: "google", asOf: "2026-12-10" },
    { value: null, prev: null, source: "ga4", asOf: "2026-12-20" },
    { value: 5, prev: 3, source: "marlo", asOf: "2026-12-15" },
  ]);
  assert.deepEqual(result, { value: 15, prev: 11, source: "google", asOf: "2026-12-15" });
});

test("sumMetrics: any prev null among contributing metrics makes prev null", () => {
  const result = sumMetrics([metric(10, null), metric(5, 3)]);
  assert.equal(result.value, 15);
  assert.equal(result.prev, null);
});

test("sumMetrics: prev null on a null-value metric is ignored; source is first non-null", () => {
  const result = sumMetrics([
    { value: null, prev: null, source: "ga4", asOf: null },
    { value: 4, prev: 2, source: "marlo", asOf: null },
  ]);
  assert.equal(result.prev, 2);
  assert.equal(result.source, "marlo");
  assert.equal(result.asOf, null);
});

test("googleActions sums calls, clicks, directions, messages and bookings", () => {
  const s = summary({
    google: {
      profileViews: metric(null),
      calls: metric(2, 1),
      websiteClicks: metric(3, 2),
      directions: metric(null),
      messages: metric(1, 1),
      bookings: metric(null),
    },
  });
  assert.deepEqual(googleActions(s), { value: 6, prev: 4, source: "google", asOf: "2026-12-15" });
  assert.equal(googleActions(summary()).value, null);
});

test("funnelSteps: order, labels and connected flags", () => {
  const steps = funnelSteps(summary());
  assert.deepEqual(
    steps.map((s) => s.key),
    ["profileViews", "actions", "visits", "taps", "enquiries", "replied", "booked"],
  );
  assert.equal(steps[0].label, "Profile views");
  assert.equal(steps[2].label, "Site visits from Google");
  assert.equal(steps[6].label, "Booked (you confirm)");
  assert.ok(steps.every((s) => s.connected === false));
});

test("funnelSteps: widths with a null step, min width 2, and notes", () => {
  const s = summary({
    google: {
      profileViews: metric(200),
      calls: metric(1),
      websiteClicks: metric(null),
      directions: metric(null),
      messages: metric(null),
      bookings: metric(null),
    },
    site: { visitsFromGoogle: metric(null), contactTaps: metric(1) },
  });
  const steps = funnelSteps(s);
  const byKey = Object.fromEntries(steps.map((st) => [st.key, st]));
  assert.equal(byKey.profileViews.widthPct, 100);
  assert.equal(byKey.profileViews.note, null);
  assert.equal(byKey.actions.widthPct, 2);
  assert.equal(byKey.visits.connected, false);
  assert.equal(byKey.visits.widthPct, 0);
  assert.equal(byKey.visits.note, "Needs the Google profile link with a UTM tag and Google Analytics");
  assert.equal(byKey.taps.widthPct, 2);
  assert.equal(byKey.taps.note, null);
  assert.equal(byKey.enquiries.note, "Needs the Marlo inbox");
  assert.equal(byKey.booked.widthPct, 0);
});

test("funnelSteps: widths round to one decimal", () => {
  const s = summary({
    google: {
      profileViews: metric(300),
      calls: metric(100),
      websiteClicks: metric(null),
      directions: metric(null),
      messages: metric(null),
      bookings: metric(null),
    },
  });
  const byKey = Object.fromEntries(funnelSteps(s).map((st) => [st.key, st]));
  assert.equal(byKey.actions.widthPct, 33.3);
  assert.equal(byKey.profileViews.widthPct, 100);
});

test("funnelSteps: max 0 gives width 0 for every step", () => {
  const s = summary({
    google: {
      profileViews: metric(0),
      calls: metric(0),
      websiteClicks: metric(null),
      directions: metric(null),
      messages: metric(null),
      bookings: metric(null),
    },
  });
  const steps = funnelSteps(s);
  assert.ok(steps.every((st) => st.widthPct === 0));
  assert.equal(steps[0].connected, true);
});

test("funnelSteps: profile notes are shared by profileViews and actions when not connected", () => {
  const steps = funnelSteps(summary());
  assert.equal(steps[0].note, "Connect Google Business Profile or enter your numbers by hand");
  assert.equal(steps[1].note, "Connect Google Business Profile or enter your numbers by hand");
  assert.equal(steps[3].note, "Needs the Marlo site script");
});

test("stateNotice: every state", () => {
  assert.deepEqual(stateNotice("not_connected", null), {
    tone: "info",
    title: "Connect your Google Business Profile",
    body: "Connect it to see real numbers from Google, or enter the numbers from your Performance tab by hand.",
  });
  assert.deepEqual(stateNotice("pending_approval", null), {
    tone: "warning",
    title: "Waiting for Google approval",
    body: "Google has not approved API access for this project yet. Your numbers appear here once it does. Meanwhile you can enter your Performance numbers by hand.",
  });
  assert.deepEqual(stateNotice("collecting", null), {
    tone: "info",
    title: "Collecting your first numbers",
    body: "The first numbers arrive after the first sync, about 2 days.",
  });
  assert.equal(stateNotice("ok", null), null);
  assert.deepEqual(stateNotice("needs_reconnect", null), {
    tone: "warning",
    title: "Reconnect Google",
    body: "Google no longer accepts the saved connection. Reconnect to keep numbers current.",
  });
  assert.equal(stateNotice("needs_reconnect", "Token expired")?.body, "Token expired");
  assert.deepEqual(stateNotice("error", null), {
    tone: "danger",
    title: "Could not load business numbers",
    body: "Try again in a moment.",
  });
  assert.equal(stateNotice("error", "Timeout")?.body, "Timeout");
});

test("isLowVolume: below 10 actions is low, 10 is not, null is not", () => {
  const withCalls = (v: number | null) => summary({ google: { ...summary().google, calls: metric(v) } });
  assert.equal(isLowVolume(withCalls(9)), true);
  assert.equal(isLowVolume(withCalls(0)), true);
  assert.equal(isLowVolume(withCalls(10)), false);
  assert.equal(isLowVolume(withCalls(null)), false);
});

test("sparklinePath: fewer than two values gives empty string", () => {
  assert.equal(sparklinePath([], 100, 20), "");
  assert.equal(sparklinePath([5], 100, 20), "");
});

test("sparklinePath: flat values draw a line at the vertical middle", () => {
  assert.equal(sparklinePath([3, 3, 3], 100, 20), "M 2 10 L 50 10 L 98 10");
});

test("sparklinePath: increasing values draw higher (smaller y)", () => {
  assert.equal(sparklinePath([0, 10], 100, 20), "M 2 18 L 98 2");
  assert.equal(sparklinePath([0, 1, 2], 100, 20), "M 2 18 L 50 10 L 98 2");
});

test("sparklinePath: y values round to two decimals", () => {
  assert.equal(sparklinePath([0, 1, 3], 100, 20), "M 2 18 L 50 12.67 L 98 2");
});

test("trendAlt: empty and summarised", () => {
  assert.equal(trendAlt([]), "No daily data yet.");
  assert.equal(
    trendAlt([
      { date: "2026-12-01", actions: 3 },
      { date: "2026-12-02", actions: 7 },
      { date: "2026-12-03", actions: 5 },
    ]),
    "Actions per day from 2026-12-01 to 2026-12-03: lowest 3, highest 7, total 15.",
  );
});
