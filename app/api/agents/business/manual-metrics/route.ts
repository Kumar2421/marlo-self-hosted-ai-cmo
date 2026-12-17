import { NextResponse } from "next/server";
import { getAuthenticatedProjectContext } from "@/lib/domain/shared/project-context";
import { validateManualPeriod } from "@/lib/domain/business/manualPeriod";
import { isAtPeriodCap, MAX_PERIODS_PER_PROJECT, saveManualPeriod } from "@/lib/domain/business/manualStoreSupabase";

/** Save one period of Google Business Profile totals the owner typed in. Hosted Marlo only for now. */
export async function POST(req: Request) {
  try {
    const result = await getAuthenticatedProjectContext();
    if ("response" in result) return result.response;
    const { context } = result;

    if (!context.userId || !context.supabase) {
      return NextResponse.json({ error: "Entering numbers by hand needs hosted Marlo for now." }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Send the numbers as JSON." }, { status: 400 });
    }

    const checked = validateManualPeriod(body);
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });

    const { periodStart, periodEnd } = checked.value;
    if (await isAtPeriodCap(context.supabase, context.userId, context.projectId, periodStart, periodEnd)) {
      return NextResponse.json({ error: `You can keep up to ${MAX_PERIODS_PER_PROJECT} periods. Update an existing one instead.` }, { status: 409 });
    }

    await saveManualPeriod(context.supabase, context.userId, context.projectId, checked.value);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
