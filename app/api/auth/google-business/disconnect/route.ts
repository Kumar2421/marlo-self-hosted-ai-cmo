import { NextResponse } from "next/server";
import { getAuthenticatedProjectContext } from "@/lib/domain/shared/project-context";
import { deleteGbpConnection } from "@/lib/domain/business/gbpConnectionStoreSupabase";

/** Removes the Google Business Profile connection and the stored daily numbers. Hand-entered numbers are kept. */
export async function POST() {
  try {
    const result = await getAuthenticatedProjectContext();
    if ("response" in result) return result.response;
    const { context } = result;
    if (!context.userId || !context.supabase) {
      return NextResponse.json({ error: "Google Business Profile needs hosted Marlo for now." }, { status: 400 });
    }
    await deleteGbpConnection(context.supabase, context.userId, context.projectId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
}
