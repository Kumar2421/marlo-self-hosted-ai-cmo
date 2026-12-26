import { FEATURES } from "@/lib/features";
import { buildResourceMetadata, resourceMetadataResponse } from "@/lib/domain/mcp/resourceMetadata";
import { resolveSiteOrigin } from "@/lib/domain/mcp/siteOrigin";

export const dynamic = "force-dynamic";

/** RFC 9728 metadata: tells an MCP client which authorization server issues tokens for /api/mcp. */
export async function GET() {
  if (!FEATURES.PLATFORM_MODE) return Response.json({ error: "Not found." }, { status: 404 });
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  return resourceMetadataResponse(buildResourceMetadata(resolveSiteOrigin(), supabaseUrl));
}
