import assert from "node:assert/strict";
import test from "node:test";
import { syncGbp, FIRST_SYNC_DAYS, REFRESH_SYNC_DAYS, SYNC_COOLDOWN_MS, type GbpSyncPorts, type TokenResult } from "../lib/domain/business/gbpSync.ts";
import type { GbpConnectionRow } from "../lib/domain/business/gbpConnectionStoreSupabase.ts";
import type { GbpDailyRow, GbpHttp } from "../lib/domain/business/gbpTypes.ts";

const NOW = new Date("2026-12-17T10:00:00Z");

function conn(over: Partial<GbpConnectionRow> = {}): GbpConnectionRow {
  return {
    id: "c1",
    accountEmail: "owner@example.com",
    locationName: "locations/123",
    locationTitle: "Shop",
    status: "connected",
    apiState: "unknown",
    lastError: null,
    lastSyncedAt: null,
    lastSyncAttemptAt: null,
    ...over,
  };
}

type Calls = { urls: string[]; saved: { loc: string; rows: GbpDailyRow[] }[]; results: unknown[]; reconnect: string[] };

function ports(opts: { conn: GbpConnectionRow | null; token?: TokenResult; http?: GbpHttp }): { p: GbpSyncPorts; calls: Calls } {
  const calls: Calls = { urls: [], saved: [], results: [], reconnect: [] };
  const okBody = {
    multiDailyMetricTimeSeries: [
      { dailyMetricTimeSeries: [{ dailyMetric: "CALL_CLICKS", timeSeries: { datedValues: [{ date: { year: 2026, month: 12, day: 10 }, value: "4" }] } }] },
    ],
  };
  const p: GbpSyncPorts = {
    getConnection: async () => opts.conn,
    getAccessToken: async () => opts.token ?? { ok: true, token: "tok" },
    http:
      opts.http ??
      (async (url) => {
        calls.urls.push(url);
        return { status: 200, body: okBody };
      }),
    saveRows: async (loc, rows) => {
      calls.saved.push({ loc, rows });
    },
    recordResult: async (r) => {
      calls.results.push(r);
    },
    markNeedsReconnect: async (m) => {
      calls.reconnect.push(m);
    },
    now: () => NOW,
  };
  return { p, calls };
}

const http = (status: number, body: unknown): GbpHttp => async () => ({ status, body });

test("not connected: refuses and calls nothing", async () => {
  const { p, calls } = ports({ conn: null });
  const r = await syncGbp(p);
  assert.equal(r.ok, false);
  assert.equal(calls.urls.length, 0);
  assert.equal(calls.results.length, 0);
});

test("needs reconnect: refuses with the saved message", async () => {
  const { p, calls } = ports({ conn: conn({ status: "needs_reconnect", lastError: "Reconnect please" }) });
  const r = await syncGbp(p);
  assert.equal(r.ok, false);
  assert.equal(r.message, "Reconnect please");
  assert.equal(calls.urls.length, 0);
});

test("no location chosen: refuses", async () => {
  const { p, calls } = ports({ conn: conn({ locationName: null }) });
  const r = await syncGbp(p);
  assert.equal(r.ok, false);
  assert.match(r.message ?? "", /location/i);
  assert.equal(calls.urls.length, 0);
});

test("cooldown: a second attempt inside the window is refused without touching Google", async () => {
  const recent = new Date(NOW.getTime() - (SYNC_COOLDOWN_MS - 1000)).toISOString();
  const { p, calls } = ports({ conn: conn({ lastSyncAttemptAt: recent, apiState: "quota_zero" }) });
  const r = await syncGbp(p);
  assert.equal(r.ok, false);
  assert.equal(r.apiState, "quota_zero");
  assert.equal(calls.urls.length, 0);
});

test("after the cooldown a sync goes through", async () => {
  const old = new Date(NOW.getTime() - (SYNC_COOLDOWN_MS + 1000)).toISOString();
  const { p, calls } = ports({ conn: conn({ lastSyncAttemptAt: old }) });
  const r = await syncGbp(p);
  assert.equal(r.ok, true);
  assert.equal(calls.urls.length, 1);
});

test("first sync reads about 93 days ending yesterday", async () => {
  const { p, calls } = ports({ conn: conn() });
  await syncGbp(p);
  const url = calls.urls[0];
  assert.ok(url.includes("dailyRange.end_date.year=2026&dailyRange.end_date.month=12&dailyRange.end_date.day=16"), url);
  const start = new Date(NOW.getTime() - FIRST_SYNC_DAYS * 86_400_000);
  assert.ok(url.includes(`dailyRange.start_date.year=${start.getUTCFullYear()}&dailyRange.start_date.month=${start.getUTCMonth() + 1}&dailyRange.start_date.day=${start.getUTCDate()}`), url);
});

test("later syncs re-read only the last 14 days", async () => {
  const { p, calls } = ports({ conn: conn({ lastSyncedAt: "2026-12-10T00:00:00Z" }) });
  await syncGbp(p);
  const start = new Date(NOW.getTime() - REFRESH_SYNC_DAYS * 86_400_000);
  assert.ok(calls.urls[0].includes(`dailyRange.start_date.month=${start.getUTCMonth() + 1}&dailyRange.start_date.day=${start.getUTCDate()}`));
});

test("success saves rows, records ok with a sync time", async () => {
  const { p, calls } = ports({ conn: conn() });
  const r = await syncGbp(p);
  assert.deepEqual(r, { ok: true, apiState: "ok", rows: 1, message: null });
  assert.equal(calls.saved.length, 1);
  assert.equal(calls.saved[0].loc, "locations/123");
  assert.deepEqual(calls.results[0], { apiState: "ok", lastError: null, syncedAt: NOW.toISOString() });
});

test("quota error (limit 0): records quota_zero, saves nothing, never marks reconnect", async () => {
  const { p, calls } = ports({ conn: conn(), http: http(429, { error: { status: "RESOURCE_EXHAUSTED" } }) });
  const r = await syncGbp(p);
  assert.equal(r.ok, false);
  assert.equal(r.apiState, "quota_zero");
  assert.equal(calls.saved.length, 0);
  assert.equal(calls.reconnect.length, 0);
  assert.equal((calls.results[0] as { apiState: string; syncedAt: unknown }).apiState, "quota_zero");
  assert.equal((calls.results[0] as { syncedAt: unknown }).syncedAt, null);
});

test("auth error from Google marks the connection as needing reconnect", async () => {
  const { p, calls } = ports({ conn: conn(), http: http(403, { error: { status: "PERMISSION_DENIED" } }) });
  const r = await syncGbp(p);
  assert.equal(r.ok, false);
  assert.equal(calls.reconnect.length, 1);
  assert.equal(calls.saved.length, 0);
});

test("other Google error is recorded as error, not reconnect", async () => {
  const { p, calls } = ports({ conn: conn(), http: http(500, null) });
  const r = await syncGbp(p);
  assert.equal(r.apiState, "error");
  assert.equal(calls.reconnect.length, 0);
  assert.equal((calls.results[0] as { apiState: string }).apiState, "error");
});

test("token problem that needs reconnect marks it and does not call Google", async () => {
  const { p, calls } = ports({ conn: conn(), token: { ok: false, reconnect: true, message: "Reconnect Google Business Profile." } });
  const r = await syncGbp(p);
  assert.equal(r.ok, false);
  assert.deepEqual(calls.reconnect, ["Reconnect Google Business Profile."]);
  assert.equal(calls.urls.length, 0);
});

test("transient token problem records an error but keeps the connection usable", async () => {
  const { p, calls } = ports({ conn: conn(), token: { ok: false, reconnect: false, message: "Try again in a moment." } });
  const r = await syncGbp(p);
  assert.equal(r.ok, false);
  assert.equal(calls.reconnect.length, 0);
  assert.equal((calls.results[0] as { apiState: string }).apiState, "error");
});

test("a failure message never contains tokens or response bodies", async () => {
  const { p } = ports({ conn: conn(), token: { ok: true, token: "SECRET-TOKEN" }, http: http(500, { error: { message: "SECRET-BODY" } }) });
  const r = await syncGbp(p);
  assert.ok(!(r.message ?? "").includes("SECRET"));
});
