import { test } from "node:test";
import * as assert from "node:assert";
import { propertyMatchesSite, propertyHost } from "../lib/domain/integrations/googleMatch.ts";
import { freshness, STALE_AFTER_DAYS } from "../lib/domain/chat/freshness.ts";
import { geoFromRuns } from "../lib/domain/chat/chatQueries.ts";
import { runTool, type ChatPorts, type LeadSummary } from "../lib/domain/chat/tools.ts";
import { createSupabaseGateway } from "../lib/domain/assistant/gateway/supabaseGateway.ts";
import type { SearchSnapshotPayload } from "../lib/domain/search/searchSnapshot.ts";

test("a property matches its own host, a covering domain property, and nothing else", () => {
  assert.equal(propertyMatchesSite("https://okara.ai/", "https://marlo.mlforge.in/"), false);
  assert.equal(propertyMatchesSite("https://marlo.mlforge.in", "https://marlo.mlforge.in/"), true);
  assert.equal(propertyMatchesSite("https://www.example.com", "https://example.com/"), true);
  assert.equal(propertyMatchesSite("https://marlo.mlforge.in", "sc-domain:mlforge.in"), true);
  assert.equal(propertyMatchesSite("https://mlforge.in", "https://marlo.mlforge.in/"), false);
  // A URL-prefix property for the parent does not cover a subdomain; only a domain property does.
  assert.equal(propertyMatchesSite("https://marlo.mlforge.in", "https://mlforge.in/"), false);
  assert.equal(propertyMatchesSite("https://evilmlforge.in", "sc-domain:mlforge.in"), false);
  assert.equal(propertyHost("sc-domain:mlforge.in"), "mlforge.in");
});

test("with no project URL or no property there is nothing to compare, so it matches", () => {
  assert.equal(propertyMatchesSite(null, "https://a.com/"), true);
  assert.equal(propertyMatchesSite("https://a.com", undefined), true);
});

test("freshness counts whole days and flags data older than the limit", () => {
  const now = new Date("2026-12-26T12:00:00Z");
  assert.deepEqual(freshness("2026-12-25", now, STALE_AFTER_DAYS.search), { ageDays: 1, stale: false });
  assert.deepEqual(freshness("2026-10-11", now, STALE_AFTER_DAYS.search), { ageDays: 76, stale: true });
  assert.deepEqual(freshness("not a date", now, 3), { ageDays: 0, stale: false });
  assert.equal(freshness("2027-01-01", now, 3).ageDays, 0);
});

test("GEO status from runs keeps the newest run of each prompt and carries mentioned and cited", () => {
  const g = geoFromRuns([
    { prompt: "a", run_at: "2026-12-07T00:00:00Z", mentioned: false, cited: false },
    { prompt: "a", run_at: "2026-12-14T00:00:00Z", mentioned: true, cited: false },
    { prompt: "b", run_at: "2026-12-14T05:00:00Z", mentioned: false, cited: true },
  ]);
  assert.equal(g?.checkedAt, "2026-12-14T05:00:00Z");
  assert.deepEqual(g?.rows, [
    { query: "b", found: true, mentioned: false },
    { query: "a", found: false, mentioned: true },
  ]);
  assert.equal(geoFromRuns([]), null);
});

const payload = { version: 1, capturedAt: "x", siteUrl: "https://marlo.mlforge.in/", windows: {} } as unknown as SearchSnapshotPayload;
const noLeads: LeadSummary = { total: 0, withEmail: 0, emailVerified: 0, emailed: 0, replied: 0, recent: [] };
const ports = (over: Partial<ChatPorts>): ChatPorts => ({
  getSearchSnapshot: async () => null, listFindings: async () => [], getFinding: async () => null, recommendationsFor: () => [],
  listActionsWithOutcomes: async () => [], getLeadSummary: async () => noLeads, getGeoStatus: async () => null,
  getAuditSummary: async () => null, listCompetitors: async () => [], now: () => new Date("2026-12-26T00:00:00Z"), ...over,
});

test("search tools refuse data captured for another site and say which", async () => {
  const p = ports({ getSearchSnapshot: async () => ({ snapshotDate: "2026-12-25", payload, propertyMismatch: { property: "marlo.mlforge.in", site: "okara.ai" } }) });
  for (const tool of ["get_search_summary", "list_opportunities"]) {
    const r = await runTool(p, tool);
    const d = JSON.parse(r.content);
    assert.equal(d.available, false, tool);
    assert.match(d.note, /marlo\.mlforge\.in/);
    assert.match(d.note, /okara\.ai/);
    assert.match(d.note, /Settings/);
    assert.equal(d.totals, undefined);
  }
});

test("old search data is flagged stale with its age; fresh data is not", async () => {
  const win = { startDate: "2026-09-11", endDate: "2026-10-08", queries: [] };
  const full = { ...payload, windows: { d7: win, d28: win, d90: win, prev28: win } } as unknown as SearchSnapshotPayload;
  const old = JSON.parse((await runTool(ports({ getSearchSnapshot: async () => ({ snapshotDate: "2026-10-11", payload: full }) }), "get_search_summary")).content);
  assert.equal(old.stale, true);
  assert.equal(old.ageDays, 76);
  assert.match(old.staleNote, /76 days old/);
  assert.match(old.staleNote, /Do not present it as current/);
  const fresh = JSON.parse((await runTool(ports({ getSearchSnapshot: async () => ({ snapshotDate: "2026-12-26", payload: full }) }), "get_search_summary")).content);
  assert.equal(fresh.stale, false);
  assert.equal(fresh.staleNote, undefined);
});

test("audit and GEO answers carry their age too", async () => {
  const audit = { url: "https://a.com", checkedAt: "2026-10-02T08:05:43Z", errors: 0, warnings: 0, indexable: true, topIssues: [], scores: null };
  const a = JSON.parse((await runTool(ports({ getAuditSummary: async () => audit }), "get_audit_summary")).content);
  assert.equal(a.stale, true);
  const g = JSON.parse((await runTool(ports({ getGeoStatus: async () => ({ checkedAt: "2026-12-24T00:00:00Z", rows: [{ query: "q", found: false, mentioned: true }] }) }), "get_geo_status")).content);
  assert.equal(g.stale, false);
  assert.equal(g.namedInAnswer, 1);
  assert.equal(g.results[0].named, true);
});

// ---- hosted gateway: the real queries, against a fake that returns the table as given ----
const U = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const P = "a0000000-0000-4000-8000-00000000000a";
type Row = Record<string, unknown>;
const fakeDb = (tables: Record<string, Row[]>) => ({
  from(table: string) {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "is", "in", "order", "limit"]) b[m] = () => b;
    b.then = (res: (v: unknown) => unknown) => res({ data: tables[table] ?? [], error: null });
    return b;
  },
}) as never;

test("gateway: a snapshot for another site comes back marked, one for the project's own site does not", async () => {
  const snap = (siteUrl: string): Row => ({ user_id: U, project_id: P, snapshot_date: "2026-10-11", payload: { ...payload, siteUrl } });
  const wrong = createSupabaseGateway(fakeDb({ projects: [{ id: P, owner_id: U, url: "https://okara.ai/" }], search_snapshots: [snap("https://marlo.mlforge.in/")] }));
  const w = await wrong.getSearchSnapshot({ userId: U, projectId: P });
  assert.deepEqual(w?.propertyMismatch, { property: "marlo.mlforge.in", site: "okara.ai" });
  const right = createSupabaseGateway(fakeDb({ projects: [{ id: P, owner_id: U, url: "https://marlo.mlforge.in" }], search_snapshots: [snap("https://marlo.mlforge.in/")] }));
  assert.equal((await right.getSearchSnapshot({ userId: U, projectId: P }))?.propertyMismatch, undefined);
});

test("gateway: GEO status reads run history first and falls back to the old single check", async () => {
  const run: Row = { user_id: U, project_id: P, prompt: "best tool", run_at: "2026-12-14T05:10:01Z", mentioned: false, cited: false };
  const old: Row = { user_id: U, project_id: P, checked_at: "2026-10-02T08:06:15Z", payload: [{ query: "Marlo", found: false }] };
  const proj = { id: P, owner_id: U };
  const fromRuns = await createSupabaseGateway(fakeDb({ projects: [proj], geo_runs: [run], geo_checks: [old] })).getGeoStatus({ userId: U, projectId: P });
  assert.equal(fromRuns?.checkedAt, "2026-12-14T05:10:01Z");
  const fallback = await createSupabaseGateway(fakeDb({ projects: [proj], geo_checks: [old] })).getGeoStatus({ userId: U, projectId: P });
  assert.equal(fallback?.checkedAt, "2026-10-02T08:06:15Z");
  const none = await createSupabaseGateway(fakeDb({ projects: [proj] })).getGeoStatus({ userId: U, projectId: P });
  assert.equal(none, null);
});
