/**
 * Shared types for the Google Business Profile connection. Pure types and small constants, no I/O.
 *
 * APIs used (all need OAuth scope https://www.googleapis.com/auth/business.manage):
 *  - Account Management  GET https://mybusinessaccountmanagement.googleapis.com/v1/accounts
 *  - Business Information GET https://mybusinessbusinessinformation.googleapis.com/v1/{accounts/ID}/locations?readMask=name,title
 *  - Performance          GET https://businessprofileperformance.googleapis.com/v1/{locations/ID}:fetchMultiDailyMetricsTimeSeries
 */

export const GBP_SCOPE = "https://www.googleapis.com/auth/business.manage";

export const GBP_METRICS = [
  "BUSINESS_IMPRESSIONS_DESKTOP_MAPS",
  "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH",
  "BUSINESS_IMPRESSIONS_MOBILE_MAPS",
  "BUSINESS_IMPRESSIONS_MOBILE_SEARCH",
  "CALL_CLICKS",
  "WEBSITE_CLICKS",
  "BUSINESS_DIRECTION_REQUESTS",
  "BUSINESS_CONVERSATIONS",
  "BUSINESS_BOOKINGS",
] as const;

export type GbpMetricName = (typeof GBP_METRICS)[number];

/** The four impression metrics add up to "profile views". */
export const GBP_IMPRESSION_METRICS: readonly GbpMetricName[] = [
  "BUSINESS_IMPRESSIONS_DESKTOP_MAPS",
  "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH",
  "BUSINESS_IMPRESSIONS_MOBILE_MAPS",
  "BUSINESS_IMPRESSIONS_MOBILE_SEARCH",
];

/** One stored day of one metric. `date` is YYYY-MM-DD. */
export type GbpDailyRow = { date: string; metric: GbpMetricName; value: number };

/** quota = not approved or rate limited (HTTP 429), auth = token rejected or no permission, other = anything else. */
export type GbpErrorKind = "quota" | "auth" | "not_found" | "other";

export class GbpApiError extends Error {
  readonly kind: GbpErrorKind;
  readonly status: number;
  constructor(kind: GbpErrorKind, status: number, message: string) {
    super(message);
    this.name = "GbpApiError";
    this.kind = kind;
    this.status = status;
  }
}

/** The only network access the API client needs. The real one wraps fetch, tests pass a fake. */
export type GbpHttp = (url: string, accessToken: string) => Promise<{ status: number; body: unknown }>;

export type GbpAccount = { name: string; accountName: string };
/** `name` looks like "locations/123456789". */
export type GbpLocation = { name: string; title: string };

/** Last result of talking to Google, kept so the UI can say what is wrong. */
export type GbpApiState = "unknown" | "ok" | "quota_zero" | "error";

export type GbpConnectionState = "not_connected" | "needs_location" | "connected" | "needs_reconnect";

/** What GET /api/agents/business/connection returns. */
export type GbpConnectionStatus = {
  state: GbpConnectionState;
  /** Google account email that granted access, or null. */
  email: string | null;
  location: GbpLocation | null;
  apiState: GbpApiState;
  /** ISO timestamp of the last successful sync, or null. */
  lastSyncedAt: string | null;
  /** Plain-language problem, or null. */
  lastError: string | null;
  /** Only when state is needs_location: the locations the user can pick from. */
  locations: GbpLocation[];
};
