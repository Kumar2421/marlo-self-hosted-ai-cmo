import type { SupabaseClient } from "@supabase/supabase-js";
import { GBP_METRICS, type GbpApiState, type GbpDailyRow, type GbpMetricName } from "./gbpTypes.ts";

// Platform (Supabase) store for the Google Business Profile connection and its daily numbers.
// Uses the service-role client, so every query is scoped by user_id and project_id explicitly.
// Tokens live in Vault (same RPCs as integration_connections); this table only keeps the secret ids.

export type GbpConnectionRow = {
  id: string;
  accountEmail: string | null;
  locationName: string | null;
  locationTitle: string | null;
  status: "connected" | "needs_reconnect";
  apiState: GbpApiState;
  lastError: string | null;
  lastSyncedAt: string | null;
  lastSyncAttemptAt: string | null;
};

export type GbpSecrets = { accessToken: string; refreshToken: string; expiresAt: number };

type Row = {
  id: string;
  account_email: string | null;
  location_name: string | null;
  location_title: string | null;
  status: "connected" | "needs_reconnect";
  api_state: GbpApiState;
  last_error: string | null;
  last_synced_at: string | null;
  last_sync_attempt_at: string | null;
};

const COLUMNS = "id, account_email, location_name, location_title, status, api_state, last_error, last_synced_at, last_sync_attempt_at";

function map(row: Row): GbpConnectionRow {
  return {
    id: row.id,
    accountEmail: row.account_email,
    locationName: row.location_name,
    locationTitle: row.location_title,
    status: row.status,
    apiState: row.api_state,
    lastError: row.last_error,
    lastSyncedAt: row.last_synced_at,
    lastSyncAttemptAt: row.last_sync_attempt_at,
  };
}

export async function getGbpConnection(db: SupabaseClient, userId: string, projectId: string): Promise<GbpConnectionRow | null> {
  const { data, error } = await db.from("gbp_connections").select(COLUMNS).eq("user_id", userId).eq("project_id", projectId).maybeSingle();
  if (error) throw new Error(`Could not load the Google Business Profile connection: ${error.message}`);
  return data ? map(data as Row) : null;
}

/** Creates or refreshes the connection after a successful consent. A new consent clears any old problem and the chosen location is kept. */
export async function upsertGbpConnection(db: SupabaseClient, userId: string, projectId: string, accountEmail: string | null): Promise<GbpConnectionRow> {
  const { data, error } = await db
    .from("gbp_connections")
    .upsert(
      {
        user_id: userId,
        project_id: projectId,
        account_email: accountEmail,
        status: "connected",
        api_state: "unknown",
        last_error: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,project_id" },
    )
    .select(COLUMNS)
    .single();
  if (error) throw new Error(`Could not save the Google Business Profile connection: ${error.message}`);
  return map(data as Row);
}

export async function saveGbpSecrets(db: SupabaseClient, userId: string, connectionId: string, secrets: GbpSecrets): Promise<void> {
  const [{ data: accessId, error: accessErr }, { data: refreshId, error: refreshErr }] = await Promise.all([
    db.rpc("vault_set_secret", { p_secret: secrets.accessToken, p_name: `gbp_token:${connectionId}:access` }),
    db.rpc("vault_set_secret", { p_secret: secrets.refreshToken, p_name: `gbp_token:${connectionId}:refresh` }),
  ]);
  if (accessErr || refreshErr) throw new Error("Could not store the Google credentials.");
  const { error } = await db
    .from("gbp_connections")
    .update({
      access_token_secret_id: accessId as string,
      refresh_token_secret_id: refreshId as string,
      token_expiry: new Date(secrets.expiresAt).toISOString(),
      status: "connected",
      updated_at: new Date().toISOString(),
    })
    .eq("id", connectionId)
    .eq("user_id", userId);
  if (error) throw new Error("Could not store the Google credentials.");
}

export async function getGbpSecrets(db: SupabaseClient, userId: string, connectionId: string): Promise<GbpSecrets | null> {
  const { data: conn } = await db
    .from("gbp_connections")
    .select("access_token_secret_id, refresh_token_secret_id, token_expiry")
    .eq("id", connectionId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!conn?.access_token_secret_id || !conn.refresh_token_secret_id) return null;
  const [{ data: accessToken }, { data: refreshToken }] = await Promise.all([
    db.rpc("vault_get_secret", { p_id: conn.access_token_secret_id }),
    db.rpc("vault_get_secret", { p_id: conn.refresh_token_secret_id }),
  ]);
  if (!accessToken || !refreshToken) return null;
  return {
    accessToken: accessToken as string,
    refreshToken: refreshToken as string,
    expiresAt: conn.token_expiry ? new Date(conn.token_expiry).getTime() : 0,
  };
}

/** Stores a refreshed access token only. The refresh token is unchanged. */
export async function saveRefreshedGbpAccessToken(db: SupabaseClient, userId: string, connectionId: string, secrets: GbpSecrets): Promise<void> {
  await saveGbpSecrets(db, userId, connectionId, secrets);
}

export async function setGbpLocation(db: SupabaseClient, userId: string, projectId: string, location: { name: string; title: string }): Promise<void> {
  const { error } = await db
    .from("gbp_connections")
    .update({ location_name: location.name, location_title: location.title, updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("project_id", projectId);
  if (error) throw new Error(`Could not save the chosen location: ${error.message}`);
}

export async function markGbpNeedsReconnect(db: SupabaseClient, userId: string, projectId: string, message: string): Promise<void> {
  await db
    .from("gbp_connections")
    .update({ status: "needs_reconnect", last_error: message, updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("project_id", projectId);
}

/** Records the outcome of a sync attempt. `syncedAt` is set only when numbers were really fetched. */
export async function recordGbpSyncResult(
  db: SupabaseClient,
  userId: string,
  projectId: string,
  result: { apiState: GbpApiState; lastError: string | null; syncedAt: string | null },
): Promise<void> {
  const patch: Record<string, unknown> = {
    api_state: result.apiState,
    last_error: result.lastError,
    last_sync_attempt_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  if (result.syncedAt) patch.last_synced_at = result.syncedAt;
  const { error } = await db.from("gbp_connections").update(patch).eq("user_id", userId).eq("project_id", projectId);
  if (error) throw new Error(`Could not record the sync result: ${error.message}`);
}

/** Removes the connection and the stored daily numbers. Vault secret rows are left orphaned, as with the other Google connections. */
export async function deleteGbpConnection(db: SupabaseClient, userId: string, projectId: string): Promise<void> {
  const metrics = await db.from("gbp_daily_metrics").delete().eq("user_id", userId).eq("project_id", projectId);
  if (metrics.error) throw new Error(`Could not remove the stored numbers: ${metrics.error.message}`);
  const { error } = await db.from("gbp_connections").delete().eq("user_id", userId).eq("project_id", projectId);
  if (error) throw new Error(`Could not remove the connection: ${error.message}`);
}

const UPSERT_CHUNK = 500;

export async function upsertGbpDailyMetrics(
  db: SupabaseClient,
  userId: string,
  projectId: string,
  locationName: string,
  rows: GbpDailyRow[],
): Promise<void> {
  for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
    const chunk = rows.slice(i, i + UPSERT_CHUNK).map((r) => ({
      user_id: userId,
      project_id: projectId,
      location_name: locationName,
      metric_date: r.date,
      metric: r.metric,
      value: r.value,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await db.from("gbp_daily_metrics").upsert(chunk, { onConflict: "project_id,location_name,metric_date,metric" });
    if (error) throw new Error(`Could not save the daily numbers: ${error.message}`);
  }
}

/** Daily rows on or after `sinceDate` (YYYY-MM-DD). The newest 20,000 at most. */
export async function listGbpDailyMetrics(
  db: SupabaseClient,
  userId: string,
  projectId: string,
  locationName: string,
  sinceDate: string,
): Promise<GbpDailyRow[]> {
  const { data, error } = await db
    .from("gbp_daily_metrics")
    .select("metric_date, metric, value")
    .eq("user_id", userId)
    .eq("project_id", projectId)
    .eq("location_name", locationName)
    .gte("metric_date", sinceDate)
    .order("metric_date", { ascending: false })
    .limit(20_000);
  if (error) throw new Error(`Could not load the daily numbers: ${error.message}`);
  const known = new Set<string>(GBP_METRICS);
  return ((data ?? []) as { metric_date: string; metric: string; value: number }[])
    .filter((r) => known.has(r.metric))
    .map((r) => ({ date: String(r.metric_date), metric: r.metric as GbpMetricName, value: r.value }));
}
