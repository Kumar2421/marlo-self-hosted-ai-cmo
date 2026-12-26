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
