import test from "node:test";
import assert from "node:assert/strict";
import { handleDisconnect, handleList, handleSetLevel, type ConnectionPorts } from "../lib/domain/mcp/connectionRoutes.ts";
import type { McpConnection } from "../lib/domain/mcp/connections.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const CLIENT = "client-a";

const CONNECTION: McpConnection = { clientId: CLIENT, clientName: "Claude", level: "write", connectedAt: "2026-12-01T00:00:00.000Z" };

/** A ports fake that records every call in order, so tests can assert both results and call order. */
function ports(over: Partial<ConnectionPorts> = {}) {
  const calls: string[] = [];
  const p: ConnectionPorts & { calls: string[] } = {
    calls,
    list:
      over.list ??
      (async (userId) => {
        calls.push(`list:${userId}`);
        return [CONNECTION];
      }),
    setLevel:
      over.setLevel ??
      (async (userId, clientId, level) => {
        calls.push(`setLevel:${userId}:${clientId}:${level}`);
        return true;
      }),
    revoke:
      over.revoke ??
      (async (userId, clientId) => {
        calls.push(`revoke:${userId}:${clientId}`);
        return true;
      }),
    revokeAtProvider:
      over.revokeAtProvider ??
      (async (clientId) => {
        calls.push(`revokeAtProvider:${clientId}`);
        return true;
      }),
    serverUrl: over.serverUrl ?? (() => "https://app.example.com/api/mcp"),
  };
  return p;
}

test("list passes the user id it was given and returns the connections and server url", async () => {
  const p = ports();
  const result = await handleList(USER, p);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { serverUrl: "https://app.example.com/api/mcp", connections: [CONNECTION] });
  assert.deepEqual(p.calls, [`list:${USER}`]);
});

test("list reports a null server url when the app address is not configured", async () => {
  const result = await handleList(USER, ports({ serverUrl: () => null }));
  assert.deepEqual(result.body, { serverUrl: null, connections: [CONNECTION] });
});

test("setLevel rejects a missing, non-string, or oversized clientId with 400 and calls nothing", async () => {
  const bodies: unknown[] = [null, undefined, "x", {}, { clientId: 5, level: "read" }, { clientId: "", level: "read" }, { clientId: "a".repeat(201), level: "read" }, { clientId: "bad\u0000id", level: "read" }];
  for (const body of bodies) {
    const p = ports();
    const result = await handleSetLevel(USER, body, p);
    assert.equal(result.status, 400, JSON.stringify(body));
    assert.deepEqual(result.body, { error: "Invalid request." });
    assert.deepEqual(p.calls, []);
  }
});

test("setLevel rejects publish with its own message and does not touch the store", async () => {
  const p = ports();
  const result = await handleSetLevel(USER, { clientId: CLIENT, level: "publish" }, p);
  assert.equal(result.status, 400);
  assert.deepEqual(result.body, { error: "Publishing is not available yet." });
  assert.deepEqual(p.calls, []);
});

test("setLevel rejects unknown or missing levels with 400", async () => {
  for (const level of ["admin", "", undefined, 1, "READ"]) {
    const p = ports();
    const result = await handleSetLevel(USER, { clientId: CLIENT, level }, p);
    assert.equal(result.status, 400, String(level));
    assert.deepEqual(result.body, { error: "Invalid request." });
    assert.deepEqual(p.calls, []);
  }
});

test("setLevel on a missing or revoked grant returns 404", async () => {
  const result = await handleSetLevel(USER, { clientId: CLIENT, level: "read" }, ports({ setLevel: async () => false }));
  assert.equal(result.status, 404);
  assert.deepEqual(result.body, { error: "Connection not found." });
});

test("setLevel passes the user id and a valid level to the store and returns ok", async () => {
  const p = ports();
  const result = await handleSetLevel(USER, { clientId: CLIENT, level: "read" }, p);
  assert.deepEqual(result, { status: 200, body: { ok: true } });
  assert.deepEqual(p.calls, [`setLevel:${USER}:${CLIENT}:read`]);
});

test("setLevel never trusts a user id in the body", async () => {
  const p = ports();
  await handleSetLevel(USER, { clientId: CLIENT, level: "read", userId: "99999999-9999-4999-8999-999999999999" }, p);
  assert.deepEqual(p.calls, [`setLevel:${USER}:${CLIENT}:read`]);
});

test("setLevel store failure returns a fixed 500 message without the error text", async () => {
  const result = await handleSetLevel(USER, { clientId: CLIENT, level: "read" }, ports({
    setLevel: async () => {
      throw new Error("secret db detail");
    },
  }));
  assert.equal(result.status, 500);
  assert.equal(JSON.stringify(result.body).includes("secret db detail"), false);
});

test("disconnect rejects an invalid clientId with 400 and calls nothing", async () => {
  for (const body of [null, {}, { clientId: 7 }, { clientId: "a".repeat(201) }]) {
    const p = ports();
    const result = await handleDisconnect(USER, body, p);
    assert.equal(result.status, 400);
    assert.deepEqual(result.body, { error: "Invalid request." });
    assert.deepEqual(p.calls, []);
  }
});

test("disconnect revokes our grant BEFORE the Supabase consent", async () => {
  const p = ports();
  const result = await handleDisconnect(USER, { clientId: CLIENT }, p);
  assert.deepEqual(result, { status: 200, body: { ok: true, providerRevoked: true } });
  assert.deepEqual(p.calls, [`revoke:${USER}:${CLIENT}`, `revokeAtProvider:${CLIENT}`]);
});

test("disconnect with a provider failure still returns 200 with providerRevoked false", async () => {
  const p = ports({ revokeAtProvider: async () => false });
  const result = await handleDisconnect(USER, { clientId: CLIENT }, p);
  assert.deepEqual(result, { status: 200, body: { ok: true, providerRevoked: false } });
  assert.deepEqual(p.calls, [`revoke:${USER}:${CLIENT}`]);
});

test("disconnect treats a thrown provider error as providerRevoked false", async () => {
  const result = await handleDisconnect(USER, { clientId: CLIENT }, ports({
    revokeAtProvider: async () => {
      throw new Error("provider down");
    },
  }));
  assert.deepEqual(result, { status: 200, body: { ok: true, providerRevoked: false } });
});

test("disconnect of a missing grant returns 404 and never calls the provider", async () => {
  const p = ports({ revoke: async () => false });
  const result = await handleDisconnect(USER, { clientId: CLIENT }, p);
  assert.equal(result.status, 404);
  assert.deepEqual(result.body, { error: "Connection not found." });
  assert.equal(p.calls.some((c) => c.startsWith("revokeAtProvider")), false);
});

test("disconnect store failure returns a fixed 500 and never calls the provider", async () => {
  const p = ports({
    revoke: async () => {
      throw new Error("secret db detail");
    },
  });
  const result = await handleDisconnect(USER, { clientId: CLIENT }, p);
  assert.equal(result.status, 500);
  assert.equal(JSON.stringify(result.body).includes("secret db detail"), false);
  assert.equal(p.calls.length, 0);
});

test("disconnect passes the user id it was given, never one from the body", async () => {
  const p = ports();
  await handleDisconnect(USER, { clientId: CLIENT, userId: "99999999-9999-4999-8999-999999999999" }, p);
  assert.equal(p.calls[0], `revoke:${USER}:${CLIENT}`);
});

test("list lets a store failure propagate so the route can answer with a fixed message", async () => {
  await assert.rejects(handleList(USER, ports({ list: async () => { throw new Error("secret list detail"); } })), /secret list detail/);
});
