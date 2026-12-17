import { NextRequest, NextResponse } from "next/server";
import { CREDENTIALS_PATH } from "@/lib/settingsPaths";
import { FEATURES } from "@/lib/features";
import { createClient } from "@/utils/supabase/server";
import { createServiceClient } from "@/utils/supabase/serviceClient";
import { createOAuthState } from "@/lib/domain/integrations/oauthStateSupabase";
import { buildGbpAuthUrl, GBP_CALLBACK_PATH } from "@/lib/domain/business/gbpOAuth";

/** Starts the Google Business Profile consent. Hosted Marlo only. */
export async function GET(req: NextRequest) {
  const errorRedirect = (message: string) =>
    NextResponse.redirect(req.nextUrl.origin + CREDENTIALS_PATH + "?gbp_error=" + encodeURIComponent(message));

  if (!FEATURES.PLATFORM_MODE) return errorRedirect("Google Business Profile needs hosted Marlo for now.");

  const returnTo = req.nextUrl.searchParams.get("return") === "dashboard" ? "dashboard" : "settings";
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return errorRedirect("Not authenticated");

    const db = createServiceClient();
    const projectId =
      req.nextUrl.searchParams.get("project") ||
      (await db.from("user_settings").select("value").eq("user_id", user.id).eq("key", "active_project_id").maybeSingle()).data?.value;
    if (!projectId) return errorRedirect("Select or create a project before connecting Google.");

    const state = await createOAuthState(db, user.id, { projectId, returnTo });
    return NextResponse.redirect(buildGbpAuthUrl(process.env.GMAIL_CLIENT_ID, req.nextUrl.origin + GBP_CALLBACK_PATH, state));
  } catch (err) {
    return errorRedirect(err instanceof Error ? err.message : "Could not start the Google connection.");
  }
}
