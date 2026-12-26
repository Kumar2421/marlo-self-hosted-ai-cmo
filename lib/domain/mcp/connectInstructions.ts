import type { McpLevel } from "./levels.ts";

/** What the Settings card shows so the owner can connect an assistant. Pure: no Next or React imports. */
export function buildConnectCommands(serverUrl: string): { claudeCode: string; customConnectorUrl: string } {
  return {
    claudeCode: `claude mcp add --transport http marlo ${serverUrl}`,
    customConnectorUrl: serverUrl,
  };
}

const LEVEL_LABELS: Record<McpLevel, string> = {
  read: "Read only",
  write: "Read and draft",
  publish: "Publish",
};

export function levelLabel(level: McpLevel): string {
  return LEVEL_LABELS[level];
}

const LEVEL_HELP: Record<McpLevel, string> = {
  read: "Can look up your Marlo data. Cannot change anything or use credits.",
  write: "Can also run audits and create drafts. Uses your credits. Nothing is sent or published.",
  publish: "Can ask Marlo to send email or open pull requests. You still approve each one.",
};

export function levelHelp(level: McpLevel): string {
  return LEVEL_HELP[level];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "26 Dec 2026" in UTC, or "" when the input is not a date. */
export function formatConnectedDate(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const d = new Date(ms);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
