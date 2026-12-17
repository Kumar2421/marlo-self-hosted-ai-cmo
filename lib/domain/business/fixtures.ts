import { EMPTY_METRIC, type BusinessState, type BusinessSummary, type Metric } from "./types";

/** Sample data for the Business tab: the dev preview page and tests. Not used in production. */

const OK_AS_OF = "2026-12-15";
const TREND_START = "2026-11-18";

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const TREND_ACTIONS = [
  1, 2, 1, 3, 2, 1, 0, 2, 3, 4, 2, 1, 1, 0, 2, 3, 4, 2, 1, 0, 2, 3, 3, 1, 2, 1, 0, 2,
];

function googleMetric(value: number | null, prev: number | null): Metric {
  return { value, prev, source: "google", asOf: OK_AS_OF };
}

function okSummary(): BusinessSummary {
  return {
    state: "ok",
    message: null,
    range: 28,
    manualPeriod: null,
    location: { title: "Mlforge Studio" },
    google: {
      profileViews: googleMetric(1240, 1100),
      calls: googleMetric(12, 9),
      websiteClicks: googleMetric(40, 52),
      directions: googleMetric(9, 9),
      messages: googleMetric(2, 0),
      bookings: googleMetric(1, null),
    },
    site: { visitsFromGoogle: EMPTY_METRIC, contactTaps: EMPTY_METRIC },
    enquiries: { received: EMPTY_METRIC, repliedUnderMinute: EMPTY_METRIC, booked: EMPTY_METRIC },
    trend: TREND_ACTIONS.map((actions, i) => ({ date: addDays(TREND_START, i), actions })),
    leaks: [
      {
        findingId: "finding-website-clicks",
        title: "Fewer people tap through to your website",
        why: "Website clicks fell from 52 to 40. Check that your site loads quickly on phones and the link is visible on your profile.",
      },
    ],
    reviews: { rating: 5, count: 11, newThisPeriod: 1, unanswered: 1 },
    profileHealth: {
      passed: 6,
      total: 9,
      items: [
        { label: "Business hours", ok: true },
        { label: "Phone number", ok: true },
        { label: "Website link", ok: true },
        { label: "Primary category", ok: true },
        { label: "Photos added", ok: true },
        { label: "Holiday hours", ok: true },
        { label: "Business description", ok: false },
        { label: "Services listed", ok: false },
        { label: "Service area", ok: false },
      ],
    },
    searchTerms: [
      { keyword: "web design studio", impressions: 318 },
      { keyword: "ml consulting", impressions: 142 },
      { keyword: "ai prototype agency", impressions: 77 },
    ],
  };
}

function emptySummary(state: BusinessState, message: string | null): BusinessSummary {
  return {
    state,
    message,
    range: 28,
    manualPeriod: null,
    location: null,
    google: {
      profileViews: EMPTY_METRIC,
      calls: EMPTY_METRIC,
      websiteClicks: EMPTY_METRIC,
      directions: EMPTY_METRIC,
      messages: EMPTY_METRIC,
      bookings: EMPTY_METRIC,
    },
    site: { visitsFromGoogle: EMPTY_METRIC, contactTaps: EMPTY_METRIC },
    enquiries: { received: EMPTY_METRIC, repliedUnderMinute: EMPTY_METRIC, booked: EMPTY_METRIC },
    trend: [],
    leaks: [],
    reviews: null,
    profileHealth: null,
    searchTerms: [],
  };
}

const STATE_MESSAGE: Partial<Record<BusinessState, string>> = {
  error: "We could not load your Google numbers. Try again in a few minutes.",
  needs_reconnect: "Google no longer accepts the saved connection. Reconnect to keep your numbers current.",
};

/** One fixture per live state. Optional overrides are merged on top. */
export function businessFixture(state: BusinessState, overrides?: Partial<BusinessSummary>): BusinessSummary {
  const base = state === "ok" ? okSummary() : emptySummary(state, STATE_MESSAGE[state] ?? null);
  return { ...base, ...overrides };
}

/** Numbers the owner typed in by hand for a fixed period, shown as-is (no trend, leaks, reviews, health or search terms). */
export function manualFixture(): BusinessSummary {
  const manual = (value: number | null): Metric => ({ value, prev: null, source: "manual", asOf: "2026-11-28" });
  return {
    state: "ok",
    message: null,
    range: 28,
    manualPeriod: { start: "2026-11-01", end: "2026-11-28" },
    location: { title: "Mlforge Studio" },
    google: {
      profileViews: manual(980),
      calls: manual(7),
      websiteClicks: manual(31),
      directions: manual(4),
      messages: manual(1),
      bookings: manual(0),
    },
    site: { visitsFromGoogle: EMPTY_METRIC, contactTaps: EMPTY_METRIC },
    enquiries: { received: EMPTY_METRIC, repliedUnderMinute: EMPTY_METRIC, booked: EMPTY_METRIC },
    trend: [],
    leaks: [],
    reviews: null,
    profileHealth: null,
    searchTerms: [],
  };
}
