import { FEATURES } from "@/lib/features";
import { buildResourceMetadata, resourceMetadataResponse } from "@/lib/domain/mcp/resourceMetadata";
import { resolveSiteOrigin } from "@/lib/domain/mcp/siteOrigin";

export const dynamic = "force-dynamic";

/** Path-suffixed form (RFC 9728) for the /api/mcp resource. Same document as the root form. */
export async function GET() {
  if (!FEATURES.PLATFORM_MODE) return Response.json({ error: "Not found." }, { status: 404 });
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  return resourceMetadataResponse(buildResourceMetadata(resolveSiteOrigin(), supabaseUrl));
}
