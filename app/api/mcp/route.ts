import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { FEATURES } from "@/lib/features";
import { authenticateMcp, originAllowed, type McpAuthOutcome } from "@/lib/domain/mcp/authenticate";
import { createTokenVerifier } from "@/lib/domain/mcp/tokenVerifier";
import { createSupabaseGrantStore } from "@/lib/domain/mcp/grantStoreSupabase";
import { createUserTokenClient } from "@/lib/domain/mcp/userClient";
import { createMcpServer } from "@/lib/domain/mcp/server";
import { resolveSiteOrigin } from "@/lib/domain/mcp/siteOrigin";
import { getFindingRecommendations } from "@/lib/domain/recommendations/recommendationService";
import { createSupabaseGateway } from "@/lib/domain/assistant/gateway/supabaseGateway";
import { gatewayChatPorts } from "@/lib/domain/assistant/gateway/gatewayPorts";
import { publicRateLimiter } from "@/lib/domain/net/publicRuntime";
import { createServiceClient } from "@/utils/supabase/serviceClient";

// Tool calls read the database and may run a few queries; keep the default timeout from cutting them off.
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const limiter = publicRateLimiter("open");
const IP_LIMIT = { windowSec: 60, max: 120 };
const USER_LIMIT = { windowSec: 60, max: 60 };

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

function authFailure(outcome: Extract<McpAuthOutcome, { ok: false }>): Response {
  return json({ error: outcome.error }, outcome.status, outcome.challenge ? { "WWW-Authenticate": outcome.challenge } : {});
}

function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
}

async function handle(req: Request): Promise<Response> {
  if (!FEATURES.PLATFORM_MODE) return json({ error: "Not found." }, 404);

  const origin = resolveSiteOrigin();
  if (!originAllowed(req.headers.get("origin"), [origin])) return json({ error: "Origin not allowed." }, 403);

  // Per client IP before auth, so a flood of bad tokens cannot reach the token check unbounded.
  const ipHit = await limiter.hit(`mcp-ip:${clientIp(req)}`, IP_LIMIT.windowSec, IP_LIMIT.max);
  if (!ipHit.allowed) return json({ error: "Too many requests." }, 429, { "Retry-After": String(ipHit.retryAfterSec) });

  const authorization = req.headers.get("authorization");
  const grants = createSupabaseGrantStore(createServiceClient());
  const outcome = await authenticateMcp(
    authorization,
    { verifyToken: createTokenVerifier(), getGrant: (userId, clientId) => grants.getGrant(userId, clientId) },
    { resourceMetadataUrl: `${origin}/.well-known/oauth-protected-resource` },
  );
  if (!outcome.ok) return authFailure(outcome);
  const { principal } = outcome;

  const userHit = await limiter.hit(`mcp-user:${principal.userId}`, USER_LIMIT.windowSec, USER_LIMIT.max);
  if (!userHit.allowed) return json({ error: "Too many requests." }, 429, { "Retry-After": String(userHit.retryAfterSec) });

  // Authorization was checked above, so this token is the verified bearer token.
  const token = /^Bearer\s+(\S+)/i.exec(authorization ?? "")?.[1] ?? "";
  const userDb = createUserTokenClient(token);
  const ports = {
    listProjects: async (userId: string) => {
      const { data, error } = await userDb.from("projects").select("id, name, url").eq("owner_id", userId).limit(100);
      if (error) throw new Error("projects query failed");
      return (data ?? []) as Array<{ id: string; name: string; url: string }>;
    },
    ownsProject: async (userId: string, projectId: string) => {
      const { data, error } = await userDb.from("projects").select("id").eq("id", projectId).eq("owner_id", userId).maybeSingle();
      if (error) throw new Error("projects query failed");
      return Boolean(data);
    },
    chatPortsFor: (userId: string, projectId: string) =>
      gatewayChatPorts(createSupabaseGateway(userDb), { userId, projectId }, { recommendationsFor: getFindingRecommendations }),
  };

  // Stateless: a fresh server and transport per request, answered as plain JSON (no SSE, no session ids).
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await createMcpServer(principal, ports).connect(transport);
  const response = await transport.handleRequest(req);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function POST(req: Request) {
  return handle(req);
}

export async function GET(req: Request) {
  return handle(req);
}

export async function DELETE(req: Request) {
  return handle(req);
}
