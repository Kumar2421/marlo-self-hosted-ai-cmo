import { isMcpLevel, type McpLevel } from "./levels.ts";

/** One assistant the user has connected through the MCP sign-in. Shape of GET /api/settings/mcp. */
export type McpConnection = {
  clientId: string;
  clientName: string | null;
  level: McpLevel;
  connectedAt: string;
};

export type McpSettingsResponse = {
  /** Where an assistant connects, or null when the app's public address is not configured. */
  serverUrl: string | null;
  connections: McpConnection[];
};

/**
 * Levels the owner can choose in Settings today. "publish" is not offered until tools that send email or open pull
 * requests exist (a switch that does nothing would be misleading); the grant table already allows it.
 */
export const SETTABLE_LEVELS = ["read", "write"] as const;
export type SettableLevel = (typeof SETTABLE_LEVELS)[number];

export function isSettableLevel(v: unknown): v is SettableLevel {
  return isMcpLevel(v) && (SETTABLE_LEVELS as readonly string[]).includes(v);
}

/** Longest client id Supabase issues is far below this; refuse anything odd before it reaches a query. */
export function isClientId(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= 200 && !/[\u0000-\u001f\u007f]/.test(v);
}

/**
 * Reads the GET /api/settings/mcp payload defensively. A payload that is not the expected shape (an old server,
 * a proxy error page answered with 200, a changed API) returns null so the card shows its error state instead of
 * crashing the whole Integrations page. Entries that are not valid connections are dropped.
 */
export function parseSettingsResponse(raw: unknown): McpSettingsResponse | null {
  if (!raw || typeof raw !== "object") return null;
  const { serverUrl, connections } = raw as { serverUrl?: unknown; connections?: unknown };
  if (!Array.isArray(connections)) return null;
  const valid: McpConnection[] = [];
  for (const c of connections) {
    if (!c || typeof c !== "object") continue;
    const { clientId, clientName, level, connectedAt } = c as Record<string, unknown>;
    if (!isClientId(clientId) || !isMcpLevel(level) || typeof connectedAt !== "string") continue;
    valid.push({ clientId, clientName: typeof clientName === "string" ? clientName : null, level, connectedAt });
  }
  return { serverUrl: typeof serverUrl === "string" && serverUrl ? serverUrl : null, connections: valid };
}
