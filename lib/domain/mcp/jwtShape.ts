/**
 * Cheap structural check before a token is handed to the auth library. Supabase's `getClaims` throws a raw
 * decode error on some malformed tokens (for example "abc.def.ghi"), which the route would report as an
 * outage (503). A token that is not even shaped like a JWT is simply invalid (401). This does NOT verify
 * anything: signature, expiry, issuer and audience are checked afterwards.
 */
const SEGMENT = /^[A-Za-z0-9_-]+$/;
const MAX_TOKEN_CHARS = 8192;

function decodeJsonObject(segment: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function looksLikeJwt(token: string): boolean {
  if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN_CHARS) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [header, payload, signature] = parts;
  if (!SEGMENT.test(header) || !SEGMENT.test(payload) || !SEGMENT.test(signature)) return false;
  const h = decodeJsonObject(header);
  const p = decodeJsonObject(payload);
  return Boolean(h && typeof h.alg === "string" && p);
}
