import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { createServiceClient } from "@/utils/supabase/serviceClient";
import { FEATURES } from "@/lib/features";
import { memoryRateLimiter } from "@/lib/domain/net/rateLimit";
import { createSupabaseGrantStore } from "@/lib/domain/mcp/grantStoreSupabase";

const consentLimiter = memoryRateLimiter();

const EXPIRED = "This sign-in request expired. Start again from your assistant.";

export async function POST(request: NextRequest) {
  if (!FEATURES.PLATFORM_MODE) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const body = await request.json().catch(() => null);
  const authorizationId = body?.authorizationId;
  const decision = body?.decision;
  if (typeof authorizationId !== "string" || authorizationId.length < 1 || authorizationId.length > 200) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (decision !== "approve" && decision !== "deny") {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const limit = await consentLimiter.hit(`mcp-consent:${user.id}`, 60, 20);
  if (!limit.allowed) return NextResponse.json({ error: "Too many requests. Try again in a minute." }, { status: 429 });

  // Fetching the details on the user's own session proves the authorization belongs to this user.
  const { data: details, error: detailsError } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (detailsError || !details || !("client" in details) || details.user.id !== user.id) {
    return NextResponse.json({ error: EXPIRED }, { status: 400 });
  }

  if (decision === "deny") {
    const { data, error } = await supabase.auth.oauth.denyAuthorization(authorizationId);
    if (error || !data) return NextResponse.json({ error: EXPIRED }, { status: 400 });
    return NextResponse.json({ redirectUrl: data.redirect_url });
  }

  try {
    await createSupabaseGrantStore(createServiceClient()).upsertGrant({
      userId: user.id,
      clientId: details.client.id,
      clientName: details.client.name || null,
    });
  } catch (err) {
    console.error("[oauth/consent] saving the connection failed:", err instanceof Error ? err.message : "unknown error");
    return NextResponse.json({ error: "Could not save this connection. Try again." }, { status: 500 });
  }

  const { data, error } = await supabase.auth.oauth.approveAuthorization(authorizationId);
  if (error || !data) return NextResponse.json({ error: EXPIRED }, { status: 400 });
  return NextResponse.json({ redirectUrl: data.redirect_url });
}
