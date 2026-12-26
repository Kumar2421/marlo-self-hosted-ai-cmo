const CONSENT_PATH = "/oauth/consent";
const MAX_LENGTH = 500;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/**
 * Returns `value` only when it is a same-site path to the consent page (optionally with a query).
 * Used after sign-in so a crafted `next` cannot send the user to another site.
 */
export function safeConsentNext(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_LENGTH) return null;
  if (CONTROL_CHARS.test(value) || value.includes("\\") || value.includes("//")) return null;
  if (!value.startsWith(CONSENT_PATH)) return null;
  const rest = value.slice(CONSENT_PATH.length);
  return rest === "" || rest.startsWith("?") ? value : null;
}
