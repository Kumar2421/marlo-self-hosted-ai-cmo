import type { McpPrincipal } from "./authenticate.ts";
import { levelAllows, requiredLevel } from "./levels.ts";
import { isUuid } from "../assistant/gateway/scope.ts";
import { runTool, type ChatPorts } from "../chat/tools.ts";

/**
 * MCP tool dispatch. Pure and port-based: the route supplies the ports (user-scoped reads), this file
 * decides. Identity comes only from the principal (the verified token). Every failure message is fixed
 * text, so no internal detail reaches the assistant, and a foreign project looks the same as a missing one.
 */
export type McpProject = { id: string; name: string; url: string };

export type McpToolPorts = {
  listProjects(userId: string): Promise<McpProject[]>;
  ownsProject(userId: string, projectId: string): Promise<boolean>;
  chatPortsFor(userId: string, projectId: string): ChatPorts | Promise<ChatPorts>;
  /** Runs a fresh SEO audit of the project's own site (credits, rate limit and refund are inside the port). */
  runAudit(userId: string, projectId: string): Promise<McpToolResult>;
};

export type McpToolResult = { ok: boolean; text: string };

const MAX_PROJECTS = 20;

export const MCP_MESSAGES = {
  unknownTool: "Unknown tool.",
  level: "This connection can't use that tool.",
  projectRequired: "project_id is required (use list_projects).",
  notFound: "Project not found.",
  failed: "Something went wrong. Try again.",
} as const;

const fail = (text: string): McpToolResult => ({ ok: false, text });

/** Takes project_id out of the arguments. The rest is what the chat tool validates. */
export function splitProjectId(args: unknown): { projectId: string | null; rest: Record<string, unknown> } {
  const rest: Record<string, unknown> = args && typeof args === "object" && !Array.isArray(args) ? { ...(args as Record<string, unknown>) } : {};
  const raw = rest.project_id;
  delete rest.project_id;
  return { projectId: isUuid(raw) ? raw : null, rest };
}

export async function runMcpTool(principal: McpPrincipal, ports: McpToolPorts, name: string, args: unknown): Promise<McpToolResult> {
  const required = requiredLevel(name);
  if (!required) return fail(MCP_MESSAGES.unknownTool);
  if (!levelAllows(principal.level, required)) return fail(MCP_MESSAGES.level);

  try {
    if (name === "list_projects") {
      const projects = (await ports.listProjects(principal.userId))
        .slice(0, MAX_PROJECTS)
        .map((p) => ({ id: p.id, name: p.name, url: p.url }));
      return { ok: true, text: JSON.stringify({ projects }) };
    }

    const { projectId, rest } = splitProjectId(args);
    if (!projectId) return fail(MCP_MESSAGES.projectRequired);
    if (!(await ports.ownsProject(principal.userId, projectId))) return fail(MCP_MESSAGES.notFound);

    if (name === "run_seo_audit") return await ports.runAudit(principal.userId, projectId);

    const result = await runTool(await ports.chatPortsFor(principal.userId, projectId), name, rest);
    return { ok: result.ok, text: result.content };
  } catch {
    return fail(MCP_MESSAGES.failed);
  }
}
