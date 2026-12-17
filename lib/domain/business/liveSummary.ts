import { GBP_IMPRESSION_METRICS, type GbpApiState, type GbpDailyRow, type GbpMetricName } from "./gbpTypes.ts";
import { emptyBusinessSummary } from "./manualSummary.ts";
import { EMPTY_METRIC, type BusinessRange, type BusinessSummary, type Metric } from "./types.ts";

/**
 * Builds the Business tab payload from stored Google Business Profile daily rows. Pure.
 *
 * The current period is the `range` days ending on the latest date in `rows`; the previous period is the same
 * number of days right before it. A metric with no row anywhere is "Not connected" (value null), never 0.
 */

export type LiveSummaryInput = {
  /** Stored daily rows for ONE location, any order, any date range. */
  rows: GbpDailyRow[];
  range: BusinessRange;
  locationTitle: string | null;
  apiState: GbpApiState;
  lastError: string | null;
  needsReconnect: boolean;
};

const DAY_MS = 86_400_000;

/** Adds whole days to a YYYY-MM-DD string using UTC arithmetic. */
function addDays(ymd: string, days: number): string {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

const ACTION_METRICS: GbpMetricName[] = ["CALL_CLICKS", "WEBSITE_CLICKS", "BUSINESS_DIRECTION_REQUESTS", "BUSINESS_CONVERSATIONS", "BUSINESS_BOOKINGS"];

export function buildLiveSummary(input: LiveSummaryInput): BusinessSummary {
  const location = input.locationTitle ? { title: input.locationTitle } : null;

  if (input.needsReconnect) {
    return withHeader(emptyBusinessSummary("needs_reconnect", input.lastError), input.range, location);
  }
  if (input.rows.length === 0) {
    if (input.apiState === "quota_zero") return withHeader(emptyBusinessSummary("pending_approval"), input.range, location);
    if (input.apiState === "error") {
      return withHeader(
        emptyBusinessSummary("error", input.lastError ?? "Could not load business numbers from Google."),
        input.range,
        location,
      );
    }
    return withHeader(emptyBusinessSummary("collecting"), input.range, location);
  }

  const rows = input.rows;
  const end = rows.reduce((latest, r) => (r.date > latest ? r.date : latest), rows[0].date);
  const curStart = addDays(end, -(input.range - 1));
  const prevEnd = addDays(end, -input.range);
  const prevStart = addDays(end, -(2 * input.range - 1));

  const inRange = (r: GbpDailyRow, start: string, stop: string) => r.date >= start && r.date <= stop;
  const current = rows.filter((r) => inRange(r, curStart, end));
  const previous = rows.filter((r) => inRange(r, prevStart, prevEnd));

  const sumOf = (list: GbpDailyRow[], metrics: GbpMetricName[]) =>
    list.reduce((total, r) => (metrics.includes(r.metric) ? total + r.value : total), 0);

  const metricFor = (metrics: GbpMetricName[]): Metric => {
    if (!rows.some((r) => metrics.includes(r.metric))) return EMPTY_METRIC;
    return {
      value: sumOf(current, metrics),
      prev: previous.length > 0 ? sumOf(previous, metrics) : null,
      source: "google",
      asOf: end,
    };
  };

  const trend: { date: string; actions: number }[] = [];
  if (current.length > 0) {
    for (let i = input.range - 1; i >= 0; i--) {
      const date = addDays(end, -i);
      const actions = current
        .filter((r) => r.date === date && ACTION_METRICS.includes(r.metric))
        .reduce((total, r) => total + r.value, 0);
      trend.push({ date, actions });
    }
  }

  return {
    ...withHeader(emptyBusinessSummary("ok"), input.range, location),
    google: {
      profileViews: metricFor([...GBP_IMPRESSION_METRICS]),
      calls: metricFor(["CALL_CLICKS"]),
      websiteClicks: metricFor(["WEBSITE_CLICKS"]),
      directions: metricFor(["BUSINESS_DIRECTION_REQUESTS"]),
      messages: metricFor(["BUSINESS_CONVERSATIONS"]),
      bookings: metricFor(["BUSINESS_BOOKINGS"]),
    },
    trend,
  };
}

function withHeader(summary: BusinessSummary, range: BusinessRange, location: { title: string } | null): BusinessSummary {
  return { ...summary, range, manualPeriod: null, location };
}
