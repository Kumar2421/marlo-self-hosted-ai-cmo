import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * A Supabase client that acts as the signed-in user (their bearer token), so row level security applies.
 * supabase-js keeps a caller-set Authorization header, so the token is what Postgres sees.
 */
export function createUserTokenClient(token: string): SupabaseClient {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
  if (!url || !anonKey) throw new Error("Supabase is not configured.");
  return createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
