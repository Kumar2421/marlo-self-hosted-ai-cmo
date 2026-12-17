import { fetchDailyMetrics } from "./gbpApi.ts";
import type { GbpConnectionRow } from "./gbpConnectionStoreSupabase.ts";
import { GbpApiError, type GbpApiState, type GbpDailyRow, type GbpHttp } from "./gbpTypes.ts";

/**
 * Pulls the daily Business Profile numbers for one project and stores them. All I/O comes in through
 * ports, so this is pure orchestration and testable with fakes.
 *
 * Google lags a day or two, and it can correct recent days, so a normal sync re-reads the last 14 days.
 * The first sync (nothing synced yet) reads about three months so the tab has a previous period to compare.
 * A sync attempted again within the cooldown is refused, to protect the request quota.
 */

export const FIRST_SYNC_DAYS = 93;
export const REFRESH_SYNC_DAYS = 14;
export const SYNC_COOLDOWN_MS = 2 * 60 * 1000;

export type TokenResult = { ok: true; token: string } | { ok: false; reconnect: boolean; message: string };

export type GbpSyncPorts = {
  getConnection(): Promise<GbpConnectionRow | null>;
  getAccessToken(): Promise<TokenResult>;
  http: GbpHttp;
  saveRows(locationName: string, rows: GbpDailyRow[]): Promise<void>;
  recordResult(result: { apiState: GbpApiState; lastError: string | null; syncedAt: string | null }): Promise<void>;
  markNeedsReconnect(message: string): Promise<void>;
  now(): Date;
};

export type GbpSyncResult = { ok: boolean; apiState: GbpApiState; rows: number; message: string | null };

function fail(apiState: GbpApiState, message: string): GbpSyncResult {
  return { ok: false, apiState, rows: 0, message };
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function daysBefore(date: Date, days: number): Date {
  return new Date(date.getTime() - days * 86_400_000);
}

export async function syncGbp(ports: GbpSyncPorts): Promise<GbpSyncResult> {
  const conn = await ports.getConnection();
  if (!conn) return fail("unknown", "Google Business Profile is not connected.");
  if (conn.status === "needs_reconnect") return fail("error", conn.lastError ?? "Reconnect Google Business Profile.");
  if (!conn.locationName) return fail("unknown", "Pick a business location first.");

  const now = ports.now();
  if (conn.lastSyncAttemptAt && now.getTime() - Date.parse(conn.lastSyncAttemptAt) < SYNC_COOLDOWN_MS) {
    return fail(conn.apiState, "Synced a moment ago. Try again in a few minutes.");
  }

  const tokenResult = await ports.getAccessToken();
  if (!tokenResult.ok) {
    if (tokenResult.reconnect) await ports.markNeedsReconnect(tokenResult.message);
    else await ports.recordResult({ apiState: "error", lastError: tokenResult.message, syncedAt: null });
    return fail("error", tokenResult.message);
  }

  // Yesterday is the newest day Google reliably has.
  const end = isoDay(daysBefore(now, 1));
  const start = isoDay(daysBefore(now, conn.lastSyncedAt ? REFRESH_SYNC_DAYS : FIRST_SYNC_DAYS));

  let rows: GbpDailyRow[];
  try {
    rows = await fetchDailyMetrics(ports.http, tokenResult.token, conn.locationName, start, end);
  } catch (err) {
    if (err instanceof GbpApiError) {
      if (err.kind === "quota") {
        await ports.recordResult({ apiState: "quota_zero", lastError: err.message, syncedAt: null });
        return fail("quota_zero", err.message);
      }
      if (err.kind === "auth") {
        await ports.markNeedsReconnect(err.message);
        return fail("error", err.message);
      }
      await ports.recordResult({ apiState: "error", lastError: err.message, syncedAt: null });
      return fail("error", err.message);
    }
    const message = "Could not load numbers from Google.";
    await ports.recordResult({ apiState: "error", lastError: message, syncedAt: null });
    return fail("error", message);
  }

  await ports.saveRows(conn.locationName, rows);
  await ports.recordResult({ apiState: "ok", lastError: null, syncedAt: now.toISOString() });
  return { ok: true, apiState: "ok", rows: rows.length, message: null };
}
