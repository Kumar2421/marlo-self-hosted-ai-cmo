import { NextResponse } from "next/server";
import { getAuthenticatedProjectContext } from "@/lib/domain/shared/project-context";
import { listManualPeriods } from "@/lib/domain/business/manualStoreSupabase";
import { buildManualSummary, emptyBusinessSummary } from "@/lib/domain/business/manualSummary";

/**
 * Business tab payload. For now the only source is numbers the owner entered by hand (hosted Marlo).
 * Without any, the state is "not_connected" and every number is null: the tab says so, it never shows 0.
 * Self-host has no table for this yet, so it also answers "not_connected".
 */
export async function GET() {
  try {
    const result = await getAuthenticatedProjectContext();
    if ("response" in result) return result.response;
    const { context } = result;

    if (!context.userId || !context.supabase) {
      return NextResponse.json(emptyBusinessSummary("not_connected"));
    }

    const rows = await listManualPeriods(context.supabase, context.userId, context.projectId);
    return NextResponse.json(buildManualSummary(rows));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
