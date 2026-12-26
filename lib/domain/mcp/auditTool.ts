import { withRefund, type CreditTicket } from "../credits/spend.ts";

/**
 * The run_seo_audit MCP tool. Pure and port-based: the route supplies the ports (rate limit, project lookup,
 * credits, the hosted audit, and the saved summary). The project is always the caller's own, looked up by
 * the verified user id. Never throws; every failure is fixed text, so no error detail reaches the assistant.
 */
export type AuditProject = { name: string; url: string };

export type AuditToolPorts = {
  rateLimit(userId: string): Promise<{ allowed: boolean; retryAfterSec: number }>;
  loadProject(userId: string, projectId: string): Promise<AuditProject | null>;
  /** Charges (or marks free) the audit. Throws InsufficientCreditsError when the user cannot pay. */
  spend(userId: string, projectId: string): Promise<CreditTicket>;
  /** Runs and saves the audit. Throws on failure, so the ticket is refunded. */
  run(userId: string, projectId: string, project: AuditProject): Promise<void>;
  readSummary(): Promise<{ ok: boolean; text: string }>;
};

export type AuditToolResult = { ok: boolean; text: string };

export const AUDIT_MESSAGES = {
  notFound: "Project not found.",
  outOfCredits: "Out of credits. Add credits in Marlo to run another audit.",
  failed: "The audit could not finish. You were not charged.",
  generic: "Something went wrong. Try again.",
} as const;

function isInsufficientCredits(err: unknown): boolean {
  return err instanceof Error && err.name === "InsufficientCreditsError";
}

function parseOrRaw(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function runAuditTool(userId: string, projectId: string, ports: AuditToolPorts): Promise<AuditToolResult> {
  try {
    const limit = await ports.rateLimit(userId);
    if (!limit.allowed) {
      const minutes = Math.max(1, Math.ceil(limit.retryAfterSec / 60));
      return { ok: false, text: `Too many audits. Try again in ${minutes} minutes.` };
    }

    const project = await ports.loadProject(userId, projectId);
    if (!project || !project.url) return { ok: false, text: AUDIT_MESSAGES.notFound };

    let ticket: CreditTicket;
    try {
      ticket = await ports.spend(userId, projectId);
    } catch (err) {
      if (isInsufficientCredits(err)) return { ok: false, text: AUDIT_MESSAGES.outOfCredits };
      return { ok: false, text: AUDIT_MESSAGES.generic };
    }

    try {
      // withRefund refunds the ticket once when the run throws, then rethrows; the catch turns that into fixed text.
      await withRefund(ticket, () => ports.run(userId, projectId, project));
    } catch {
      return { ok: false, text: AUDIT_MESSAGES.failed };
    }

    // The audit is saved and charged; a failed summary read must not make it look like a failed audit.
    const summary = await ports.readSummary().catch(() => null);
    const creditsCharged = ticket.free ? 0 : ticket.credits;
    return {
      ok: true,
      text: JSON.stringify({ ran: true, creditsCharged, summary: summary ? parseOrRaw(summary.text) : null }),
    };
  } catch {
    return { ok: false, text: AUDIT_MESSAGES.generic };
  }
}
