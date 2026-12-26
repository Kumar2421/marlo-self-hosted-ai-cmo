import test from "node:test";
import assert from "node:assert/strict";
import { authenticateMcp, bearerChallenge, originAllowed, type McpPorts, type McpGrant } from "../lib/domain/mcp/authenticate.ts";
import { levelAllows, requiredLevel, TOOL_LEVELS, isMcpLevel } from "../lib/domain/mcp/levels.ts";
import { CHAT_TOOLS } from "../lib/domain/chat/tools.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const META = "https://app.example.com/.well-known/oauth-protected-resource";

function ports(over: Partial<McpPorts> & { grant?: McpGrant | null } = {}): McpPorts {
  const grant = "grant" in over ? over.grant : { userId: USER, clientId: "client-a", level: "write" as const, revokedAt: null };
  return {
    verifyToken: over.verifyToken ?? (async (t) => (t === "good" ? { userId: USER, clientId: "client-a" } : null)),
    getGrant: over.getGrant ?? (async () => grant ?? null),
  };
}
const run = (header: string | null, p: McpPorts) => authenticateMcp(header, p, { resourceMetadataUrl: META });

test("no header or a non-Bearer header starts the sign-in with the discovery challenge", async () => {
  for (const h of [null, "", "Basic abc", "Bearer", "Bearer a b"]) {
    const r = await run(h, ports());
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.status, 401);
      assert.equal(r.challenge, bearerChallenge(META));
      assert.ok(r.challenge?.includes(`resource_metadata="${META}"`));
    }
  }
});

test("a valid token with a live grant gives the user id and level from the token and the grant", async () => {
  const r = await run("Bearer good", ports());
  assert.deepEqual(r, { ok: true, principal: { userId: USER, clientId: "client-a", level: "write" } });
});

test("scheme is case-insensitive", async () => {
  assert.equal((await run("bearer good", ports())).ok, true);
});

test("an invalid token is 401 invalid_token", async () => {
  const r = await run("Bearer nope", ports());
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.status, 401);
    assert.ok(r.challenge?.includes('error="invalid_token"'));
  }
});

test("an ordinary session token (no client_id) is refused", async () => {
  const r = await run("Bearer good", ports({ verifyToken: async () => ({ userId: USER, clientId: null }) }));
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.status, 401);
});

test("a non-UUID subject is refused", async () => {
  const r = await run("Bearer good", ports({ verifyToken: async () => ({ userId: "not-a-uuid", clientId: "client-a" }) }));
  assert.equal(r.ok, false);
});

test("no grant, a revoked grant, or a grant for another user or client is refused with 401", async () => {
  const cases: Array<McpGrant | null> = [
    null,
    { userId: USER, clientId: "client-a", level: "read", revokedAt: "2026-12-26T00:00:00Z" },
    { userId: "22222222-2222-4222-8222-222222222222", clientId: "client-a", level: "read", revokedAt: null },
    { userId: USER, clientId: "client-b", level: "read", revokedAt: null },
    { userId: USER, clientId: "client-a", level: "admin" as never, revokedAt: null },
  ];
  for (const grant of cases) {
    const r = await run("Bearer good", ports({ grant }));
    assert.equal(r.ok, false, JSON.stringify(grant));
    if (!r.ok) assert.equal(r.status, 401);
  }
});

test("the grant is looked up for the token's own user and client, not anything the caller sends", async () => {
  const seen: Array<[string, string]> = [];
  await run("Bearer good", ports({ getGrant: async (u, c) => { seen.push([u, c]); return null; } }));
  assert.deepEqual(seen, [[USER, "client-a"]]);
});

test("auth backend failures are 503, not 401", async () => {
  const a = await run("Bearer good", ports({ verifyToken: async () => { throw new Error("down"); } }));
  assert.equal(a.ok === false && a.status, 503);
  const b = await run("Bearer good", ports({ getGrant: async () => { throw new Error("db down"); } }));
  assert.equal(b.ok === false && b.status, 503);
  if (!a.ok) assert.equal(a.challenge, undefined);
});

test("levels: read < write < publish", () => {
  assert.equal(levelAllows("read", "read"), true);
  assert.equal(levelAllows("read", "write"), false);
  assert.equal(levelAllows("write", "read"), true);
  assert.equal(levelAllows("write", "publish"), false);
  assert.equal(levelAllows("publish", "write"), true);
  assert.equal(isMcpLevel("spend"), false);
});

test("an unknown tool has no level (callers must refuse it); prototype keys do not leak", () => {
  assert.equal(requiredLevel("rm_rf"), null);
  assert.equal(requiredLevel("constructor"), null);
  assert.equal(requiredLevel("__proto__"), null);
});

test("every existing chat tool has an MCP level and none is above read", () => {
  for (const t of CHAT_TOOLS) assert.equal(requiredLevel(t.name), "read", t.name);
  for (const [name, level] of Object.entries(TOOL_LEVELS)) assert.ok(isMcpLevel(level), name);
});

test("origin check: absent is fine, present must be on the list", () => {
  const allowed = ["https://app.example.com"];
  assert.equal(originAllowed(null, allowed), true);
  assert.equal(originAllowed("https://app.example.com", allowed), true);
  assert.equal(originAllowed("https://evil.example.com", allowed), false);
  assert.equal(originAllowed("null", allowed), false);
});
