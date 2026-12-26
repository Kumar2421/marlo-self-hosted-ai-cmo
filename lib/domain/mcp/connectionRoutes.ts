import { isClientId, isSettableLevel, type McpConnection, type McpSettingsResponse, type SettableLevel } from "./connections.ts";

/**
 * Pure handlers behind GET/PATCH/DELETE /api/settings/mcp. No Next or Supabase imports: the route builds the ports.
 * Every user id passed in must come from the signed-in browser session, never from the request body.
 */

export type ConnectionPorts = {
  list(userId: string): Promise<McpConnection[]>;
  setLevel(userId: string, clientId: string, level: SettableLevel): Promise<boolean>;
  revoke(userId: string, clientId: string): Promise<boolean>;
  /** Revokes the user's Supabase OAuth consent for the client. Returns false on failure; never throws. */
  revokeAtProvider(clientId: string): Promise<boolean>;
  serverUrl(): string | null;
};

type Result = { status: number; body: unknown };

const INVALID = { error: "Invalid request." };
const NOT_FOUND = { error: "Connection not found." };
const FAILED = { error: "Could not update this connection. Try again." };

function readClientId(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const clientId = (body as { clientId?: unknown }).clientId;
  return isClientId(clientId) ? clientId : null;
}

export async function handleList(userId: string, ports: ConnectionPorts): Promise<{ status: 200; body: McpSettingsResponse }> {
  const connections = await ports.list(userId);
  return { status: 200, body: { serverUrl: ports.serverUrl(), connections } };
}

export async function handleSetLevel(userId: string, body: unknown, ports: ConnectionPorts): Promise<Result> {
  const clientId = readClientId(body);
  if (!clientId) return { status: 400, body: INVALID };
  const level = (body as { level?: unknown }).level;
  if (level === "publish") return { status: 400, body: { error: "Publishing is not available yet." } };
  if (!isSettableLevel(level)) return { status: 400, body: INVALID };

  let changed: boolean;
  try {
    changed = await ports.setLevel(userId, clientId, level);
  } catch {
    return { status: 500, body: FAILED };
  }
  if (!changed) return { status: 404, body: NOT_FOUND };
  return { status: 200, body: { ok: true } };
}

/**
 * Our grant is revoked first, so access stops at once. Then the Supabase consent is revoked, so the assistant
 * cannot silently sign in again without a new consent. If that second step fails the connection is still cut off.
 */
export async function handleDisconnect(userId: string, body: unknown, ports: ConnectionPorts): Promise<Result> {
  const clientId = readClientId(body);
  if (!clientId) return { status: 400, body: INVALID };

  let revoked: boolean;
  try {
    revoked = await ports.revoke(userId, clientId);
  } catch {
    return { status: 500, body: FAILED };
  }
  if (!revoked) return { status: 404, body: NOT_FOUND };

  let providerRevoked = false;
  try {
    providerRevoked = await ports.revokeAtProvider(clientId);
  } catch {
    providerRevoked = false;
  }
  return { status: 200, body: { ok: true, providerRevoked } };
}
