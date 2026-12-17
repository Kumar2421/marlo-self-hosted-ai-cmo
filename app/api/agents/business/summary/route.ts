import { NextResponse } from "next/server";
import { getAuthenticatedProjectContext } from "@/lib/domain/shared/project-context";
import { getGbpConnection, listGbpDailyMetrics } from "@/lib/domain/business/gbpConnectionStoreSupabase";
import { buildLiveSummary } from "@/lib/domain/business/liveSummary";
import { listManualPeriods } from "@/lib/domain/business/manualStoreSupabase";
import { buildManualSummary, emptyBusinessSummary } from "@/lib/domain/business/manualSummary";
import { BUSINESS_RANGES, type BusinessRange } from "@/lib/domain/business/types";

function parseRange(value: string | null): BusinessRange {
  const n = Number(value);
  return (BUSINESS_RANGES as readonly number[]).includes(n) ? (n as BusinessRange) : 28;
}

/** Days of stored numbers read: the longest range, the period before it, and a little slack. */
const HISTORY_DAYS = 200;

/**
 * Business tab payload. Live Google numbers win when the connection has any. Otherwise the numbers the owner
 * typed in are shown. With neither, a connected account reports why (waiting for Google approval, collecting,
 * reconnect needed, error) and an unconnected one says "not connected". Every missing number stays null.
 */
export async function GET(req: Request) {
  try {
    const result = await getAuthenticatedProjectContext();
    if ("response" in result) return result.response;
    const { context } = result;

    if (!context.userId || !context.supabase) {
      return NextResponse.json(emptyBusinessSummary("not_connected"));
    }

    const range = parseRange(new URL(req.url).searchParams.get("range"));
    const db = context.supabase;
    const conn = await getGbpConnection(db, context.userId, context.projectId);

    let live = null;
    if (conn && conn.locationName) {
      const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10);
      const rows = await listGbpDailyMetrics(db, context.userId, context.projectId, conn.locationName, since);
      live = buildLiveSummary({
        rows,
        range,
        locationTitle: conn.locationTitle,
        apiState: conn.apiState,
        lastError: conn.lastError,
        needsReconnect: conn.status === "needs_reconnect",
      });
      if (live.state === "ok") return NextResponse.json(live);
    }

    const manual = buildManualSummary(await listManualPeriods(db, context.userId, context.projectId));
    if (manual.state === "ok") return NextResponse.json(manual);

    return NextResponse.json(live ?? manual);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
