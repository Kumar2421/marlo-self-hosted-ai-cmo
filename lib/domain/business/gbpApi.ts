/**
 * Google Business Profile API client. Pure logic on top of an injected GbpHttp, no React.
 * Only `realGbpHttp` touches the network (global fetch).
 */

import { GBP_METRICS, GbpApiError } from "./gbpTypes.ts";
import type { GbpAccount, GbpDailyRow, GbpErrorKind, GbpHttp, GbpLocation, GbpMetricName } from "./gbpTypes.ts";

const ACCOUNTS_URL = "https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20";
const LOCATIONS_BASE = "https://mybusinessbusinessinformation.googleapis.com/v1/";
const PERFORMANCE_BASE = "https://businessprofileperformance.googleapis.com/v1/";
const MAX_PAGES = 5;
const TIMEOUT_MS = 20000;

const ACCOUNT_NAME_PATTERN = /^accounts\/[\w-]+$/;
const LOCATION_NAME_PATTERN = /^locations\/\d+$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const QUOTA_MESSAGE = "Google has not approved this project for the Business Profile API yet, the API is not enabled, or the request limit was reached.";
const AUTH_MESSAGE = "Google no longer accepts the saved permission. Reconnect Google Business Profile.";
const NOT_FOUND_MESSAGE = "Google could not find that business location.";

export const realGbpHttp: GbpHttp = async (url, accessToken) => {
  let status: number;
  let raw: string;
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    raw = await response.text();
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new GbpApiError("other", 0, "Google did not answer in time.");
    }
    throw new GbpApiError("other", 0, "Could not reach Google.");
  }
  return { status, body: parseBody(raw) };
};

function parseBody(raw: string): unknown {
  if (raw.trim() === "") return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function readObject(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * A 403 can mean the saved permission is bad (reconnect) or that the Google Cloud project has the API disabled or not
 * yet approved (waiting). The second is a project problem, so reconnecting would never fix it. The body is only searched
 * for known markers and is never copied into a message.
 */
function looksLikeProjectAccessProblem(body: unknown): boolean {
  let text: string;
  try {
    text = JSON.stringify(body) ?? "";
  } catch {
    return false;
  }
  return /SERVICE_DISABLED|accessNotConfigured|has not been used in project|API has not been enabled/i.test(text);
}

export function classifyGbpError(status: number, body: unknown): GbpApiError {
  const bodyStatus = readObject(readObject(body)?.error)?.status;
  let kind: GbpErrorKind;
  if (status === 429 || bodyStatus === "RESOURCE_EXHAUSTED" || (status === 403 && looksLikeProjectAccessProblem(body))) kind = "quota";
  else if (status === 401 || status === 403) kind = "auth";
  else if (status === 404) kind = "not_found";
  else kind = "other";

  const message =
    kind === "quota"
      ? QUOTA_MESSAGE
      : kind === "auth"
        ? AUTH_MESSAGE
        : kind === "not_found"
          ? NOT_FOUND_MESSAGE
          : `Google answered with an error (${status}).`;
  return new GbpApiError(kind, status, message);
}

/** GET the URL and return the body, or throw the classified error for a non-2xx status. */
async function getOk(http: GbpHttp, url: string, token: string): Promise<unknown> {
  const { status, body } = await http(url, token);
  if (status < 200 || status > 299) throw classifyGbpError(status, body);
  return body;
}

/** Follow nextPageToken (at most MAX_PAGES pages) and collect the array stored under `key`. */
async function collectPages(http: GbpHttp, token: string, baseUrl: string, key: string): Promise<unknown[]> {
  const items: unknown[] = [];
  let pageToken: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = pageToken ? `${baseUrl}&pageToken=${encodeURIComponent(pageToken)}` : baseUrl;
    const data = readObject(await getOk(http, url, token));
    items.push(...asArray(data?.[key]));
    pageToken = typeof data?.nextPageToken === "string" && data.nextPageToken !== "" ? data.nextPageToken : null;
    if (!pageToken) break;
  }
  return items;
}

export async function listAccounts(http: GbpHttp, token: string): Promise<GbpAccount[]> {
  const entries = await collectPages(http, token, ACCOUNTS_URL, "accounts");
  const accounts: GbpAccount[] = [];
  for (const entry of entries) {
    const obj = readObject(entry);
    if (!obj || typeof obj.name !== "string") continue;
    accounts.push({
      name: obj.name,
      accountName: typeof obj.accountName === "string" ? obj.accountName : obj.name,
    });
  }
  return accounts;
}

export async function listLocations(http: GbpHttp, token: string, accountName: string): Promise<GbpLocation[]> {
  if (!ACCOUNT_NAME_PATTERN.test(accountName)) throw new GbpApiError("other", 0, "Invalid account name.");
  const baseUrl = `${LOCATIONS_BASE}${accountName}/locations?readMask=name,title&pageSize=100`;
  const entries = await collectPages(http, token, baseUrl, "locations");
  const locations: GbpLocation[] = [];
  for (const entry of entries) {
    const obj = readObject(entry);
    if (!obj || typeof obj.name !== "string") continue;
    locations.push({ name: obj.name, title: typeof obj.title === "string" ? obj.title : obj.name });
  }
  return locations;
}

type CalendarDate = { year: number; month: number; day: number };

/** Parses YYYY-MM-DD into its parts, or null when the string is not a real calendar date. */
function parseIsoDate(value: string): CalendarDate | null {
  if (!DATE_PATTERN.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return { year, month, day };
}

function formatDate(date: CalendarDate): string {
  return `${String(date.year).padStart(4, "0")}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
}

/** Reads a date object from the API response, or null when it is missing or not a real date. */
function readApiDate(value: unknown): string | null {
  const obj = readObject(value);
  if (!obj) return null;
  const { year, month, day } = obj;
  if (![year, month, day].every((part) => typeof part === "number" && Number.isInteger(part))) return null;
  const parsed = parseIsoDate(
    `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
  );
  return parsed ? formatDate(parsed) : null;
}

function readValue(value: unknown): number | null {
  if (value === undefined || value === null) return 0;
  const number = typeof value === "string" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isFinite(number) || number < 0) return null;
  return Math.round(number);
}

export async function fetchDailyMetrics(
  http: GbpHttp,
  token: string,
  locationName: string,
  start: string,
  end: string,
  metrics: readonly GbpMetricName[] = GBP_METRICS,
): Promise<GbpDailyRow[]> {
  if (!LOCATION_NAME_PATTERN.test(locationName)) throw new GbpApiError("other", 0, "Invalid location name.");
  const startDate = parseIsoDate(start);
  const endDate = parseIsoDate(end);
  if (!startDate || !endDate) throw new GbpApiError("other", 0, "Invalid date.");

  const params = [...new Set(metrics)].map((metric) => `dailyMetrics=${metric}`);
  params.push(
    `dailyRange.start_date.year=${startDate.year}`,
    `dailyRange.start_date.month=${startDate.month}`,
    `dailyRange.start_date.day=${startDate.day}`,
    `dailyRange.end_date.year=${endDate.year}`,
    `dailyRange.end_date.month=${endDate.month}`,
    `dailyRange.end_date.day=${endDate.day}`,
  );
  const url = `${PERFORMANCE_BASE}${locationName}:fetchMultiDailyMetricsTimeSeries?${params.join("&")}`;

  const data = readObject(await getOk(http, url, token));
  const sums = new Map<string, GbpDailyRow>();
  for (const multi of asArray(data?.multiDailyMetricTimeSeries)) {
    for (const series of asArray(readObject(multi)?.dailyMetricTimeSeries)) {
      const seriesObj = readObject(series);
      const metric = seriesObj?.dailyMetric;
      if (typeof metric !== "string" || !(GBP_METRICS as readonly string[]).includes(metric)) continue;
      const datedValues = asArray(readObject(seriesObj?.timeSeries)?.datedValues);
      for (const datedValue of datedValues) {
        const dated = readObject(datedValue);
        const date = readApiDate(dated?.date);
        if (!date) continue;
        const value = readValue(dated?.value);
        if (value === null) continue;
        const key = `${date}|${metric}`;
        const existing = sums.get(key);
        if (existing) existing.value += value;
        else sums.set(key, { date, metric: metric as GbpMetricName, value });
      }
    }
  }

  return [...sums.values()].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.metric !== b.metric) return a.metric < b.metric ? -1 : 1;
    return 0;
  });
}
