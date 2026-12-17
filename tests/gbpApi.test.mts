import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyGbpError,
  fetchDailyMetrics,
  listAccounts,
  listLocations,
} from "../lib/domain/business/gbpApi.ts";
import { GBP_METRICS, GbpApiError } from "../lib/domain/business/gbpTypes.ts";
import type { GbpHttp } from "../lib/domain/business/gbpTypes.ts";

type Reply = { status: number; body: unknown };

/** Fake transport: records every URL requested and answers from a queue. */
function fakeHttp(replies: Reply[]) {
  const calls: string[] = [];
  const http: GbpHttp = async (url) => {
    calls.push(url);
    const next = replies.shift();
    if (!next) throw new Error(`unexpected request: ${url}`);
    return next;
  };
  return { http, calls };
}

const ok = (body: unknown): Reply => ({ status: 200, body });

function assertGbpError(error: unknown, kind: string, message?: string): boolean {
  assert.ok(error instanceof GbpApiError, "expected a GbpApiError");
  assert.equal(error.kind, kind);
  if (message !== undefined) assert.equal(error.message, message);
  return true;
}

const QUOTA = "Google has not approved this project for the Business Profile API yet, the API is not enabled, or the request limit was reached.";
const AUTH = "Google no longer accepts the saved permission. Reconnect Google Business Profile.";
const NOT_FOUND = "Google could not find that business location.";

test("classifyGbpError maps 429 to quota", () => {
  const error = classifyGbpError(429, null);
  assert.equal(error.kind, "quota");
  assert.equal(error.status, 429);
  assert.equal(error.message, QUOTA);
});

test("classifyGbpError treats RESOURCE_EXHAUSTED in the body as quota even with a 200-class status", () => {
  const error = classifyGbpError(200, { error: { code: 429, message: "x", status: "RESOURCE_EXHAUSTED" } });
  assert.equal(error.kind, "quota");
  assert.equal(error.message, QUOTA);
});

test("classifyGbpError maps 401 and 403 to auth", () => {
  assert.equal(classifyGbpError(401, null).kind, "auth");
  assert.equal(classifyGbpError(401, null).message, AUTH);
  assert.equal(classifyGbpError(403, { error: { status: "PERMISSION_DENIED" } }).kind, "auth");
});

test("classifyGbpError maps 404 to not_found", () => {
  const error = classifyGbpError(404, null);
  assert.equal(error.kind, "not_found");
  assert.equal(error.message, NOT_FOUND);
});

test("classifyGbpError maps 500 and a null body to other with a status-only message", () => {
  const error = classifyGbpError(500, null);
  assert.equal(error.kind, "other");
  assert.equal(error.status, 500);
  assert.equal(error.message, "Google answered with an error (500).");
  assert.ok(error instanceof GbpApiError);
});

test("classifyGbpError never puts the raw body into the message", () => {
  const secretBody = { error: { code: 500, message: "secret-token-xyz https://evil.example/leak", status: "INTERNAL" } };
  const messages = [classifyGbpError(500, secretBody), classifyGbpError(401, secretBody), classifyGbpError(404, secretBody)]
    .map((error) => error.message);
  for (const message of messages) {
    assert.equal(message.includes("secret-token"), false);
    assert.equal(message.includes("https://"), false);
  }
  assert.equal(classifyGbpError(500, "plain text body").message.includes("plain text"), false);
});

test("listAccounts reads a single page and requests pageSize=20", async () => {
  const { http, calls } = fakeHttp([ok({ accounts: [{ name: "accounts/1", accountName: "Jo", type: "PERSONAL" }] })]);
  const accounts = await listAccounts(http, "tok");
  assert.deepEqual(accounts, [{ name: "accounts/1", accountName: "Jo" }]);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].startsWith("https://mybusinessaccountmanagement.googleapis.com/v1/accounts"));
  assert.ok(calls[0].includes("pageSize=20"));
});

test("listAccounts follows nextPageToken across two pages", async () => {
  const { http, calls } = fakeHttp([
    ok({ accounts: [{ name: "accounts/1", accountName: "A" }], nextPageToken: "tok+2" }),
    ok({ accounts: [{ name: "accounts/2", accountName: "B" }] }),
  ]);
  const accounts = await listAccounts(http, "tok");
  assert.equal(accounts.length, 2);
  assert.equal(calls.length, 2);
  assert.ok(calls[1].includes(`pageToken=${encodeURIComponent("tok+2")}`));
});

test("listAccounts stops after 5 pages", async () => {
  const replies = Array.from({ length: 6 }, (_, i) => ok({ accounts: [{ name: `accounts/${i}` }], nextPageToken: "next" }));
  const { http, calls } = fakeHttp(replies);
  const accounts = await listAccounts(http, "tok");
  assert.equal(calls.length, 5);
  assert.equal(accounts.length, 5);
});

test("listAccounts skips entries without a string name and falls back to name for accountName", async () => {
  const { http } = fakeHttp([
    ok({ accounts: [{ accountName: "no name" }, null, "text", { name: 42 }, { name: "accounts/9" }] }),
  ]);
  assert.deepEqual(await listAccounts(http, "tok"), [{ name: "accounts/9", accountName: "accounts/9" }]);
});

test("listAccounts throws the classified error for a non-2xx status", async () => {
  const { http } = fakeHttp([{ status: 403, body: { error: { message: "nope" } } }]);
  await assert.rejects(listAccounts(http, "tok"), (error) => assertGbpError(error, "auth", AUTH));
});

test("listLocations requests readMask=name,title for the encoded account", async () => {
  const { http, calls } = fakeHttp([ok({ locations: [{ name: "locations/456", title: "Shop" }] })]);
  const locations = await listLocations(http, "tok", "accounts/123");
  assert.deepEqual(locations, [{ name: "locations/456", title: "Shop" }]);
  assert.ok(calls[0].startsWith("https://mybusinessbusinessinformation.googleapis.com/v1/accounts/123/locations?"));
  assert.ok(calls[0].includes("readMask=name,title"));
  assert.ok(calls[0].includes("pageSize=100"));
});

test("listLocations follows pagination and falls back to name for title", async () => {
  const { http, calls } = fakeHttp([
    ok({ locations: [{ name: "locations/1", title: "One" }], nextPageToken: "p2" }),
    ok({ locations: [{ name: "locations/2" }, { title: "no name" }] }),
  ]);
  const locations = await listLocations(http, "tok", "accounts/123");
  assert.deepEqual(locations, [
    { name: "locations/1", title: "One" },
    { name: "locations/2", title: "locations/2" },
  ]);
  assert.equal(calls.length, 2);
  assert.ok(calls[1].includes("pageToken=p2"));
});

test("listLocations rejects an invalid account name without a request", async () => {
  for (const bad of ["accounts/../x", "locations/1", "accounts/1?x=1", "accounts/"]) {
    const { http, calls } = fakeHttp([]);
    await assert.rejects(listLocations(http, "tok", bad), (error) => assertGbpError(error, "other", "Invalid account name."));
    assert.equal(calls.length, 0);
  }
});

test("listLocations returns an empty list when there are no locations", async () => {
  const { http } = fakeHttp([ok({})]);
  assert.deepEqual(await listLocations(http, "tok", "accounts/123"), []);
});

const LOCATION = "locations/456";

test("fetchDailyMetrics requests each default metric once and the six date parameters without leading zeros", async () => {
  const { http, calls } = fakeHttp([ok({})]);
  await fetchDailyMetrics(http, "tok", LOCATION, "2026-11-03", "2026-12-01");
  const url = new URL(calls[0]);
  assert.equal(url.origin + url.pathname, "https://businessprofileperformance.googleapis.com/v1/locations/456:fetchMultiDailyMetricsTimeSeries");
  assert.deepEqual(url.searchParams.getAll("dailyMetrics"), [...GBP_METRICS]);
  assert.equal(url.searchParams.get("dailyRange.start_date.year"), "2026");
  assert.equal(url.searchParams.get("dailyRange.start_date.month"), "11");
  assert.equal(url.searchParams.get("dailyRange.start_date.day"), "3");
  assert.equal(url.searchParams.get("dailyRange.end_date.year"), "2026");
  assert.equal(url.searchParams.get("dailyRange.end_date.month"), "12");
  assert.equal(url.searchParams.get("dailyRange.end_date.day"), "1");
});

test("fetchDailyMetrics parses string and number values", async () => {
  const { http } = fakeHttp([
    ok({
      multiDailyMetricTimeSeries: [
        {
          dailyMetricTimeSeries: [
            {
              dailyMetric: "CALL_CLICKS",
              timeSeries: { datedValues: [{ date: { year: 2026, month: 11, day: 3 }, value: "5" }] },
            },
            {
              dailyMetric: "WEBSITE_CLICKS",
              timeSeries: { datedValues: [{ date: { year: 2026, month: 11, day: 3 }, value: 2 }] },
            },
          ],
        },
      ],
    }),
  ]);
  const rows = await fetchDailyMetrics(http, "tok", LOCATION, "2026-11-03", "2026-11-03", ["CALL_CLICKS", "WEBSITE_CLICKS"]);
  assert.deepEqual(rows, [
    { date: "2026-11-03", metric: "CALL_CLICKS", value: 5 },
    { date: "2026-11-03", metric: "WEBSITE_CLICKS", value: 2 },
  ]);
});

test("fetchDailyMetrics counts a dated value with no value as 0 and zero-pads dates", async () => {
  const { http } = fakeHttp([
    ok({
      multiDailyMetricTimeSeries: [
        {
          dailyMetricTimeSeries: [
            {
              dailyMetric: "CALL_CLICKS",
              timeSeries: { datedValues: [{ date: { year: 2026, month: 1, day: 5 } }] },
            },
          ],
        },
      ],
    }),
  ]);
  const rows = await fetchDailyMetrics(http, "tok", LOCATION, "2026-01-05", "2026-01-05");
  assert.deepEqual(rows, [{ date: "2026-01-05", metric: "CALL_CLICKS", value: 0 }]);
});

test("fetchDailyMetrics sums duplicate date and metric entries", async () => {
  const series = (value: unknown) => ({
    dailyMetric: "CALL_CLICKS",
    timeSeries: { datedValues: [{ date: { year: 2026, month: 11, day: 3 }, value }] },
  });
  const { http } = fakeHttp([
    ok({ multiDailyMetricTimeSeries: [{ dailyMetricTimeSeries: [series("5"), series(3)] }] }),
  ]);
  const rows = await fetchDailyMetrics(http, "tok", LOCATION, "2026-11-03", "2026-11-03", ["CALL_CLICKS"]);
  assert.deepEqual(rows, [{ date: "2026-11-03", metric: "CALL_CLICKS", value: 8 }]);
});

test("fetchDailyMetrics ignores unknown metrics, invalid dates, negative and non-numeric values", async () => {
  const { http } = fakeHttp([
    ok({
      multiDailyMetricTimeSeries: [
        {
          dailyMetricTimeSeries: [
            { dailyMetric: "MADE_UP", timeSeries: { datedValues: [{ date: { year: 2026, month: 11, day: 3 }, value: "9" }] } },
            {
              dailyMetric: "CALL_CLICKS",
              timeSeries: {
                datedValues: [
                  { date: { year: 2026, month: 2, day: 30 }, value: "4" },
                  { date: { year: 2026, month: 11, day: 4 }, value: "-1" },
                  { date: { year: 2026, month: 11, day: 5 }, value: "abc" },
                  { date: { year: 2026, month: 11, day: 6 }, value: "7" },
                ],
              },
            },
          ],
        },
      ],
    }),
  ]);
  const rows = await fetchDailyMetrics(http, "tok", LOCATION, "2026-11-01", "2026-11-30", ["CALL_CLICKS"]);
  assert.deepEqual(rows, [{ date: "2026-11-06", metric: "CALL_CLICKS", value: 7 }]);
});

test("fetchDailyMetrics returns rows sorted by date then metric", async () => {
  const entry = (metric: string, day: number, value: string) => ({
    dailyMetric: metric,
    timeSeries: { datedValues: [{ date: { year: 2026, month: 11, day }, value }] },
  });
  const { http } = fakeHttp([
    ok({
      multiDailyMetricTimeSeries: [
        {
          dailyMetricTimeSeries: [entry("WEBSITE_CLICKS", 4, "1"), entry("CALL_CLICKS", 4, "2")],
        },
        { dailyMetricTimeSeries: [entry("CALL_CLICKS", 3, "3")] },
      ],
    }),
  ]);
  const rows = await fetchDailyMetrics(http, "tok", LOCATION, "2026-11-01", "2026-11-30", ["CALL_CLICKS", "WEBSITE_CLICKS"]);
  assert.deepEqual(
    rows.map((row) => `${row.date} ${row.metric} ${row.value}`),
    ["2026-11-03 CALL_CLICKS 3", "2026-11-04 CALL_CLICKS 2", "2026-11-04 WEBSITE_CLICKS 1"],
  );
});

test("fetchDailyMetrics rejects an invalid location name without a request", async () => {
  for (const bad of ["locations/abc", "accounts/456", "locations/456/extra"]) {
    const { http, calls } = fakeHttp([]);
    await assert.rejects(
      fetchDailyMetrics(http, "tok", bad, "2026-11-01", "2026-11-02"),
      (error) => assertGbpError(error, "other", "Invalid location name."),
    );
    assert.equal(calls.length, 0);
  }
});

test("fetchDailyMetrics rejects a malformed date without a request", async () => {
  const { http, calls } = fakeHttp([]);
  await assert.rejects(
    fetchDailyMetrics(http, "tok", LOCATION, "2026-1-01", "2026-11-02"),
    (error) => assertGbpError(error, "other", "Invalid date."),
  );
  assert.equal(calls.length, 0);
});

test("fetchDailyMetrics throws kind quota on HTTP 429", async () => {
  const { http } = fakeHttp([{ status: 429, body: { error: { code: 429, status: "RESOURCE_EXHAUSTED" } } }]);
  await assert.rejects(
    fetchDailyMetrics(http, "tok", LOCATION, "2026-11-01", "2026-11-02"),
    (error) => assertGbpError(error, "quota", QUOTA),
  );
});

test("403 because the API is disabled for the project is a quota-style wait, not a reconnect", () => {
  const e = classifyGbpError(403, { error: { status: "PERMISSION_DENIED", details: [{ reason: "SERVICE_DISABLED" }] } });
  assert.equal(e.kind, "quota");
  assert.ok(!e.message.includes("SERVICE_DISABLED"));
});

test("a plain 403 is still an auth problem", () => {
  assert.equal(classifyGbpError(403, { error: { status: "PERMISSION_DENIED", message: "The caller does not have permission" } }).kind, "auth");
});
