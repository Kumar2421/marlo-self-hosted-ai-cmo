import type { AuditSummary, GeoStatus, LeadSummary } from "./tools.ts";

/** Row shape the lead summary needs (both stores map into this). */
export type LeadRow = {
  name: string | null; title: string | null; company: string | null; location: string | null;
  lead_type: string | null; email: string | null; email_verified: boolean | number | null;
  emailed_at: string | null; last_reply_at: string | null; created_at: string;
};

/** Cap on rows read to compute counts. */
export const LEAD_SCAN_LIMIT = 2000;

/** Pure: counts + a short recent list. Raw email addresses never leave this function. */
export function summarizeLeads(rows: LeadRow[], recentLimit: number): LeadSummary {
  const sorted = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return {
    total: rows.length,
    truncated: rows.length >= LEAD_SCAN_LIMIT,
    withEmail: rows.filter((r) => !!r.email).length,
    emailVerified: rows.filter((r) => !!r.email_verified).length,
    emailed: rows.filter((r) => !!r.emailed_at).length,
    replied: rows.filter((r) => !!r.last_reply_at).length,
    recent: sorted.slice(0, recentLimit).map((r) => ({
      name: r.name ?? "", title: r.title ?? "", company: r.company ?? "", location: r.location ?? "",
      leadType: r.lead_type ?? "person", hasEmail: !!r.email, emailVerified: !!r.email_verified,
      emailed: !!r.emailed_at, replied: !!r.last_reply_at, createdAt: r.created_at,
    })),
  };
}

type AuditLikePayload = {
  url?: string;
  meta?: { indexable?: boolean };
  issues?: Array<{ label?: unknown; level?: unknown }>;
  /** Structured findings. Lighthouse problems (speed, accessibility) live only here, not in `issues`. */
  findings?: Array<{ category?: unknown; severity?: unknown; label?: unknown; evidence?: { device?: unknown } }>;
  pageSpeed?: { mobile?: { performance: number; accessibility: number; bestPractices: number; seo: number } };
};

/** Pure: boil a stored SEO audit payload (JSON string or object) down to what chat may say. */
export function auditFromRow(row: { payload: unknown; created_at: string; url?: string } | null): AuditSummary {
  if (!row) return null;
  let p: unknown = row.payload;
  if (typeof p === "string") {
    try { p = JSON.parse(p); } catch { return null; }
  }
  if (!p || typeof p !== "object") return null;
  const a = p as AuditLikePayload;
  const issues = (Array.isArray(a.issues) ? a.issues : [])
    .filter((i) => typeof i?.label === "string")
    .map((i) => ({ label: (i.label as string).slice(0, 160), level: (i.level === "Error" ? "Error" : "Warning") as "Warning" | "Error" }));
  // The page checks (title, headings, tags) are `issues`. Lighthouse results are only in `findings`, so count them too.
  const lighthouse = (Array.isArray(a.findings) ? a.findings : [])
    .filter((f) => f?.category === "lighthouse" && typeof f.label === "string")
    .map((f) => ({
      label: `Lighthouse${typeof f.evidence?.device === "string" ? ` (${f.evidence.device})` : ""}: ${(f.label as string).slice(0, 140)}`,
      level: (f.severity === "Error" ? "Error" : "Warning") as "Warning" | "Error",
    }));
  const errors = [...issues, ...lighthouse].filter((i) => i.level === "Error");
  const warnings = [...issues, ...lighthouse].filter((i) => i.level === "Warning");
  return {
    url: a.url ?? row.url ?? "",
    checkedAt: row.created_at,
    errors: errors.length,
    warnings: warnings.length,
    lighthouseProblems: lighthouse.length,
    indexable: a.meta?.indexable !== false,
    topIssues: [...errors, ...warnings].slice(0, 10),
    scores: a.pageSpeed?.mobile ?? null,
  };
}

/** One stored GEO run (a prompt asked to one engine). Both stores map into this. */
export type GeoRunLite = { prompt: string; run_at: string; mentioned: boolean | number | null; cited: boolean | number | null };

/**
 * The latest GEO status from run history: the newest run of each prompt. Runs are the table the dashboard and the
 * daily job write; the older single-row geo_checks is only a fallback for projects that never ran the new check.
 */
export function geoFromRuns(runs: GeoRunLite[]): GeoStatus {
  const newest = new Map<string, GeoRunLite>();
  for (const r of runs) {
    if (!r || typeof r.prompt !== "string" || typeof r.run_at !== "string") continue;
    const cur = newest.get(r.prompt);
    if (!cur || r.run_at > cur.run_at) newest.set(r.prompt, r);
  }
  if (newest.size === 0) return null;
  const rows = [...newest.values()].sort((a, b) => b.run_at.localeCompare(a.run_at));
  return {
    checkedAt: rows[0].run_at,
    rows: rows.map((r) => ({ query: r.prompt, found: !!r.cited, mentioned: !!r.mentioned })),
  };
}

/** `payload` is a JSON string (SQLite) or already-parsed JSON (Postgres). */
export function geoFromRow(row: { payload: unknown; checked_at: string } | null): GeoStatus {
  if (!row) return null;
  let rows: unknown = row.payload;
  if (typeof rows === "string") {
    try { rows = JSON.parse(rows); } catch { return null; }
  }
  if (!Array.isArray(rows)) return null;
  return {
    checkedAt: row.checked_at,
    rows: rows
      .filter((r): r is { query: string; found: boolean; matchedUrl?: string } => !!r && typeof r.query === "string")
      .map((r) => ({ query: r.query, found: !!r.found, matchedUrl: typeof r.matchedUrl === "string" ? r.matchedUrl : undefined })),
  };
}
