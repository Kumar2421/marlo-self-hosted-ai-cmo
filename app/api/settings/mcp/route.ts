import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { createServiceClient } from "@/utils/supabase/serviceClient";
import { FEATURES } from "@/lib/features";
import { memoryRateLimiter } from "@/lib/domain/net/rateLimit";
import { createSupabaseGrantStore } from "@/lib/domain/mcp/grantStoreSupabase";
import { resolveSiteOrigin } from "@/lib/domain/mcp/siteOrigin";
import {
  handleDisconnect,
  handleList,
  handleSetLevel,
  type ConnectionPorts,
} from "@/lib/domain/mcp/connectionRoutes";

const settingsLimiter = memoryRateLimiter();

type SessionClient = Awaited<ReturnType<typeof createClient>>;

function buildPorts(supabase: SessionClient): ConnectionPorts {
  const store = createSupabaseGrantStore(createServiceClient());
  return {
    list: (userId) => store.listConnections(userId),
    setLevel: (userId, clientId, level) => store.setLevel(userId, clientId, level),
    revoke: (userId, clientId) => store.revokeConnection(userId, clientId),
    // Uses the owner's own session: Supabase only revokes consent for the signed-in user.
    async revokeAtProvider(clientId) {
      try {
        const { error } = await supabase.auth.oauth.revokeGrant({ clientId });
        return !error;
      } catch {
        return false;
      }
    },
    serverUrl() {
      try {
        return `${resolveSiteOrigin()}/api/mcp`;
      } catch {
        return null;
      }
    },
  };
}

/** Hosted only, signed-in owner only, JSON bodies only for writes (blocks cross-site form posts), 30 requests a minute. */
async function gate(request: NextRequest, requireJson: boolean) {
  if (!FEATURES.PLATFORM_MODE) return { response: NextResponse.json({ error: "Not found." }, { status: 404 }) };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { response: NextResponse.json({ error: "Sign in first." }, { status: 401 }) };

  if (requireJson && !(request.headers.get("content-type") ?? "").toLowerCase().includes("application/json")) {
    return { response: NextResponse.json({ error: "Unsupported content type." }, { status: 415 }) };
  }

  const limit = await settingsLimiter.hit(`mcp-settings:${user.id}`, 60, 30);
  if (!limit.allowed) {
    return { response: NextResponse.json({ error: "Too many requests. Try again in a minute." }, { status: 429 }) };
  }
  return { supabase, userId: user.id };
}

export async function GET(request: NextRequest) {
  const session = await gate(request, false);
  if ("response" in session) return session.response;
  try {
    const result = await handleList(session.userId, buildPorts(session.supabase));
    return NextResponse.json(result.body, { status: result.status });
  } catch {
    return NextResponse.json({ error: "Could not load connections. Try again." }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const session = await gate(request, true);
  if ("response" in session) return session.response;
  const body = await request.json().catch(() => null);
  const result = await handleSetLevel(session.userId, body, buildPorts(session.supabase));
  return NextResponse.json(result.body, { status: result.status });
}

export async function DELETE(request: NextRequest) {
  const session = await gate(request, true);
  if ("response" in session) return session.response;
  const body = await request.json().catch(() => null);
  const result = await handleDisconnect(session.userId, body, buildPorts(session.supabase));
  return NextResponse.json(result.body, { status: result.status });
}
