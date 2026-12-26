import test from "node:test";
import assert from "node:assert/strict";
import { runMcpTool, splitProjectId, MCP_MESSAGES, type McpToolPorts } from "../lib/domain/mcp/tools.ts";
import type { McpPrincipal } from "../lib/domain/mcp/authenticate.ts";
import type { ChatPorts } from "../lib/domain/chat/tools.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER_USER = "22222222-2222-4222-8222-222222222222";
const MINE = "33333333-3333-4333-8333-333333333333";
const FOREIGN = "44444444-4444-4444-8444-444444444444";
const principal: McpPrincipal = { userId: USER, clientId: "client-a", level: "read" };

/** ChatPorts where every read is a stub; only getSearchSnapshot is used by the tests here (no data yet). */
function chatStub(calls: string[] = []): ChatPorts {
  const boom = async (): Promise<never> => { throw new Error("not stubbed"); };
  return {
    getSearchSnapshot: async () => { calls.push("snapshot"); return null; },
    listFindings: boom, getFinding: boom, recommendationsFor: () => [], listActionsWithOutcomes: boom,
    getLeadSummary: boom, getGeoStatus: async () => null, getAuditSummary: async () => null, listCompetitors: async () => [],
    now: () => new Date("2026-12-26T00:00:00Z"),
  };
}

function ports(over: Partial<McpToolPorts> = {}, seen: { chat?: Array<[string, string]>; list?: string[]; audit?: Array<[string, string]> } = {}): McpToolPorts {
  return {
    runAudit: over.runAudit ?? (async (userId, projectId) => { seen.audit?.push([userId, projectId]); return { ok: true, text: "ran" }; }),
    listProjects: over.listProjects ?? (async (userId) => { seen.list?.push(userId); return [{ id: MINE, name: "Mine", url: "https://mine.test" }]; }),
    ownsProject: over.ownsProject ?? (async (userId, projectId) => userId === USER && projectId === MINE),
    chatPortsFor: over.chatPortsFor ?? ((userId, projectId) => { seen.chat?.push([userId, projectId]); return chatStub(); }),
  };
}

test("an unknown tool is refused before any port is touched", async () => {
  let touched = false;
  const r = await runMcpTool(principal, ports({ listProjects: async () => { touched = true; return []; } }), "delete_everything", {});
  assert.deepEqual(r, { ok: false, text: MCP_MESSAGES.unknownTool });
  assert.equal(touched, false);
});

test("a tool name that only exists on the prototype chain is refused as unknown", async () => {
  const r = await runMcpTool(principal, ports(), "constructor", {});
  assert.equal(r.ok, false);
  assert.equal(r.text, MCP_MESSAGES.unknownTool);
});

test("a level that does not rank (fails closed) cannot use a read tool", async () => {
  // Slice 1 has only read tools, so a real grant can never be too low. This checks the fail-closed path with a bad level value.
  const bad = { ...principal, level: "none" as never };
  const r = await runMcpTool(bad, ports(), "list_projects", {});
  assert.deepEqual(r, { ok: false, text: MCP_MESSAGES.level });
});

test("list_projects returns the projects the port gave, capped at 20, and uses the principal's user id", async () => {
  const seen: string[] = [];
  const many = Array.from({ length: 25 }, (_, i) => ({ id: `id-${i}`, name: `P${i}`, url: `https://p${i}.test` }));
  const r = await runMcpTool(principal, ports({ listProjects: async (u) => { seen.push(u); return many; } }), "list_projects", { userId: OTHER_USER });
  assert.equal(r.ok, true);
  assert.deepEqual(seen, [USER]);
  const body = JSON.parse(r.text) as { projects: unknown[] };
  assert.equal(body.projects.length, 20);
  assert.deepEqual(body.projects[0], { id: "id-0", name: "P0", url: "https://p0.test" });
});

test("list_projects output contains only id, name and url", async () => {
  const leaky = [{ id: MINE, name: "Mine", url: "https://mine.test", owner_id: USER, secret: "x" } as unknown as { id: string; name: string; url: string }];
  const r = await runMcpTool(principal, ports({ listProjects: async () => leaky }), "list_projects", {});
  assert.deepEqual(JSON.parse(r.text), { projects: [{ id: MINE, name: "Mine", url: "https://mine.test" }] });
});

test("a missing or malformed project_id is refused with the same message", async () => {
  const bad: unknown[] = [undefined, null, {}, { project_id: "" }, { project_id: "not-a-uuid" }, { project_id: 42 }, { project_id: ["x"] }, "string-args", [MINE]];
  for (const args of bad) {
    const r = await runMcpTool(principal, ports(), "get_search_summary", args);
    assert.deepEqual(r, { ok: false, text: MCP_MESSAGES.projectRequired }, JSON.stringify(args));
  }
});

test("a project the user does not own gets exactly the same answer as a project that does not exist", async () => {
  const seen = { chat: [] as Array<[string, string]> };
  const foreign = await runMcpTool(principal, ports({}, seen), "get_search_summary", { project_id: FOREIGN });
  const missing = await runMcpTool(principal, ports({ ownsProject: async () => false }, seen), "get_search_summary", { project_id: "55555555-5555-4555-8555-555555555555" });
  assert.deepEqual(foreign, { ok: false, text: MCP_MESSAGES.notFound });
  assert.deepEqual(foreign, missing);
  assert.deepEqual(seen.chat, [], "no chat ports are built for a project the user does not own");
});

test("an owned project is passed to the chat tool with the user id from the principal", async () => {
  const seen = { chat: [] as Array<[string, string]> };
  const r = await runMcpTool(principal, ports({}, seen), "get_search_summary", { project_id: MINE });
  assert.equal(r.ok, true);
  assert.deepEqual(seen.chat, [[USER, MINE]]);
});

test("splitProjectId removes project_id and leaves the other arguments", () => {
  assert.deepEqual(splitProjectId({ project_id: MINE, limit: 3, type: "ctr" }), { projectId: MINE, rest: { limit: 3, type: "ctr" } });
  assert.deepEqual(splitProjectId({ project_id: "nope", limit: 3 }), { projectId: null, rest: { limit: 3 } });
  assert.deepEqual(splitProjectId(null), { projectId: null, rest: {} });
});

test("a project id on the arguments is never passed through to the chat tool's arguments", () => {
  // runTool drops unknown keys anyway; this asserts the MCP layer strips project_id before it gets there.
  const { rest } = splitProjectId({ project_id: MINE, id: "x" });
  assert.equal("project_id" in rest, false);
});

test("a tool result from the chat layer is passed back with its ok flag", async () => {
  const r = await runMcpTool(principal, ports(), "get_finding", { project_id: MINE, id: "finding_nope" });
  assert.equal(r.ok, false);
  assert.match(r.text, /id is not a valid id/);
});

test("a thrown error never leaks its message", async () => {
  const r = await runMcpTool(principal, ports({ ownsProject: async () => { throw new Error("connect ECONNREFUSED db.internal:5432 password=hunter2"); } }), "get_search_summary", { project_id: MINE });
  assert.deepEqual(r, { ok: false, text: MCP_MESSAGES.failed });
  assert.equal(r.text.includes("hunter2"), false);
  assert.equal(r.text.includes("ECONNREFUSED"), false);
});

test("a thrown error from listProjects is also generic", async () => {
  const r = await runMcpTool(principal, ports({ listProjects: async () => { throw new Error("relation projects leaked"); } }), "list_projects", {});
  assert.deepEqual(r, { ok: false, text: MCP_MESSAGES.failed });
});

const WRITER: McpPrincipal = { userId: USER, clientId: "client-a", level: "write" };

test("a read-level connection cannot run an audit; refused before the port is touched", async () => {
  const seen = { audit: [] as Array<[string, string]> };
  const r = await runMcpTool(principal, ports({}, seen), "run_seo_audit", { project_id: MINE });
  assert.deepEqual(r, { ok: false, text: MCP_MESSAGES.level });
  assert.deepEqual(seen.audit, []);
});

test("a write-level connection runs an audit for an owned project with the principal's user id", async () => {
  const seen = { audit: [] as Array<[string, string]> };
  const r = await runMcpTool(WRITER, ports({}, seen), "run_seo_audit", { project_id: MINE });
  assert.deepEqual(r, { ok: true, text: "ran" });
  assert.deepEqual(seen.audit, [[USER, MINE]]);
});

test("run_seo_audit never takes a user or project id from the arguments", async () => {
  const seen = { audit: [] as Array<[string, string]> };
  await runMcpTool(WRITER, ports({}, seen), "run_seo_audit", { project_id: MINE, userId: OTHER_USER, url: "https://evil.test" });
  assert.deepEqual(seen.audit, [[USER, MINE]]);
});

test("run_seo_audit on a foreign or missing project says Project not found and never runs", async () => {
  const seen = { audit: [] as Array<[string, string]> };
  const foreign = await runMcpTool(WRITER, ports({}, seen), "run_seo_audit", { project_id: FOREIGN });
  const missing = await runMcpTool(WRITER, ports({ ownsProject: async () => false }, seen), "run_seo_audit", { project_id: "55555555-5555-4555-8555-555555555555" });
  assert.deepEqual(foreign, { ok: false, text: MCP_MESSAGES.notFound });
  assert.deepEqual(missing, foreign);
  assert.deepEqual(seen.audit, []);
});
