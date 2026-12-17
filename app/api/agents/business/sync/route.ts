import { NextResponse } from "next/server";
import { getAuthenticatedProjectContext } from "@/lib/domain/shared/project-context";
import { makeGbpSyncPorts } from "@/lib/domain/business/gbpRuntime";
import { syncGbp } from "@/lib/domain/business/gbpSync";

/** Pulls the latest Business Profile numbers now. Refused inside a short cooldown to protect Google's request quota. */
export async function POST() {
  try {
    const result = await getAuthenticatedProjectContext();
    if ("response" in result) return result.response;
    const { context } = result;
    if (!context.userId || !context.supabase) {
      return NextResponse.json({ error: "Google Business Profile needs hosted Marlo for now." }, { status: 400 });
    }
    const outcome = await syncGbp(makeGbpSyncPorts(context.supabase, context.userId, context.projectId));
    return NextResponse.json(outcome);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
}
