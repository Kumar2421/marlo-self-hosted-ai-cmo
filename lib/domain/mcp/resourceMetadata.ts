/**
 * OAuth protected-resource metadata (RFC 9728) for the MCP server. Pure: the caller passes the origin
 * and the Supabase project URL, so this module reads no environment.
 */
export type ProtectedResourceMetadata = {
  resource: string;
  authorization_servers: string[];
  bearer_methods_supported: string[];
  resource_name: string;
};

/** The issuer Supabase Auth stamps into its access tokens (and serves its OAuth metadata under). */
export function supabaseAuthIssuer(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/auth/v1`;
}

export function buildResourceMetadata(origin: string, supabaseUrl: string): ProtectedResourceMetadata {
  return {
    resource: `${origin.replace(/\/+$/, "")}/api/mcp`,
    authorization_servers: [supabaseAuthIssuer(supabaseUrl)],
    bearer_methods_supported: ["header"],
    resource_name: "Marlo",
  };
}

export function resourceMetadataResponse(metadata: ProtectedResourceMetadata): Response {
  return new Response(JSON.stringify(metadata), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" },
  });
}
