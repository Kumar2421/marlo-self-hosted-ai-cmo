import { GBP_SCOPE } from "./gbpTypes.ts";

/**
 * OAuth helpers for the Google Business Profile connection. It is its own consent flow with its own
 * redirect URI (`/api/auth/google-business/callback`) so the existing Search Console and Analytics
 * connection code is not touched. It uses the same app-level OAuth client (GMAIL_CLIENT_ID).
 *
 * Add `<origin>/api/auth/google-business/callback` to the OAuth client's authorized redirect URIs
 * (for localhost and for the hosted origin) or Google answers redirect_uri_mismatch.
 */

const EMAIL_SCOPE = "https://www.googleapis.com/auth/userinfo.email";

export const GBP_CALLBACK_PATH = "/api/auth/google-business/callback";

/** Env values pasted into a host dashboard often carry a trailing newline or space. */
function clean(raw: string | undefined | null): string {
  return (raw ?? "").trim();
}

export function buildGbpAuthUrl(clientId: string | undefined, redirectUri: string, state: string): string {
  const id = clean(clientId);
  if (!id) throw new Error("Google sign-in is not configured on this server (the OAuth client ID is missing).");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", id);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", `${GBP_SCOPE} ${EMAIL_SCOPE}`);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("state", state);
  return url.toString();
}

/** True when Google reports the Business Profile permission as granted. Unknown (null) is not a yes. */
export function grantedBusinessScope(scopes: readonly string[] | null | undefined): boolean {
  return Boolean(scopes && scopes.includes(GBP_SCOPE));
}
