/**
 * The one contract between the Business tab and its API. Pure types, no I/O.
 *
 * Honesty rules the whole feature follows:
 *  - A number with `value: null` means "no source connected" and is shown as "Not connected", never as 0.
 *  - Google "actions" (calls, website clicks, directions, messages, bookings) are never called "enquiries".
 *    "Enquiries" means only what Marlo itself captured.
 *  - Every number says where it came from (`source`) and the day it is current to (`asOf`).
 */

export const BUSINESS_RANGES = [7, 28, 90] as const;
export type BusinessRange = (typeof BUSINESS_RANGES)[number];

export type MetricSource = "google" | "marlo" | "ga4" | "manual";

export type Metric = {
  /** null = no source connected for this number. */
  value: number | null;
  /** The same number for the period just before. null = unknown. */
  prev: number | null;
  source: MetricSource | null;
  /** YYYY-MM-DD the number is current to, or null when unknown. */
  asOf: string | null;
};

export type BusinessState =
  | "not_connected"
  | "pending_approval"
  | "collecting"
  | "ok"
  | "needs_reconnect"
  | "error";

export type BusinessSummary = {
  state: BusinessState;
  /** Plain-language detail for `error` and `needs_reconnect`, otherwise null. */
  message: string | null;
  range: BusinessRange;
  /** For manual data the period is fixed by what the owner entered: YYYY-MM-DD. Null for live data. */
  manualPeriod: { start: string; end: string } | null;
  location: { title: string } | null;
  /** Layer 1 and 2: found and acted on Google. */
  google: {
    profileViews: Metric;
    calls: Metric;
    websiteClicks: Metric;
    directions: Metric;
    messages: Metric;
    bookings: Metric;
  };
  /** Layer 3: acted on the owner's own site. */
  site: {
    visitsFromGoogle: Metric;
    contactTaps: Metric;
  };
  /** Layer 4: only what Marlo captured. */
  enquiries: {
    received: Metric;
    repliedUnderMinute: Metric;
    booked: Metric;
  };
  /** Daily "actions on Google" for the sparkline. Empty when there is no daily data. */
  trend: { date: string; actions: number }[];
  leaks: { findingId: string; title: string; why: string }[];
  reviews: { rating: number | null; count: number | null; newThisPeriod: number; unanswered: number } | null;
  profileHealth: { passed: number; total: number; items: { label: string; ok: boolean }[] } | null;
  searchTerms: { keyword: string; impressions: number }[];
};

/** What the owner types in by hand while Google access is not available. Period totals, as the Performance tab shows them. */
export type ManualPeriodInput = {
  /** YYYY-MM-DD */
  periodStart: string;
  /** YYYY-MM-DD, on or after periodStart */
  periodEnd: string;
  profileViews: number | null;
  calls: number | null;
  websiteClicks: number | null;
  directions: number | null;
  messages: number | null;
  bookings: number | null;
};

export const EMPTY_METRIC: Metric = { value: null, prev: null, source: null, asOf: null };
