/**
 * Permission levels for an MCP connection. Supabase's OAuth server has no custom scopes, so the level lives
 * in our own `mcp_grants` table and is read on every call (a change or revoke applies immediately).
 *
 *   read    look things up; never writes, never spends credits
 *   write   run audits, draft content, search leads, prepare fixes (spends credits; nothing leaves Marlo)
 *   publish ask Marlo to send an email or open a PR (still waits for the owner's approval in the dashboard)
 */
export const MCP_LEVELS = ["read", "write", "publish"] as const;
export type McpLevel = (typeof MCP_LEVELS)[number];

const RANK: Record<McpLevel, number> = { read: 0, write: 1, publish: 2 };

export function isMcpLevel(v: unknown): v is McpLevel {
  return typeof v === "string" && (MCP_LEVELS as readonly string[]).includes(v);
}

/** True when a grant at `granted` may use a tool that needs `required`. */
export function levelAllows(granted: McpLevel, required: McpLevel): boolean {
  return RANK[granted] >= RANK[required];
}

/**
 * The level every tool needs. A tool missing here is refused (fail closed), and a test fails if a registered
 * tool has no entry. Slice 1 ships the read tools only; later slices add their entries in the same PR as the tool.
 */
export const TOOL_LEVELS: Readonly<Record<string, McpLevel>> = {
  list_projects: "read",
  get_search_summary: "read",
  list_opportunities: "read",
  list_findings: "read",
  get_finding: "read",
  list_actions_and_outcomes: "read",
  list_leads: "read",
  get_geo_status: "read",
  get_audit_summary: "read",
  list_competitors: "read",
  run_seo_audit: "write",
};

/** The level a tool needs, or null for an unknown tool (callers must refuse null). */
export function requiredLevel(tool: string): McpLevel | null {
  return Object.prototype.hasOwnProperty.call(TOOL_LEVELS, tool) ? TOOL_LEVELS[tool] : null;
}
