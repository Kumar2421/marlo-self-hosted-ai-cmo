import test from "node:test";
import assert from "node:assert/strict";
import { runTool, type ChatPorts, type LeadSummary } from "../lib/domain/chat/tools.ts";
import { auditFromRow } from "../lib/domain/chat/chatQueries.ts";
import { runMcpTool, type McpToolPorts } from "../lib/domain/mcp/tools.ts";
import { cleanCompany, cleanTitle, parseLinkedInResult } from "../lib/domain/leads/profileParse.ts";
import { lighthouseGuide } from "../lib/domain/seo/lighthouseAudits.ts";
import { explainFinding } from "../lib/domain/seo/findingExplanations.ts";
import type { Finding } from "../lib/domain/findings/findingTypes.ts";

const finding = (id: string, status: Finding["status"], evidence: Record<string, unknown> = {}, lastSeen = "2026-12-20"): Finding => ({
  id, projectId: "p1", source: "seo-audit", category: "lighthouse", entityType: "page-issue", entityId: "lighthouse-mobile-bootup-time", url: "https://x.com/",
  severity: "critical", evidence, recommendation: "Review the Lighthouse audit detail, address the underlying page or application issue.", status,
  firstSeen: "2026-12-01", lastSeen, resolvedAt: null,
});

function ports(over: Partial<ChatPorts> = {}): ChatPorts {
  const leads: LeadSummary = { total: 0, withEmail: 0, emailVerified: 0, emailed: 0, replied: 0, recent: [] };
  return {
    getSearchSnapshot: async () => null, listFindings: async () => [], getFinding: async () => null,
    recommendationsFor: () => [], listActionsWithOutcomes: async () => [], getLeadSummary: async () => leads,
    getGeoStatus: async () => null, getAuditSummary: async () => null, listCompetitors: async () => [],
    now: () => new Date("2026-12-26T00:00:00Z"), ...over,
  };
}

test("audit summary counts Lighthouse problems, which only live in findings", () => {
  const a = auditFromRow({
    created_at: "2026-12-01T00:00:00Z",
    payload: {
      url: "https://x.com/", issues: [{ label: "Missing canonical tag", level: "Warning" }],
      findings: [
        { category: "lighthouse", severity: "Error", label: "Reduce JavaScript execution time", evidence: { device: "mobile" } },
        { category: "canonical", severity: "Warning", label: "Missing canonical tag", evidence: {} },
      ],
    },
  })!;
  assert.equal(a.errors, 1, "the Lighthouse error is counted");
  assert.equal(a.warnings, 1, "the page-check warning is not counted twice");
  assert.equal(a.lighthouseProblems, 1);
  assert.match(a.topIssues[0].label, /^Lighthouse \(mobile\): Reduce JavaScript/);
});

test("list_findings gives each finding its own title, the live fix text and what 'fixed' means", async () => {
  const f = finding("f1", "fixed", { label: "Reduce JavaScript execution time" });
  const p = ports({ listFindings: async () => [f], recommendationsFor: () => [{ title: "t", summary: "Split the bundle by route.", priority: "high" }] });
  const d = JSON.parse((await runTool(p, "list_findings")).content);
  assert.equal(d.findings[0].title.includes("Reduce JavaScript execution time"), true);
  assert.equal(d.findings[0].summary.includes("Split the bundle"), true, "live text, not the stored generic text");
  assert.equal(d.findings[0].verified, false);
  assert.match(d.statusMeaning, /fixed = the owner marked it done and Marlo has NOT re-checked/);
});

test("get_audit_summary says when findings were last confirmed, since the monitor does not replace the audit row", async () => {
  const p = ports({
    getAuditSummary: async () => ({ url: "https://x.com/", checkedAt: "2026-10-01T00:00:00Z", errors: 0, warnings: 1, indexable: true, topIssues: [], scores: null }),
    listFindings: async () => [finding("a", "new", {}, "2026-12-10"), finding("b", "new", {}, "2026-12-24")],
  });
  const d = JSON.parse((await runTool(p, "get_audit_summary")).content);
  assert.match(String(d.findingsLastConfirmed), /2026-12-24/);
  assert.equal(d.stale, true);
});

test("list_actions_and_outcomes names the finding each action is attached to", async () => {
  const p = ports({
    listFindings: async () => [finding("f1", "new", { label: "Reduce JavaScript execution time" })],
    listActionsWithOutcomes: async () => [{
      id: "a1", findingId: "f1", title: "Add a canonical URL", status: "completed", type: "manual_fix", createdAt: "2026-12-01", completedAt: "2026-12-02", outcome: null,
    } as never],
  });
  const d = JSON.parse((await runTool(p, "list_actions_and_outcomes")).content);
  assert.match(String(d.actions[0].finding), /Reduce JavaScript execution time/);
  assert.match(d.note, /completed means the owner did it/);
});

test("list_leads says how many leads are not listed, even when the scan was not cut off", async () => {
  const row = { name: "A", title: "", company: "", location: "", leadType: "person", hasEmail: false, emailVerified: false, emailed: false, replied: false, createdAt: "2026-12-01" };
  const p = ports({ getLeadSummary: async () => ({ total: 100, truncated: false, withEmail: 2, emailVerified: 0, emailed: 0, replied: 0, recent: Array.from({ length: 10 }, () => row) }) });
  const d = JSON.parse((await runTool(p, "list_leads", { limit: 10 })).content);
  assert.equal(d.shown, 10);
  assert.equal(d.moreNotShown, 90);
  assert.equal(d.truncated, false);
});

test("list_projects flags two projects for one site", async () => {
  const mcp: McpToolPorts = {
    listProjects: async () => [
      { id: "11111111-1111-4111-8111-111111111111", name: "Marlo", url: "https://marlo.mlforge.in" },
      { id: "22222222-2222-4222-8222-222222222222", name: "Marlo.mlforge.in", url: "https://www.marlo.mlforge.in/" },
      { id: "33333333-3333-4333-8333-333333333333", name: "Other", url: "https://other.test" },
    ],
    ownsProject: async () => true, chatPortsFor: () => ports(), runAudit: async () => ({ ok: true, text: "" }),
  };
  const r = await runMcpTool({ userId: "u", clientId: "c", level: "read" }, mcp, "list_projects", {});
  const d = JSON.parse(r.text);
  assert.deepEqual(d.projects[0].sameSiteAs, ["22222222-2222-4222-8222-222222222222"]);
  assert.equal(d.projects[2].sameSiteAs, undefined);
  assert.match(d.note, /same website/);
});

test("lead parsing: cut-off, legal-suffix and job-title companies are not companies", () => {
  assert.equal(cleanCompany("Royal Care ..."), null);
  assert.equal(cleanCompany("LLC"), null);
  assert.equal(cleanCompany("CUSTOMER ADVOCATE"), null);
  assert.equal(cleanCompany("Acme Corp"), "Acme Corp");
  assert.equal(cleanCompany("Growth Labs"), "Growth Labs");
});

test("lead parsing: a scraped blob is cut at its first label and never stored whole as a title", () => {
  assert.equal(cleanTitle("Business Head, Ecommerce Seniority: C-Level, Marketing Location: Gurgaon"), "Business Head, Ecommerce");
  assert.equal(cleanTitle("x".repeat(150)), "");
  assert.equal(cleanTitle("Head of Growth"), "Head of Growth");
  const p = parseLinkedInResult({
    title: "Anand N - Business Head | LinkedIn", url: "https://www.linkedin.com/in/anand-n",
    content: `Headline: Business Head | Current role: Business Head Location: Gurgaon ${"experience ".repeat(30)}`,
  });
  assert.ok(p && p.title.length <= 100);
});

test("Lighthouse insight audits reuse the guide of the audit they replace", () => {
  assert.equal(lighthouseGuide("render-blocking-insight")?.title, lighthouseGuide("render-blocking-resources")?.title);
  assert.ok(lighthouseGuide("network-dependency-tree-insight"));
  assert.equal(lighthouseGuide("a-future-audit"), null);
});

test("an unknown Lighthouse audit's copy names the check instead of boilerplate", () => {
  const e = explainFinding({ issueId: "lighthouse-mobile-brand-new", label: "Brand new check", evidence: { device: "mobile", mode: "diagnostic", auditId: "brand-new" } });
  assert.match(e.whyItMatters, /Brand new check/);
  assert.match(e.recommendation, /Brand new check/);
});
