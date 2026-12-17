import type { SupabaseClient } from "@supabase/supabase-js";
import { refreshAccessToken } from "@/lib/domain/shared/googleAnalyticsOAuth";
import { isGoogleAuthError, needsReconnect } from "@/lib/domain/shared/googleAuthError";
import { realGbpHttp } from "./gbpApi";
import {
  getGbpConnection,
  getGbpSecrets,
  markGbpNeedsReconnect,
  recordGbpSyncResult,
  saveGbpSecrets,
  upsertGbpDailyMetrics,
} from "./gbpConnectionStoreSupabase";
import type { TokenResult, GbpSyncPorts } from "./gbpSync";

/** Server-only wiring of the Business Profile sync to the real database and Google. Thin on purpose: the logic is in gbpSync.ts. */

const EXPIRY_SKEW_MS = 60_000;
const RECONNECT = "Reconnect Google Business Profile.";

export async function getGbpAccessToken(db: SupabaseClient, userId: string, projectId: string): Promise<TokenResult> {
  const conn = await getGbpConnection(db, userId, projectId);
  if (!conn) return { ok: false, reconnect: false, message: "Google Business Profile is not connected." };
  const secrets = await getGbpSecrets(db, userId, conn.id);
  if (!secrets?.refreshToken) return { ok: false, reconnect: true, message: RECONNECT };
  if (secrets.accessToken && Date.now() < secrets.expiresAt - EXPIRY_SKEW_MS) return { ok: true, token: secrets.accessToken };

  try {
    const refreshed = await refreshAccessToken(secrets.refreshToken);
    await saveGbpSecrets(db, userId, conn.id, { accessToken: refreshed.accessToken, refreshToken: secrets.refreshToken, expiresAt: refreshed.expiresAt });
    return { ok: true, token: refreshed.accessToken };
  } catch (err) {
    if (isGoogleAuthError(err)) {
      // A revoked or mismatched grant will not recover by itself.
      return { ok: false, reconnect: needsReconnect(err.code), message: needsReconnect(err.code) ? RECONNECT : err.message };
    }
    return { ok: false, reconnect: false, message: "Could not refresh the Google connection. Try again in a moment." };
  }
}

export function makeGbpSyncPorts(db: SupabaseClient, userId: string, projectId: string): GbpSyncPorts {
  return {
    getConnection: () => getGbpConnection(db, userId, projectId),
    getAccessToken: () => getGbpAccessToken(db, userId, projectId),
    http: realGbpHttp,
    saveRows: (locationName, rows) => upsertGbpDailyMetrics(db, userId, projectId, locationName, rows),
    recordResult: (result) => recordGbpSyncResult(db, userId, projectId, result),
    markNeedsReconnect: (message) => markGbpNeedsReconnect(db, userId, projectId, message),
    now: () => new Date(),
  };
}
