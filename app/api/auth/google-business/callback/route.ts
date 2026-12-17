import { NextRequest, NextResponse } from "next/server";
import { CREDENTIALS_PATH } from "@/lib/settingsPaths";
import { FEATURES } from "@/lib/features";
import { createClient } from "@/utils/supabase/server";
import { createServiceClient } from "@/utils/supabase/serviceClient";
import { consumeOAuthState } from "@/lib/domain/integrations/oauthStateSupabase";
import { checkOAuthCallbackOwner, OAUTH_OWNER_MISMATCH_MESSAGE } from "@/lib/domain/integrations/oauthCallbackGuard";
import { exchangeCodeForTokens, getConnectedEmail } from "@/lib/domain/shared/googleAnalyticsOAuth";
import { fetchGrantedScopes } from "@/lib/domain/shared/googleTokenInfo";
import { GBP_CALLBACK_PATH, grantedBusinessScope } from "@/lib/domain/business/gbpOAuth";
import { saveGbpSecrets, upsertGbpConnection } from "@/lib/domain/business/gbpConnectionStoreSupabase";

function landing(req: NextRequest, returnTo: "dashboard" | "settings", params: Record<string, string>) {
  const url = new URL(req.nextUrl.origin + (returnTo === "dashboard" ? "/dashboard" : CREDENTIALS_PATH));
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
  return NextResponse.redirect(url.toString());
}

/** Finishes the Google Business Profile consent: stores the tokens in Vault and the connection row. Hosted only. */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const fallback = req.nextUrl.origin + CREDENTIALS_PATH;
  const fail = (message: string) => NextResponse.redirect(fallback + "?gbp_error=" + encodeURIComponent(message));

  if (!FEATURES.PLATFORM_MODE) return fail("Google Business Profile needs hosted Marlo for now.");
  if (!code || !state) return fail("Invalid Google authorization response.");

  const db = createServiceClient();
  const oauthState = await consumeOAuthState(db, state);
  if (!oauthState) return fail("Google authorization expired or was already used. Please reconnect.");

  // The state is single use. Only the signed-in user it was issued to may store tokens for it.
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!checkOAuthCallbackOwner(user?.id, oauthState.userId).ok) return fail(OAUTH_OWNER_MISMATCH_MESSAGE);

  try {
    const tokens = await exchangeCodeForTokens(code, req.nextUrl.origin + GBP_CALLBACK_PATH);
    if (!tokens.refreshToken) {
      return landing(req, oauthState.returnTo, {
        gbp_error: "No refresh token returned. Remove Marlo's access in your Google Account security page, then connect again.",
      });
    }

    // Google lets people untick permissions. Without the Business Profile one nothing would ever work.
    const granted = await fetchGrantedScopes(tokens.accessToken);
    if (granted !== null && !grantedBusinessScope(granted)) {
      return landing(req, oauthState.returnTo, { gbp_error: "The Business Profile permission was not granted. Connect again and tick the box." });
    }

    const email = await getConnectedEmail(tokens.accessToken);
    const row = await upsertGbpConnection(db, oauthState.userId, oauthState.projectId, email);
    await saveGbpSecrets(db, oauthState.userId, row.id, { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, expiresAt: tokens.expiresAt });
    return landing(req, oauthState.returnTo, { gbp_connected: "1" });
  } catch (err) {
    // Typed Google errors carry fixed text only (no tokens or request bodies).
    return landing(req, oauthState.returnTo, { gbp_error: err instanceof Error ? err.message : "Could not finish the Google connection." });
  }
}
