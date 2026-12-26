import { createClient } from "@supabase/supabase-js";
import type { McpPorts } from "./authenticate.ts";
import { supabaseAuthIssuer } from "./resourceMetadata.ts";
import { looksLikeJwt } from "./jwtShape.ts";

/**
 * Hosted token check. `auth.getClaims` verifies the signature (JWKS, asymmetric keys) and `exp`; for
 * symmetric tokens it asks the Auth server (getUser). It does NOT check issuer or audience, so both are
 * checked here. Invalid tokens return null. Network and 5xx failures throw, so the route answers 503.
 */
export function createTokenVerifier(): McpPorts["verifyToken"] {
  return async (token) => {
    // A malformed token is invalid (401), not an outage: getClaims throws a raw decode error on some of them.
    if (!looksLikeJwt(token)) return null;
    const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
    const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
    if (!url || !anonKey) throw new Error("Supabase is not configured.");

    const { auth } = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await auth.getClaims(token);
    if (error) {
      const retryable = error.name === "AuthRetryableFetchError" || (typeof error.status === "number" && error.status >= 500);
      if (retryable) throw error;
      return null;
    }

    const claims = data?.claims;
    if (!claims || typeof claims.sub !== "string") return null;
    if (claims.iss !== supabaseAuthIssuer(url)) return null;
    const aud = claims.aud;
    if (!(aud === "authenticated" || (Array.isArray(aud) && aud.includes("authenticated")))) return null;
    return { userId: claims.sub, clientId: typeof claims.client_id === "string" ? claims.client_id : null };
  };
}
