import { isMcpLevel, type McpLevel } from "./levels.ts";

/** What the token check returns for a valid access token. `clientId` is null for an ordinary browser session token. */
export type VerifiedToken = { userId: string; clientId: string | null };

export type McpGrant = { userId: string; clientId: string; level: McpLevel; revokedAt: string | null };

export type McpPorts = {
  /** Verify signature, issuer, audience and expiry. null = not a valid token. May throw when the auth backend is down. */
  verifyToken(token: string): Promise<VerifiedToken | null>;
  getGrant(userId: string, clientId: string): Promise<McpGrant | null>;
};

export type McpPrincipal = { userId: string; clientId: string; level: McpLevel };

export type McpAuthOutcome =
  | { ok: true; principal: McpPrincipal }
  | { ok: false; status: 401 | 503; error: string; challenge?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The header that tells an MCP client where to start the sign-in (RFC 9728). */
export function bearerChallenge(resourceMetadataUrl: string, error?: "invalid_token"): string {
  const parts = [`resource_metadata="${resourceMetadataUrl}"`];
  if (error) parts.unshift(`error="${error}"`);
  return `Bearer ${parts.join(", ")}`;
}

/**
 * Turns an Authorization header into a principal, or says why not.
 *
 * - No header or not a Bearer token: 401 with the discovery challenge, so the client starts the sign-in.
 * - A token that is invalid, or that is an ordinary browser session (no client_id): 401. A session cookie
 *   token must never work as an MCP credential.
 * - No grant, or a revoked grant: 401, so the client re-runs the sign-in and the user sees the consent screen again.
 * - The token check itself failing (auth backend down): 503, not 401, so clients do not discard good tokens.
 * The user id comes only from the verified token, never from tool arguments.
 */
export async function authenticateMcp(
  authorization: string | null,
  ports: McpPorts,
  opts: { resourceMetadataUrl: string },
): Promise<McpAuthOutcome> {
  const challenge = bearerChallenge(opts.resourceMetadataUrl);
  const invalid = bearerChallenge(opts.resourceMetadataUrl, "invalid_token");

  const match = authorization ? /^Bearer\s+(\S+)\s*$/i.exec(authorization) : null;
  if (!match) return { ok: false, status: 401, error: "Authentication required.", challenge };

  let token: VerifiedToken | null;
  try {
    token = await ports.verifyToken(match[1]);
  } catch {
    return { ok: false, status: 503, error: "Sign-in service is unavailable. Try again shortly." };
  }
  if (!token || !UUID.test(token.userId) || !token.clientId) {
    return { ok: false, status: 401, error: "Invalid access token.", challenge: invalid };
  }

  let grant: McpGrant | null;
  try {
    grant = await ports.getGrant(token.userId, token.clientId);
  } catch {
    return { ok: false, status: 503, error: "Could not check this connection. Try again shortly." };
  }
  if (!grant || grant.revokedAt || grant.userId !== token.userId || grant.clientId !== token.clientId || !isMcpLevel(grant.level)) {
    return { ok: false, status: 401, error: "This connection was removed. Connect again.", challenge: invalid };
  }
  return { ok: true, principal: { userId: token.userId, clientId: token.clientId, level: grant.level } };
}

/**
 * Browsers send Origin; MCP clients that run on a server (ChatGPT, Claude) do not. Refuse a request whose
 * Origin is present and not on the allow list (blocks a web page driving a user's token through their browser).
 */
export function originAllowed(origin: string | null, allowed: readonly string[]): boolean {
  if (!origin) return true;
  return allowed.some((a) => a === origin);
}
