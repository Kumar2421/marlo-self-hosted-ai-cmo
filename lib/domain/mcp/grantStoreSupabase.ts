import type { SupabaseClient } from "@supabase/supabase-js";
import type { McpGrant } from "./authenticate.ts";
import type { McpConnection, SettableLevel } from "./connections.ts";
import { isMcpLevel } from "./levels.ts";

/** Supabase store for `mcp_grants` (see supabase/migrations/20261226000000_mcp_grants.sql). Service-role client only. */

const COLUMNS = "user_id, client_id, level, revoked_at";
const CONNECTION_COLUMNS = "client_id, client_name, level, created_at";
const LIST_LIMIT = 50;

type GrantRow = { user_id: string; client_id: string; level: string; revoked_at: string | null };
type ConnectionRow = { client_id: string; client_name: string | null; level: string; created_at: string };

function mapGrant(row: GrantRow): McpGrant {
  if (!isMcpLevel(row.level)) throw new Error("mcp_grants row has an unknown level");
  return { userId: row.user_id, clientId: row.client_id, level: row.level, revokedAt: row.revoked_at };
}

function mapConnection(row: ConnectionRow): McpConnection {
  if (!isMcpLevel(row.level)) throw new Error("mcp_grants row has an unknown level");
  return { clientId: row.client_id, clientName: row.client_name, level: row.level, connectedAt: row.created_at };
}

export function createSupabaseGrantStore(db: SupabaseClient) {
  async function getGrant(userId: string, clientId: string): Promise<McpGrant | null> {
    const { data, error } = await db
      .from("mcp_grants")
      .select(COLUMNS)
      .eq("user_id", userId)
      .eq("client_id", clientId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapGrant(data as GrantRow) : null;
  }

  return {
    getGrant,

    /**
     * Records an approval. An active grant keeps its level (the owner may have raised it to publish);
     * a new or revoked grant starts at write. The level is never taken from the caller.
     */
    async upsertGrant(input: { userId: string; clientId: string; clientName: string | null }): Promise<McpGrant> {
      const now = new Date().toISOString();
      const existing = await getGrant(input.userId, input.clientId);

      const { data, error } =
        existing && !existing.revokedAt
          ? await db
              .from("mcp_grants")
              .update({ client_name: input.clientName, updated_at: now })
              .eq("user_id", input.userId)
              .eq("client_id", input.clientId)
              .select(COLUMNS)
              .single()
          : await db
              .from("mcp_grants")
              .upsert(
                {
                  user_id: input.userId,
                  client_id: input.clientId,
                  client_name: input.clientName,
                  level: "write",
                  revoked_at: null,
                  updated_at: now,
                },
                { onConflict: "user_id,client_id" },
              )
              .select(COLUMNS)
              .single();
      if (error) throw new Error(error.message);
      return mapGrant(data as GrantRow);
    },

    /** Active (not revoked) connections of one user, newest first. The user id must come from the verified session. */
    async listConnections(userId: string): Promise<McpConnection[]> {
      const { data, error } = await db
        .from("mcp_grants")
        .select(CONNECTION_COLUMNS)
        .eq("user_id", userId)
        .is("revoked_at", null)
        .order("created_at", { ascending: false })
        .limit(LIST_LIMIT);
      if (error) throw new Error(error.message);
      return ((data ?? []) as ConnectionRow[]).map(mapConnection);
    },

    /** Changes the level of an active connection. Returns false when there is no active connection to change. */
    async setLevel(userId: string, clientId: string, level: SettableLevel): Promise<boolean> {
      const { data, error } = await db
        .from("mcp_grants")
        .update({ level, updated_at: new Date().toISOString() })
        .eq("user_id", userId)
        .eq("client_id", clientId)
        .is("revoked_at", null)
        .select("client_id");
      if (error) throw new Error(error.message);
      return (data ?? []).length > 0;
    },

    /** Cuts off an active connection at once. Returns false when there was no active connection. */
    async revokeConnection(userId: string, clientId: string): Promise<boolean> {
      const now = new Date().toISOString();
      const { data, error } = await db
        .from("mcp_grants")
        .update({ revoked_at: now, updated_at: now })
        .eq("user_id", userId)
        .eq("client_id", clientId)
        .is("revoked_at", null)
        .select("client_id");
      if (error) throw new Error(error.message);
      return (data ?? []).length > 0;
    },
  };
}
