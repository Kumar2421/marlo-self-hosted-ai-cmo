import { NextResponse } from "next/server";
import { getAuthenticatedProjectContext } from "@/lib/domain/shared/project-context";
import { listAccounts, listLocations, realGbpHttp } from "@/lib/domain/business/gbpApi";
import {
  getGbpConnection,
  markGbpNeedsReconnect,
  recordGbpSyncResult,
  setGbpLocation,
} from "@/lib/domain/business/gbpConnectionStoreSupabase";
import { getGbpAccessToken } from "@/lib/domain/business/gbpRuntime";
import { GbpApiError, type GbpConnectionStatus, type GbpLocation } from "@/lib/domain/business/gbpTypes";

const NOT_CONNECTED: GbpConnectionStatus = {
  state: "not_connected",
  email: null,
  location: null,
  apiState: "unknown",
  lastSyncedAt: null,
  lastError: null,
  locations: [],
};

/** Most accounts looked through when searching for locations. */
const MAX_ACCOUNTS = 5;

/** Connection state for the Settings card. When connected but no business is chosen, it looks the locations up (one is picked automatically). */
export async function GET() {
  try {
    const result = await getAuthenticatedProjectContext();
    if ("response" in result) return result.response;
    const { context } = result;
    if (!context.userId || !context.supabase) return NextResponse.json(NOT_CONNECTED);

    const db = context.supabase;
    const conn = await getGbpConnection(db, context.userId, context.projectId);
    if (!conn) return NextResponse.json(NOT_CONNECTED);

    const base: GbpConnectionStatus = {
      state: "connected",
      email: conn.accountEmail,
      location: conn.locationName ? { name: conn.locationName, title: conn.locationTitle ?? conn.locationName } : null,
      apiState: conn.apiState,
      lastSyncedAt: conn.lastSyncedAt,
      lastError: conn.lastError,
      locations: [],
    };
    if (conn.status === "needs_reconnect") return NextResponse.json({ ...base, state: "needs_reconnect" });
    if (conn.locationName) return NextResponse.json(base);

    // No business chosen yet: ask Google which ones this account manages.
    const token = await getGbpAccessToken(db, context.userId, context.projectId);
    if (!token.ok) {
      if (token.reconnect) await markGbpNeedsReconnect(db, context.userId, context.projectId, token.message);
      return NextResponse.json({ ...base, state: token.reconnect ? "needs_reconnect" : "needs_location", lastError: token.message });
    }

    try {
      const accounts = (await listAccounts(realGbpHttp, token.token)).slice(0, MAX_ACCOUNTS);
      const locations: GbpLocation[] = [];
      for (const account of accounts) locations.push(...(await listLocations(realGbpHttp, token.token, account.name)));

      if (locations.length === 1) {
        await setGbpLocation(db, context.userId, context.projectId, locations[0]);
        await recordGbpSyncResult(db, context.userId, context.projectId, { apiState: "ok", lastError: null, syncedAt: null });
        return NextResponse.json({ ...base, location: locations[0], apiState: "ok", lastError: null });
      }
      return NextResponse.json({ ...base, state: "needs_location", locations });
    } catch (err) {
      if (err instanceof GbpApiError) {
        if (err.kind === "auth") {
          await markGbpNeedsReconnect(db, context.userId, context.projectId, err.message);
          return NextResponse.json({ ...base, state: "needs_reconnect", lastError: err.message });
        }
        const apiState = err.kind === "quota" ? "quota_zero" : "error";
        await recordGbpSyncResult(db, context.userId, context.projectId, { apiState, lastError: err.message, syncedAt: null });
        return NextResponse.json({ ...base, state: "needs_location", apiState, lastError: err.message });
      }
      throw err;
    }
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
}

/** Saves the business the owner picked. */
export async function POST(req: Request) {
  try {
    const result = await getAuthenticatedProjectContext();
    if ("response" in result) return result.response;
    const { context } = result;
    if (!context.userId || !context.supabase) {
      return NextResponse.json({ error: "Google Business Profile needs hosted Marlo for now." }, { status: 400 });
    }

    let body: { locationName?: unknown; locationTitle?: unknown };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json({ error: "Send the location as JSON." }, { status: 400 });
    }
    const name = typeof body.locationName === "string" ? body.locationName : "";
    const title = typeof body.locationTitle === "string" ? body.locationTitle.trim().slice(0, 200) : "";
    if (!/^locations\/[0-9]+$/.test(name)) return NextResponse.json({ error: "That business location is not valid." }, { status: 400 });

    const conn = await getGbpConnection(context.supabase, context.userId, context.projectId);
    if (!conn) return NextResponse.json({ error: "Connect Google Business Profile first." }, { status: 409 });

    await setGbpLocation(context.supabase, context.userId, context.projectId, { name, title: title || name });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
}
