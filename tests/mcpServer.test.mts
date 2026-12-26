import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer, MCP_TOOLS } from "../lib/domain/mcp/server.ts";
import { requiredLevel, TOOL_LEVELS } from "../lib/domain/mcp/levels.ts";
import type { McpPrincipal } from "../lib/domain/mcp/authenticate.ts";
import type { McpToolPorts } from "../lib/domain/mcp/tools.ts";
import type { ChatPorts } from "../lib/domain/chat/tools.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const MINE = "33333333-3333-4333-8333-333333333333";
const FOREIGN = "44444444-4444-4444-8444-444444444444";
const principal: McpPrincipal = { userId: USER, clientId: "client-a", level: "read" };

const boom = async (): Promise<never> => { throw new Error("not stubbed"); };
const chat: ChatPorts = {
  getSearchSnapshot: async () => null,
  listFindings: boom, getFinding: boom, recommendationsFor: () => [], listActionsWithOutcomes: boom,
  getLeadSummary: boom, getGeoStatus: async () => null, getAuditSummary: async () => null, listCompetitors: async () => [],
  now: () => new Date("2026-12-26T00:00:00Z"),
};
const fakePorts: McpToolPorts = {
  listProjects: async () => [{ id: MINE, name: "Mine", url: "https://mine.test" }],
  ownsProject: async (u, p) => u === USER && p === MINE,
  chatPortsFor: () => chat,
  runAudit: async () => ({ ok: true, text: "ran" }),
};

async function connect(p: McpPrincipal = principal) {
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(p, fakePorts);
  await server.connect(serverT);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientT);
  return { client, close: async () => { await client.close(); await server.close(); } };
}

test("every tool the server can register has a required level", () => {
  for (const tool of MCP_TOOLS) {
    assert.ok(requiredLevel(tool.name), `${tool.name} has no level in TOOL_LEVELS`);
    assert.ok(Object.prototype.hasOwnProperty.call(TOOL_LEVELS, tool.name));
  }
});

test("tools/list for a read connection returns exactly the 10 read tools and not run_seo_audit", async () => {
  const { client, close } = await connect();
  try {
    const { tools } = await client.listTools();
    const readTools = MCP_TOOLS.filter((t) => requiredLevel(t.name) === "read").map((t) => t.name).sort();
    assert.deepEqual(tools.map((t) => t.name).sort(), readTools);
    assert.equal(tools.length, 10);
    assert.equal(tools.some((t) => t.name === "run_seo_audit"), false);
    for (const t of tools) {
      assert.equal(t.annotations?.readOnlyHint, true, t.name);
      assert.equal(t.annotations?.destructiveHint, false, t.name);
      assert.equal(t.annotations?.openWorldHint, false, t.name);
    }
    const summary = tools.find((t) => t.name === "get_search_summary");
    assert.ok(summary?.inputSchema.required?.includes("project_id"));
    const projects = tools.find((t) => t.name === "list_projects");
    assert.equal(projects?.inputSchema.required, undefined);
  } finally {
    await close();
  }
});

test("tools/list for a write connection adds run_seo_audit with honest annotations", async () => {
  const { client, close } = await connect({ ...principal, level: "write" });
  try {
    const { tools } = await client.listTools();
    assert.equal(tools.length, 11);
    const audit = tools.find((t) => t.name === "run_seo_audit");
    assert.ok(audit);
    assert.equal(audit.annotations?.readOnlyHint, false);
    assert.equal(audit.annotations?.openWorldHint, true);
    assert.ok(audit.inputSchema.required?.includes("project_id"));
    assert.equal(Object.keys(audit.inputSchema.properties ?? {}).length, 1);
  } finally {
    await close();
  }
});

test("the server instructions tell the model to call list_projects first", async () => {
  const { client, close } = await connect();
  try {
    assert.match(client.getInstructions() ?? "", /list_projects first/);
  } finally {
    await close();
  }
});

test("list_projects returns the owned projects as tool text", async () => {
  const { client, close } = await connect();
  try {
    const res = await client.callTool({ name: "list_projects", arguments: {} });
    assert.notEqual(res.isError, true);
    const text = (res.content as Array<{ type: string; text: string }>)[0].text;
    assert.deepEqual(JSON.parse(text), { projects: [{ id: MINE, name: "Mine", url: "https://mine.test" }] });
  } finally {
    await close();
  }
});

test("get_search_summary with an owned project runs", async () => {
  const { client, close } = await connect();
  try {
    const res = await client.callTool({ name: "get_search_summary", arguments: { project_id: MINE } });
    assert.notEqual(res.isError, true);
    const text = (res.content as Array<{ type: string; text: string }>)[0].text;
    assert.match(text, /available|No Search Console data/);
  } finally {
    await close();
  }
});

test("get_search_summary with a foreign project is an error with the same text as a missing project", async () => {
  const { client, close } = await connect();
  try {
    const res = await client.callTool({ name: "get_search_summary", arguments: { project_id: FOREIGN } });
    assert.equal(res.isError, true);
    const text = (res.content as Array<{ type: string; text: string }>)[0].text;
    assert.equal(text, "Project not found.");
  } finally {
    await close();
  }
});

test("a call without a valid project_id is rejected by the SDK's schema check", async () => {
  const { client, close } = await connect();
  try {
    const res = await client.callTool({ name: "get_search_summary", arguments: { project_id: "nope" } }).catch((e: Error) => ({ isError: true, error: e }));
    assert.equal(res.isError, true);
  } finally {
    await close();
  }
});
