import { periodDays } from "./manualPeriod.ts";
import {
  BUSINESS_RANGES,
  EMPTY_METRIC,
  type BusinessRange,
  type BusinessState,
  type BusinessSummary,
  type ManualPeriodInput,
  type Metric,
} from "./types.ts";

/**
 * Builds the Business tab payload from hand-entered period totals. Pure.
 *
 * The newest period (by end date) is the current one. The comparison period is the newest period that ends
 * before the current one starts AND is about as long (within 3 days), otherwise there is no comparison and the
 * tab shows no change at all. Everything not entered stays null, so the tab says "Not connected", never 0.
 */

export type ManualPeriodRow = ManualPeriodInput & { updatedAt: string };

/** How much longer or shorter the comparison period may be, in days. */
const COMPARABLE_DAYS = 3;

export function emptyBusinessSummary(state: BusinessState, message: string | null = null): BusinessSummary {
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

/** The standard range closest to a period's length, so the (disabled) range control still reads sensibly. */
export function nearestRange(days: number): BusinessRange {
  return BUSINESS_RANGES.reduce((best, r) => (Math.abs(r - days) < Math.abs(best - days) ? r : best), BUSINESS_RANGES[0]);
}

type CountKey = "profileViews" | "calls" | "websiteClicks" | "directions" | "messages" | "bookings";

function manualMetric(current: ManualPeriodRow, previous: ManualPeriodRow | null, key: CountKey): Metric {
  const value = current[key];
  if (value === null) return EMPTY_METRIC;
  return { value, prev: previous ? previous[key] : null, source: "manual", asOf: current.periodEnd };
}

export function pickPeriods(rows: ManualPeriodRow[]): { current: ManualPeriodRow; previous: ManualPeriodRow | null } | null {
  if (rows.length === 0) return null;
  const byNewest = [...rows].sort((a, b) =>
    a.periodEnd === b.periodEnd ? b.updatedAt.localeCompare(a.updatedAt) : b.periodEnd.localeCompare(a.periodEnd),
  );
  const current = byNewest[0];
  const length = periodDays(current.periodStart, current.periodEnd);
  const previous =
    byNewest.find(
      (row) =>
        row !== current &&
        row.periodEnd < current.periodStart &&
        Math.abs(periodDays(row.periodStart, row.periodEnd) - length) <= COMPARABLE_DAYS,
    ) ?? null;
  return { current, previous };
}

export function buildManualSummary(rows: ManualPeriodRow[]): BusinessSummary {
  const picked = pickPeriods(rows);
  if (!picked) return emptyBusinessSummary("not_connected");
  const { current, previous } = picked;
  const summary = emptyBusinessSummary("ok");
  summary.range = nearestRange(periodDays(current.periodStart, current.periodEnd));
  summary.manualPeriod = { start: current.periodStart, end: current.periodEnd };
  summary.google = {
    profileViews: manualMetric(current, previous, "profileViews"),
    calls: manualMetric(current, previous, "calls"),
    websiteClicks: manualMetric(current, previous, "websiteClicks"),
    directions: manualMetric(current, previous, "directions"),
    messages: manualMetric(current, previous, "messages"),
    bookings: manualMetric(current, previous, "bookings"),
  };
  return summary;
}
